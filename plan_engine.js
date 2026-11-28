/* PowerScope planning & markets engine (PSPlan)
 * Long-term planning, chronological production cost, adequacy (PASA) Monte Carlo,
 * market behaviour and risk. Pure JS, no dependencies beyond PSLP / PSRenew /
 * PSDispatch / PSPowerFlow already in PowerScope.
 */
(function (W) {
  "use strict";
  const H = 8760, DAYS = 365;
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const MONTH_START = MONTH_DAYS.reduce((a, d, i) => (a.push(i ? a[i - 1] + MONTH_DAYS[i - 1] : 0), a), []);
  const monthOfDay = d => { let m = 11; for (let i = 0; i < 12; i++) if (d < MONTH_START[i] + MONTH_DAYS[i]) { m = i; break; } return m; };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ---------- random numbers (seeded, reproducible) ---------- */
  function rng(seed) {
    let t = (seed >>> 0) || 1;
    const u = () => {
      t |= 0; t = t + 1831565813 | 0;
      let e = Math.imul(t ^ t >>> 15, 1 | t);
      e = e + Math.imul(e ^ e >>> 7, 61 | e) ^ e;
      return ((e ^ e >>> 14) >>> 0) / 4294967296;
    };
    const n = () => { let a = 0; while (a === 0) a = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * u()); };
    return { u, n };
  }
  const Phi = x => 0.5 * (1 + erf(x / Math.SQRT2));
  function erf(x) {
    const s = Math.sign(x); x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    return s * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
  }
  const quantile = (arr, q) => {
    const a = Array.from(arr).filter(Number.isFinite).sort((x, y) => x - y);
    if (!a.length) return NaN;
    const p = (a.length - 1) * q, i = Math.floor(p), f = p - i;
    return i + 1 < a.length ? a[i] * (1 - f) + a[i + 1] * f : a[i];
  };
  const mean = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
  const sum = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };

  /* ---------- locations ---------- */
  function location(id) {
    const L = (W.PSRenew && W.PSRenew.LOCATIONS) || [];
    return L.find(l => l.id === id) || L[0] || { id: "akl", name: "Auckland, NZ", lat: -36.85, tAmb: [20, 21, 19, 17, 14, 12, 11, 12, 13, 15, 17, 19] };
  }

  /* ---------- annual hourly profiles ---------- */
  // Returns normalised load (peak 1), solar CF, wind CF, monthly hydro-inflow factor.
  function annualProfiles(o) {
    o = Object.assign({ loc: "akl", seed: 1, windMean: 8, solarClear: 0.65, loadNoise: 0.02, tempSigma: 2 }, o || {});
    const L = location(o.loc), lat = L.lat * Math.PI / 180, south = L.lat < 0;
    const r = rng(o.seed * 7919 + 13);
    const load = new Float32Array(H), sol = new Float32Array(H), wnd = new Float32Array(H);
    // daily temperature anomaly (AR1)
    let dT = 0, ln = 0, z = r.n();
    const kW = 2, lamW = o.windMean / 0.8862;
    let kt = o.solarClear;
    for (let d = 0; d < DAYS; d++) {
      const m = monthOfDay(d), fm = (d - MONTH_START[m]) / MONTH_DAYS[m];
      const tA = L.tAmb[m] * (1 - Math.abs(fm - 0.5)) + L.tAmb[(m + (fm > 0.5 ? 1 : 11)) % 12] * Math.abs(fm - 0.5);
      dT = 0.7 * dT + o.tempSigma * Math.sqrt(1 - 0.49) * r.n();
      const T = tA + dT;
      const hdd = Math.max(0, 16 - T), cdd = Math.max(0, T - 22);
      const seas = 1 + 0.028 * hdd + 0.035 * cdd;
      const dow = (d + 3) % 7, wkend = dow >= 5;
      // solar day clearness (seasonal, more cloud in winter)
      const summerness = Math.cos(2 * Math.PI * (d - (south ? 355 : 172)) / 365);
      const ktMean = o.solarClear + 0.08 * summerness;
      kt = 0.45 * kt + 0.55 * Math.min(0.95, Math.max(0.08, ktMean + 0.22 * r.n()));
      const decl = 23.45 * Math.PI / 180 * Math.sin(2 * Math.PI * (284 + d + 1) / 365);
      const windSeas = 1 + 0.12 * Math.cos(2 * Math.PI * (d - (south ? 250 : 70)) / 365);
      for (let h = 0; h < 24; h++) {
        const t = d * 24 + h;
        // load: double-peak daily shape
        const g = (c, w) => Math.exp(-0.5 * ((h + 0.5 - c) / w) ** 2);
        let shape = 0.62 + 0.16 * g(wkend ? 10 : 8, 2) + 0.24 * g(18.5, 2.3) + 0.1 * g(13, 4) - 0.06 * g(3.5, 2);
        if (wkend) shape *= 0.92;
        ln = 0.8 * ln + o.loadNoise * 0.6 * r.n();
        load[t] = shape * seas * (1 + ln);
        // solar
        const w = (h + 0.5 - 12) * 15 * Math.PI / 180;
        const cz = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(w);
        if (cz > 0.01) {
          const am = 1 / cz, G = 1000 * cz * Math.pow(0.7, Math.pow(am, 0.678));
          const k = Math.min(1, Math.max(0.05, kt + 0.08 * r.n()));
          sol[t] = Math.min(1, (G * (0.3 + 1.0 * k)) / 1000 * 1.25) * 0.88;
        }
        // wind: AR(1) Gaussian -> Weibull speed -> farm power curve
        z = 0.965 * z + Math.sqrt(1 - 0.965 * 0.965) * r.n();
        const p = Math.min(1 - 1e-9, Math.max(1e-9, Phi(z)));
        const u = lamW * windSeas * (1 + 0.06 * Math.sin(2 * Math.PI * (h - 9) / 24)) * Math.pow(-Math.log(1 - p), 1 / kW);
        let pc = 0;
        if (u >= 3 && u < 12.5) pc = (u ** 3 - 27) / (12.5 ** 3 - 27);
        else if (u >= 12.5 && u < 25) pc = 1;
        wnd[t] = 0.93 * pc;
      }
    }
    let mx = 0; for (let t = 0; t < H; t++) mx = Math.max(mx, load[t]);
    for (let t = 0; t < H; t++) load[t] /= mx;
    const hydro = MONTHS.map((_, m) => 1 + 0.25 * Math.cos(2 * Math.PI * (m - (south ? 10.5 : 4.5)) / 12));
    return { load, sol, wnd, hydro, loc: L, seed: o.seed };
  }

  /* ---------- fuels and technology data ---------- */
  const FUELS = {
    coal: { name: "Coal", HR: 10.0, ef: 0.0946, vom: 4, FOR: 0.08, MTTR: 60, minUp: 8, maint: 5, credit: 0.92, slot: 7, color: "#7a6a58" },
    ccgt: { name: "Gas CCGT", HR: 7.0, ef: 0.0561, vom: 3, FOR: 0.04, MTTR: 36, minUp: 4, maint: 3, credit: 0.95, slot: 3, color: "#e0a03a" },
    ocgt: { name: "Gas OCGT", HR: 10.5, ef: 0.0561, vom: 6, FOR: 0.05, MTTR: 24, minUp: 1, maint: 2, credit: 0.95, slot: 1, color: "#e66a3a" },
    diesel: { name: "Diesel", HR: 10.0, ef: 0.0741, vom: 8, FOR: 0.05, MTTR: 24, minUp: 1, maint: 2, credit: 0.95, slot: 4, color: "#b05050" },
    geo: { name: "Geothermal", HR: 0, ef: 0, efMWh: 0.08, vom: 8, FOR: 0.03, MTTR: 72, minUp: 24, maint: 3, credit: 0.9, slot: 5, color: "#9c6bd6" },
    hydro: { name: "Hydro", HR: 0, ef: 0, vom: 2, FOR: 0.02, MTTR: 48, minUp: 1, maint: 2, credit: 0.85, slot: 0, color: "#3987e5" },
    import: { name: "Grid import", HR: 0, ef: 0, efMWh: 0.4, vom: 0, FOR: 0.01, MTTR: 12, minUp: 1, maint: 0, credit: 0.8, slot: 6, color: "#8a96a3" },
    nuclear: { name: "Nuclear", HR: 10.4, ef: 0, vom: 3, FOR: 0.03, MTTR: 300, minUp: 48, maint: 6, credit: 0.95, slot: 6, color: "#4a9e8a" }
  };
  const VRE = { solar: { name: "Solar", slot: 3, color: "#f0c419" }, wind: { name: "Wind", slot: 2, color: "#2fb58b" }, bess: { name: "Battery", slot: 4, color: "#d55181" } };

  // Candidate technologies for capacity expansion (2026 $, indicative)
  const TECHS = [
    { id: "solar", name: "Solar PV", kind: "solar", capex: 1100, life: 30, fom: 15, vom: 0, credit: 0.05, maxGW: 99, re: true },
    { id: "wind", name: "Onshore wind", kind: "wind", capex: 1900, life: 25, fom: 40, vom: 0, credit: 0.12, maxGW: 99, re: true },
    { id: "bess", name: "Battery 4 h", kind: "bess", capex: 1300, life: 15, fom: 12, vom: 0, credit: 0.8, hours: 4, eta: 0.88, maxGW: 99 },
    { id: "ccgt", name: "Gas CCGT", kind: "thermal", fuel: "ccgt", capex: 1400, life: 30, fom: 25, vom: 3, HR: 6.8, credit: 0.95, maxGW: 99 },
    { id: "ocgt", name: "Gas OCGT peaker", kind: "thermal", fuel: "ocgt", capex: 900, life: 30, fom: 15, vom: 6, HR: 10.2, credit: 0.95, maxGW: 99 },
    { id: "geo", name: "Geothermal", kind: "firm", fuel: "geo", capex: 5200, life: 30, fom: 110, vom: 6, cf: 0.92, efMWh: 0.06, credit: 0.9, maxGW: 0.6, re: true }
  ];
  const crf = (r, n) => r <= 0 ? 1 / n : r / (1 - Math.pow(1 + r, -n));

  /* ---------- fleet extraction from a PowerScope network ---------- */
  function classify(g) {
    if (g.kind === "hydro") return "hydro";
    if (g.kind === "grid") return "import";
    if (g.kind === "diesel") return "diesel";
    const nm = (g.name || "").toLowerCase();
    if (/geo/.test(nm)) return "geo";
    if (/nuclear/.test(nm)) return "nuclear";
    if (/coal|huntly|lignite/.test(nm)) return "coal";
    if (/ocgt|peaker|peak/.test(nm)) return "ocgt";
    if (/gas|ccgt|taranaki/.test(nm)) return g.cost > 70 ? "ocgt" : "ccgt";
    return g.cost <= 35 ? "coal" : g.cost <= 62 ? "ccgt" : "ocgt";
  }

  function fleet(net0, o) {
    o = Object.assign({ importCap: null, importEF: 0.4 }, o || {});
    const net = JSON.parse(JSON.stringify(net0));
    if (W.PSRenew) W.PSRenew.ensureFleet(net);
    const peak = net.buses.reduce((a, b) => a + Math.max(0, b.Pd), 0);
    const units = [];
    const nonGridCap = net.gens.filter(g => g.on !== false && g.kind !== "grid" && g.kind !== "condenser").reduce((a, g) => a + (g.Pmax < 9e3 ? g.Pmax : 0), 0);
    net.gens.forEach((g, k) => {
      if (g.on === false || g.kind === "condenser") return;
      const fuel = classify(g), F = FUELS[fuel];
      let Pmax = g.Pmax;
      if (fuel === "import") {
        const lim = o.importCap != null ? o.importCap : Math.max(0.3 * peak, 1.3 * peak - nonGridCap);
        Pmax = Math.min(Pmax >= 9e3 ? Infinity : Pmax, lim);
      }
      const vom = F.vom;
      const baseCost = g.cost != null ? g.cost : 50;
      const fp = F.HR > 0 ? Math.max(0.5, (baseCost - vom) / F.HR) : 0;  // $/GJ that reproduces the case cost
      const efMWh = F.HR > 0 ? F.HR * F.ef : (fuel === "import" ? o.importEF : (F.efMWh || 0));
      units.push({
        k, name: g.name || ("G" + g.bus), bus: g.bus, fuel, F, Pmax, Pmin: fuel === "hydro" || fuel === "import" ? 0 : (fuel === "geo" ? 0.7 * Pmax : (g.Pmin || 0.3 * Pmax)),
        HR: F.HR, fp, vom, baseCost, efMWh, startCost: g.startCost || 0, minUp: F.minUp, FOR: F.FOR, MTTR: F.MTTR, maint: F.maint,
        credit: F.credit, ramp: g.ramp || Pmax
      });
    });
    const res = (net.res || []).filter(r => r.on !== false && r.kind !== "vsc");
    const solar = res.filter(r => r.kind === "solar").map(r => ({ name: r.name, bus: r.bus, cap: r.cap0 != null ? r.cap0 : r.cap }));
    const wind = res.filter(r => r.kind === "wind").map(r => ({ name: r.name, bus: r.bus, cap: r.cap0 != null ? r.cap0 : r.cap }));
    const bess = res.filter(r => r.kind === "bess").map(r => ({ name: r.name, bus: r.bus, cap: r.cap0 != null ? r.cap0 : r.cap, energy: r.energy0 || 4 * (r.cap0 || r.cap), eta: 0.9 }));
    const loadShare = net.buses.map(b => peak > 0 ? Math.max(0, b.Pd) / peak : 0);
    return { net, units, solar, wind, bess, peak, loadShare };
  }

  // marginal cost of a unit under a scenario
  function srmc(u, sc) {
    sc = sc || {};
    const fm = u.fuel === "coal" ? (sc.coalMult || 1) : (u.fuel === "ccgt" || u.fuel === "ocgt") ? (sc.gasMult || 1) : u.fuel === "diesel" ? (sc.oilMult || 1) : 1;
    const fuelCost = u.HR > 0 ? u.HR * u.fp * fm : (u.fuel === "hydro" ? (sc.waterValue != null ? sc.waterValue : u.baseCost) : u.fuel === "import" ? u.baseCost * (sc.importMult || 1) : u.baseCost - u.vom);
    return fuelCost + u.vom + (sc.co2 || 0) * u.efMWh;
  }

  /* ---------- forced-outage sampling (two-state Markov) ---------- */
  function sampleAvail(units, r, hours) {
    hours = hours || H;
    return units.map(u => {
      const a = new Uint8Array(hours);
      if (!(u.FOR > 0)) { a.fill(1); return a; }
      const mttr = u.MTTR, lam = u.FOR / (mttr * (1 - u.FOR)), mu = 1 / mttr;
      let up = r.u() > u.FOR;
      for (let t = 0; t < hours; t++) {
        a[t] = up ? 1 : 0;
        if (up) { if (r.u() < lam) up = false; } else if (r.u() < mu) up = true;
      }
      return a;
    });
  }

  /* ---------- planned maintenance (PASA levelising) ---------- */
  // Returns per-unit start week (or -1) and weekly available capacity.
  function scheduleMaintenance(units, weeklyPeak, mode) {
    const nW = weeklyPeak.length;
    const start = units.map(() => -1);
    if (mode === "none") return { start, weeks: units.map(u => 0) };
    const cap = new Float64Array(nW).fill(units.reduce((a, u) => a + (isFinite(u.Pmax) ? u.Pmax : 0), 0));
    const order = units.map((u, i) => i).filter(i => units[i].maint > 0 && isFinite(units[i].Pmax)).sort((a, b) => units[b].Pmax - units[a].Pmax);
    if (mode === "naive") {
      // all maintenance in the first weeks of the year (summer in the south, winter in the north) – a poor plan
      let w0 = 0;
      order.forEach(i => { start[i] = w0 % Math.max(1, nW - units[i].maint); w0 += 1; });
    } else {
      order.forEach(i => {
        const len = units[i].maint;
        let best = -1, bestVal = -Infinity;
        for (let w = 0; w + len <= nW; w++) {
          let mn = Infinity;
          for (let k = w; k < w + len; k++) mn = Math.min(mn, cap[k] - units[i].Pmax - weeklyPeak[k]);
          if (mn > bestVal + 1e-6) { bestVal = mn; best = w; }
        }
        start[i] = best;
        for (let k = best; k < best + len; k++) cap[k] -= units[i].Pmax;
      });
      return { start, weeks: units.map(u => u.maint) };
    }
    return { start, weeks: units.map(u => u.maint) };
  }

  /* ---------- chronological production cost (fast, 8760 h) ---------- */
  // Unit commitment by priority list with minimum up time, economic dispatch by merit order,
  // hydro water-filling against net load, battery price arbitrage, VOLL load shedding.
  function simulateYear(sys, prof, o) {
    o = Object.assign({ peak: sys.peak, loadMult: 1, solarMult: 1, windMult: 1, hydroFactor: 1, sc: {}, reserve: 0.08, voll: 10000, uc: true,
      avail: null, maint: null, hours: H, dayList: null, priceFloor: 0, storage: true, hydroCF: 0.45, offers: null }, o || {});
    const U = sys.units, nU = U.length;
    const dayList = o.dayList || Array.from({ length: Math.floor(o.hours / 24) }, (_, d) => d);
    const T = dayList.length * 24;
    const cost = U.map((u, i) => o.offers ? o.offers[i] : srmc(u, o.sc));
    const thermIdx = U.map((u, i) => i).filter(i => U[i].fuel !== "hydro");
    const hydroIdx = U.map((u, i) => i).filter(i => U[i].fuel === "hydro");
    const order = thermIdx.slice().sort((a, b) => cost[a] - cost[b]);
    const orderBase = order, costBase = cost, trueCost = U.map(u => srmc(u, o.sc));
    const solCap = sys.solar.reduce((a, s) => a + s.cap, 0) * o.solarMult;
    const wndCap = sys.wind.reduce((a, s) => a + s.cap, 0) * o.windMult;
    const bP = sys.bess.reduce((a, b) => a + b.cap, 0), bE = sys.bess.reduce((a, b) => a + b.energy, 0), bEta = sys.bess.length ? sys.bess[0].eta : 0.9;
    const hCap = hydroIdx.reduce((a, i) => a + U[i].Pmax, 0);
    const out = {
      T, P: U.map(() => new Float32Array(T)), price: new Float32Array(T), load: new Float32Array(T), shed: new Float32Array(T), curt: new Float32Array(T),
      solar: new Float32Array(T), wind: new Float32Array(T), bess: new Float32Array(T), soc: new Float32Array(T), starts: new Int32Array(nU), co2: new Float32Array(T), cost: new Float32Array(T),
      marg: new Int16Array(T), hours: dayList.map(d => d * 24), dayList, srmc: trueCost, offer: cost
    };
    const on = new Uint8Array(nU), upFor = new Int32Array(nU);
    const maintOff = (i, t) => o.maint && o.maint.start[i] >= 0 && t >= o.maint.start[i] * 168 && t < (o.maint.start[i] + o.maint.weeks[i]) * 168;
    const avail = (i, t) => (o.avail ? o.avail[i][t % H] : 1) && !maintOff(i, t);
    let soc = 0.5 * bE, hydroDebt = 0;
    const waterValue = hydroIdx.length ? srmc(U[hydroIdx[0]], o.sc) : 0;
    const net = new Float64Array(24), hyd = new Float64Array(24), pr = new Float64Array(24), ldv = new Float64Array(24), vre = new Float64Array(24);
    const commit = U.map(() => new Uint8Array(24));
    let lastDay = -2;

    const hc = new Float64Array(nU); let hOrd = order, hT = -1;
    function hourly(t) {
      if (!o.offerHour) return;
      if (hT === t) return; hT = t;
      for (const i of thermIdx) hc[i] = o.offerHour(i, t, cost[i]);
      hOrd = thermIdx.slice().sort((a, b) => hc[a] - hc[b]);
    }
    function ed(t, residual, tt, hour, record) {
      // residual: demand to be met by thermal+import units committed at this hour
      let need = residual, price = 0, marg = -1;
      hourly(t);
      const order = o.offerHour ? hOrd : orderBase, cost = o.offerHour ? hc : costBase;
      const Pt = record ? out.P : null;
      let pminSum = 0;
      for (const i of order) if (commit[i][hour]) pminSum += Math.min(U[i].Pmin, capAt(i, t));
      let over = 0;
      if (need < pminSum) { over = pminSum - need; }
      let rem = Math.max(0, need - pminSum);
      for (const i of order) {
        if (!commit[i][hour]) continue;
        const c = capAt(i, t), pmin = Math.min(U[i].Pmin, c);
        let p = pmin;
        if (rem > 0) {
          const add = Math.min(c - pmin, rem);
          p += add; rem -= add;
          if (add > 1e-6) { price = cost[i]; marg = i; }
        }
        if (record) Pt[i][tt] = p;
      }
      // fast-start peakers not committed (minUp <= 1) can still fill remaining demand
      if (rem > 1e-6) for (const i of order) {
        if (commit[i][hour] || !avail(i, t) || U[i].minUp > 1) continue;
        const c = capAt(i, t), add = Math.min(c, rem);
        if (add <= 0) continue;
        rem -= add; price = cost[i]; marg = i;
        if (record) { Pt[i][tt] = add; }
      }
      if (rem > 1e-6) { price = o.voll; marg = -2; }
      if (pminSum > 0 && rem <= 1e-6 && price === 0) {
        // all committed at minimum: price set by cheapest unit above minimum or by renewables (0)
        price = over > 0 ? o.priceFloor : (order.find(i => commit[i][hour]) != null ? cost[order.find(i => commit[i][hour])] : 0);
      }
      return { price, shed: Math.max(0, rem), over, marg };
    }
    function capAt(i, t) { return avail(i, t) ? U[i].Pmax : 0; }

    for (let di = 0; di < dayList.length; di++) {
      const d = dayList[di], m = monthOfDay(d);
      const contiguous = d === lastDay + 1; lastDay = d;
      if (!contiguous) { on.fill(0); upFor.fill(0); }
      // 1) load and renewables
      for (let h = 0; h < 24; h++) {
        const t = d * 24 + h;
        ldv[h] = o.peak * prof.load[t] * o.loadMult;
        const s = solCap * prof.sol[t], w = wndCap * prof.wnd[t];
        vre[h] = s + w; out.solar[di * 24 + h] = s; out.wind[di * 24 + h] = w;
        net[h] = ldv[h] - vre[h];
      }
      // 2) hydro water-filling with a daily energy budget
      hyd.fill(0);
      if (hCap > 0) {
        let hAvail = 0; for (const i of hydroIdx) hAvail += avail(i, d * 24) ? U[i].Pmax : 0;
        const E = Math.max(0, hCap * 24 * o.hydroCF * prof.hydro[m] * o.hydroFactor - 0.25 * hydroDebt);
        hydroDebt -= Math.min(hydroDebt, 0.25 * hydroDebt);
        const hMin = 0.08 * hAvail, hMax = hAvail;
        let lo = -1e6, hi = 1e6;
        for (let it = 0; it < 50; it++) {
          const L = 0.5 * (lo + hi); let e = 0;
          for (let h = 0; h < 24; h++) e += Math.min(hMax, Math.max(hMin, net[h] - L));
          if (e > E) lo = L; else hi = L;
        }
        const L = 0.5 * (lo + hi);
        for (let h = 0; h < 24; h++) hyd[h] = Math.min(hMax, Math.max(hMin, net[h] - L));
      }
      // 3) unit commitment (priority list, reserve, minimum up time)
      const req = new Float64Array(24);
      for (let h = 0; h < 24; h++) req[h] = Math.max(0, net[h] - hyd[h]) * (1 + o.reserve);
      for (const i of order) commit[i].fill(0);
      for (let h = 0; h < 24; h++) {
        const t = d * 24 + h; let capOn = 0;
        for (const i of order) {
          if (!avail(i, t)) continue;
          if (!o.uc) { commit[i][h] = 1; continue; }
          if (U[i].minUp <= 1) continue; // peakers are dispatched on demand
          if (capOn < req[h]) { commit[i][h] = 1; capOn += U[i].Pmax; }
        }
      }
      if (o.uc) for (const i of order) {
        if (U[i].minUp <= 1) continue;
        const c = commit[i];
        // carry-over from previous day
        let carry = on[i] ? Math.max(0, U[i].minUp - upFor[i]) : 0;
        for (let h = 0; h < 24 && carry > 0; h++, carry--) if (avail(i, d * 24 + h)) c[h] = 1;
        for (let h = 0; h < 24; h++) if (c[h] && (h === 0 ? !on[i] : !c[h - 1])) for (let k = h; k < Math.min(24, h + U[i].minUp); k++) if (avail(i, d * 24 + k)) c[k] = 1;
        // fill short gaps (min down = min up / 2)
        const md = Math.max(1, Math.round(U[i].minUp / 2));
        for (let h = 1; h < 24; h++) if (!c[h] && c[h - 1]) { let k = h; while (k < 24 && !c[k]) k++; if (k < 24 && k - h < md) for (let j = h; j < k; j++) if (avail(i, d * 24 + j)) c[j] = 1; }
      }
      // 4) first-pass prices, then battery arbitrage
      const bnet = new Float64Array(24);
      for (let h = 0; h < 24; h++) pr[h] = ed(d * 24 + h, net[h] - hyd[h], 0, h, false).price;
      if (o.storage && bP > 0 && bE > 0) {
        for (let pass = 0; pass < 2; pass++) {
          const idx = Array.from({ length: 24 }, (_, h) => h);
          const cheap = idx.slice().sort((a, b) => pr[a] - pr[b]), dear = idx.slice().sort((a, b) => pr[b] - pr[a]);
          bnet.fill(0);
          let ci = 0, di2 = 0, energy = bE * 0.9;
          const chg = new Float64Array(24), dis = new Float64Array(24);
          while (ci < 24 && di2 < 24 && energy > 1e-6) {
            const hc = cheap[ci], hd = dear[di2];
            if (hc === hd || pr[hd] * bEta - pr[hc] < 1) break;
            const q = Math.min(bP - chg[hc], (bP - dis[hd]), energy);
            if (q <= 1e-6) { if (bP - chg[hc] <= 1e-6) ci++; else di2++; continue; }
            chg[hc] += q / bEta; dis[hd] += q; energy -= q;
            if (bP - chg[hc] <= 1e-6) ci++; if (bP - dis[hd] <= 1e-6) di2++;
          }
          // enforce state-of-charge limits chronologically; never charge beyond committed headroom
          let s = soc;
          for (let h = 0; h < 24; h++) {
            let head = 0; const t = d * 24 + h;
            for (const i of order) if (commit[i][h] || U[i].minUp <= 1) head += capAt(i, t);
            head = Math.max(0, head - Math.max(0, net[h] - hyd[h]));
            let c = Math.min(chg[h], bP, head), x = Math.min(dis[h], bP);
            if (s + c * bEta > bE) c = Math.max(0, (bE - s) / bEta);
            if (s - x < 0) x = Math.max(0, s);
            s += c * bEta - x; bnet[h] = x - c;
          }
          for (let h = 0; h < 24; h++) pr[h] = ed(d * 24 + h, net[h] - hyd[h] - bnet[h], 0, h, false).price;
        }
      }
      // 5) final dispatch and records
      for (let h = 0; h < 24; h++) {
        const t = d * 24 + h, tt = di * 24 + h;
        for (let i = 0; i < nU; i++) out.P[i][tt] = 0;
        // hydro split across units pro-rata to availability
        if (hCap > 0) {
          let ha = 0; for (const i of hydroIdx) ha += avail(i, t) ? U[i].Pmax : 0;
          for (const i of hydroIdx) out.P[i][tt] = ha > 0 && avail(i, t) ? hyd[h] * U[i].Pmax / ha : 0;
        }
        let resid = net[h] - hyd[h] - bnet[h];
        let curt = 0;
        let hA = 0; if (hCap > 0) for (const i of hydroIdx) hA += avail(i, t) ? U[i].Pmax : 0;
        let r = ed(t, Math.max(resid, 0), tt, h, true);
        if (r.shed > 1e-6) {
          // emergency commitment of any available unit before shedding load
          for (const i of order) if (!commit[i][h] && avail(i, t)) commit[i][h] = 1;
          r = ed(t, Math.max(resid, 0), tt, h, true);
        }
        if (r.shed > 1e-6 && hCap > 0 && hyd[h] < hA - 1e-6) {
          // draw on reservoir storage beyond the daily schedule (repaid over the following days)
          const extra = Math.min(hA - hyd[h], r.shed);
          for (const i of hydroIdx) out.P[i][tt] = avail(i, t) ? (hyd[h] + extra) * U[i].Pmax / hA : 0;
          hydroDebt += extra; hyd[h] += extra; resid -= extra;
          r = ed(t, Math.max(resid, 0), tt, h, true);
        }
        if (resid < 0) curt = -resid;
        let over = r.over;
        if (over > 0) {
          // reduce hydro first, then curtail renewables
          let hydCut = Math.min(over, Math.max(0, hyd[h] * 0.9));
          if (hydCut > 0 && hCap > 0) { const f = (hyd[h] - hydCut) / Math.max(1e-9, hyd[h]); for (const i of hydroIdx) out.P[i][tt] *= f; over -= hydCut; }
          curt += over;
        }
        curt = Math.min(curt, vre[h]);
        const vf = vre[h] > 0 ? (vre[h] - curt) / vre[h] : 1;
        out.solar[tt] *= vf; out.wind[tt] *= vf; out.curt[tt] = curt;
        out.load[tt] = ldv[h]; out.shed[tt] = r.shed; out.bess[tt] = bnet[h];
        soc = Math.min(bE, Math.max(0, soc - (bnet[h] > 0 ? bnet[h] : bnet[h] * bEta)));
        out.soc[tt] = soc;
        let price = r.price, marg = r.marg;
        // hydro is the marginal resource when no thermal unit is part-loaded and the reservoir is flexible
        if (hCap > 0 && r.shed <= 1e-6 && (marg === -1 || price < waterValue) && hyd[h] > 0.08 * hA + 1e-3 && hyd[h] < hA - 1e-3 && curt < 1e-3) { price = Math.max(price, waterValue); marg = -3; }
        if (curt > 1e-3 && r.shed <= 0) { price = Math.min(price, o.priceFloor); marg = -4; }
        out.price[tt] = price; out.marg[tt] = marg;
        let co2 = 0, c = 0;
        for (let i = 0; i < nU; i++) {
          const p = out.P[i][tt]; if (p <= 0) continue;
          co2 += p * U[i].efMWh; c += p * srmc(U[i], o.sc);
        }
        out.co2[tt] = co2; out.cost[tt] = c + r.shed * o.voll;
      }
      // starts and carry-over state
      for (const i of order) {
        for (let h = 0; h < 24; h++) {
          const was = h === 0 ? on[i] : (out.P[i][di * 24 + h - 1] > 0 ? 1 : 0), now = out.P[i][di * 24 + h] > 0 ? 1 : 0;
          if (now && !was) { out.starts[i]++; out.cost[di * 24 + h] += U[i].startCost; }
          if (now) upFor[i] = was ? upFor[i] + 1 : 1; else upFor[i] = 0;
        }
        on[i] = out.P[i][di * 24 + 23] > 0 ? 1 : 0;
      }
    }
    return out;
  }

  // Aggregate results by unit, fuel, month
  function summarise(sys, out, o) {
    o = o || {};
    const U = sys.units, T = out.T;
    const per = U.map((u, i) => {
      let E = 0, rev = 0, hrs = 0;
      const P = out.P[i];
      for (let t = 0; t < T; t++) { E += P[t]; rev += P[t] * out.price[t]; if (P[t] > 0) hrs++; }
      const vc = E * out.srmc[i], start = out.starts[i] * u.startCost;
      return { name: u.name, fuel: u.fuel, cap: u.Pmax, E, cf: isFinite(u.Pmax) && u.Pmax > 0 ? E / (u.Pmax * T) : 0, rev, vc, start, margin: rev - vc - start, hrs, starts: out.starts[i], co2: E * u.efMWh, srmc: out.srmc[i], capture: E > 0 ? rev / E : 0 };
    });
    let Es = 0, Ew = 0, revS = 0, revW = 0, curt = 0, shed = 0, load = 0, co2 = 0, cost = 0, bessE = 0, bessRev = 0;
    for (let t = 0; t < T; t++) {
      Es += out.solar[t]; Ew += out.wind[t]; revS += out.solar[t] * out.price[t]; revW += out.wind[t] * out.price[t];
      curt += out.curt[t]; shed += out.shed[t]; load += out.load[t]; co2 += out.co2[t]; cost += out.cost[t];
      if (out.bess[t] > 0) bessE += out.bess[t]; bessRev += out.bess[t] * out.price[t];
    }
    const byFuel = {};
    per.forEach(p => { byFuel[p.fuel] = (byFuel[p.fuel] || 0) + p.E; });
    byFuel.solar = Es; byFuel.wind = Ew;
    let pw = 0; for (let t = 0; t < T; t++) pw += out.price[t] * out.load[t];
    const months = MONTHS.map(() => ({}));
    out.dayList.forEach((d, di) => {
      const m = monthOfDay(d);
      for (let h = 0; h < 24; h++) {
        const t = di * 24 + h, M = months[m];
        U.forEach((u, i) => { M[u.fuel] = (M[u.fuel] || 0) + out.P[i][t]; });
        M.solar = (M.solar || 0) + out.solar[t]; M.wind = (M.wind || 0) + out.wind[t];
        M._p = (M._p || 0) + out.price[t]; M._n = (M._n || 0) + 1;
      }
    });
    const reE = Es + Ew + (byFuel.hydro || 0) + (byFuel.geo || 0);
    return {
      per, byFuel, months, Es, Ew, revS, revW, curt, shed, load, co2, cost, bessE, bessRev,
      avgPrice: mean(out.price), loadWeighted: load > 0 ? pw / load : 0, reShare: load > 0 ? reE / (load - shed) : 0,
      intensity: load > 0 ? co2 / (load - shed) : 0
    };
  }

  /* ---------- DC network screening of hourly dispatch ---------- */
  function screenLines(sys, out, o) {
    o = o || {};
    if (!W.PSDispatch || !W.PSDispatch.sensitivities) return null;
    const net = sys.net;
    let S;
    try { S = W.PSDispatch.sensitivities(net); } catch (e) { return null; }
    if (!S || !S.P || !S.P.length) return null;
    const nb = net.buses.length, ix = S.ix, T = out.T;
    let base;
    try { base = W.PSPowerFlow.runPowerFlow(net, { loadScale: 1, genScale: 1 }); } catch (e) { base = null; }
    const rate = S.lines.map(k => {
      const br = net.branches[k];
      return br.rate > 0 ? br.rate : Math.max(1.35 * ((base && base.branches[k] && base.branches[k].Smax) || 0), 10);
    });
    const derived = S.lines.some(k => !(net.branches[k].rate > 0));
    const nL = S.lines.length;
    const over = new Int32Array(nL), maxL = new Float64Array(nL), flows = S.lines.map(() => new Float32Array(T));
    const inj = new Float64Array(nb);
    const ub = sys.units.map(u => ix.get(u.bus));
    const sb = sys.solar.map(s => ix.get(s.bus)), wb = sys.wind.map(s => ix.get(s.bus)), bb = sys.bess.map(s => ix.get(s.bus));
    const sC = sys.solar.reduce((a, s) => a + s.cap, 0) || 1, wC = sys.wind.reduce((a, s) => a + s.cap, 0) || 1, bC = sys.bess.reduce((a, s) => a + s.cap, 0) || 1;
    for (let t = 0; t < T; t++) {
      inj.fill(0);
      for (let i = 0; i < sys.units.length; i++) if (ub[i] != null) inj[ub[i]] += out.P[i][t];
      sys.solar.forEach((s, j) => { if (sb[j] != null) inj[sb[j]] += out.solar[t] * s.cap / sC; });
      sys.wind.forEach((s, j) => { if (wb[j] != null) inj[wb[j]] += out.wind[t] * s.cap / wC; });
      sys.bess.forEach((s, j) => { if (bb[j] != null) inj[bb[j]] += out.bess[t] * s.cap / bC; });
      const L = out.load[t] - out.shed[t];
      for (let b = 0; b < nb; b++) inj[b] -= L * sys.loadShare[b];
      for (let l = 0; l < nL; l++) {
        const row = S.P[l]; let f = 0;
        for (let b = 0; b < nb; b++) f += row[b] * inj[b];
        flows[l][t] = f;
        const ld = Math.abs(f) / rate[l];
        if (ld > 1) over[l]++;
        if (ld > maxL[l]) maxL[l] = ld;
      }
    }
    return { lines: S.lines, rate, over, maxL, flows, derived };
  }

  /* ---------- representative days (k-means on load, solar, wind) ---------- */
  function repDays(prof, k, seed, extra) {
    extra = extra || {};
    const feats = [];
    const sW = extra.solarW == null ? 0.6 : extra.solarW, wW = extra.windW == null ? 0.6 : extra.windW;
    for (let d = 0; d < DAYS; d++) {
      const f = new Float64Array(72);
      for (let h = 0; h < 24; h++) { const t = d * 24 + h; f[h] = prof.load[t]; f[24 + h] = sW * prof.sol[t]; f[48 + h] = wW * prof.wnd[t]; }
      feats.push(f);
    }
    // peak net-load day kept as its own cluster
    let peakD = 0, peakV = -1;
    for (let d = 0; d < DAYS; d++) for (let h = 0; h < 24; h++) {
      const t = d * 24 + h, v = prof.load[t] - 0.3 * prof.sol[t] - 0.3 * prof.wnd[t];
      if (v > peakV) { peakV = v; peakD = d; }
    }
    const r = rng(seed || 5);
    const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - b[i]; s += x * x; } return s; };
    const kk = Math.max(1, k - 1);
    const pool = Array.from({ length: DAYS }, (_, d) => d).filter(d => d !== peakD);
    const C = [Float64Array.from(feats[pool[Math.floor(r.u() * pool.length)]])];
    while (C.length < kk) {
      const D = pool.map(d => Math.min(...C.map(c => dist(feats[d], c))));
      const tot = D.reduce((a, b) => a + b, 0); let x = r.u() * tot, j = 0;
      for (; j < D.length - 1; j++) { x -= D[j]; if (x <= 0) break; }
      C.push(Float64Array.from(feats[pool[j]]));
    }
    let asg = new Int32Array(pool.length);
    for (let it = 0; it < 30; it++) {
      let moved = 0;
      pool.forEach((d, j) => {
        let best = 0, bv = Infinity;
        C.forEach((c, ci) => { const v = dist(feats[d], c); if (v < bv) { bv = v; best = ci; } });
        if (asg[j] !== best) { asg[j] = best; moved++; }
      });
      C.forEach((c, ci) => {
        const mem = pool.filter((d, j) => asg[j] === ci); if (!mem.length) return;
        c.fill(0); mem.forEach(d => feats[d].forEach((v, i) => c[i] += v / mem.length));
      });
      if (!moved && it) break;
    }
    const days = [], weights = [];
    C.forEach((c, ci) => {
      const mem = pool.filter((d, j) => asg[j] === ci); if (!mem.length) return;
      let best = mem[0], bv = Infinity;
      mem.forEach(d => { const v = dist(feats[d], c); if (v < bv) { bv = v; best = d; } });
      days.push(best); weights.push(mem.length);
    });
    days.push(peakD); weights.push(1);
    const ord = days.map((d, i) => i).sort((a, b) => days[a] - days[b]);
    return { days: ord.map(i => days[i]), weights: ord.map(i => weights[i]), peakDay: peakD };
  }

  /* ---------- capacity expansion (LT plan) ---------- */
  // One investment stage: LP over representative days, copper-plate, with
  // investment, retirement-adjusted existing fleet, storage, hydro budgets,
  // carbon cap or price, renewable target and planning reserve margin.
  function expansionStage(sys, prof, rd, st) {
    const LP = W.PSLP.create();
    const D = rd.days, Wt = rd.weights, nD = D.length, T = nD * 24;
    const sc = st.sc || {};
    const U = sys.units.filter((u, i) => !st.retired[i]);
    const Ui = sys.units.map((u, i) => i).filter(i => !st.retired[i]);
    const techs = st.techs;
    const solCap = sys.solar.reduce((a, s) => a + s.cap, 0), wndCap = sys.wind.reduce((a, s) => a + s.cap, 0);
    const bP0 = sys.bess.reduce((a, b) => a + b.cap, 0), bE0 = sys.bess.reduce((a, b) => a + b.energy, 0);
    const prevBuild = st.prevBuild || {};
    const cvar = {};
    techs.forEach(tc => {
      if (!tc.enabled) return;
      const ann = crf(st.wacc, tc.life) * tc.capex * 1000 * tc.capexMult + tc.fom * 1000;
      const max = Math.max(0, tc.maxGW * 1000 - (prevBuild[tc.id] || 0));
      cvar[tc.id] = { v: LP.addVar(ann, 0, max, "new " + tc.id), ann, tc };
    });
    const loadMW = h => st.peak * prof.load[h];
    const bal = [], Pv = Ui.map(() => []), newP = {}, ch = [], dis = [], soc = [], shed = [], curt = [];
    techs.forEach(tc => { if (cvar[tc.id] && (tc.kind === "thermal" || tc.kind === "firm")) newP[tc.id] = []; });
    const cost = Ui.map(i => srmc(sys.units[i], sc));
    const newCost = tc => (tc.kind === "thermal" ? tc.HR * (FUEL_PRICE(tc.fuel, sys, sc)) + tc.vom + (sc.co2 || 0) * tc.HR * FUELS[tc.fuel].ef : tc.vom + (sc.co2 || 0) * (tc.efMWh || 0));
    const hydroBudget = [];
    const hasBess = bP0 > 0 || cvar.bess;
    const eta = (techs.find(t => t.id === "bess") || { eta: 0.88 }).eta, sq = Math.sqrt(eta);
    const bHours = (techs.find(t => t.id === "bess") || { hours: 4 }).hours;
    const co2Terms = [], reTerms = [];
    for (let di = 0; di < nD; di++) {
      const d = D[di], w = Wt[di], m = monthOfDay(d);
      const hydroTerms = [];
      for (let h = 0; h < 24; h++) {
        const t = d * 24 + h, tt = di * 24 + h;
        const terms = [];
        Ui.forEach((i, j) => {
          const u = sys.units[i];
          const cap = isFinite(u.Pmax) ? u.Pmax * (1 - u.FOR) : 1e6;
          const v = LP.addVar(w * cost[j], 0, cap, "");
          Pv[j].push(v); terms.push([v, 1]);
          co2Terms.push([v, w * u.efMWh]);
          if (u.fuel === "hydro" || u.fuel === "geo") reTerms.push([v, w]);
          if (u.fuel === "hydro") hydroTerms.push([v, 1]);
        });
        Object.keys(newP).forEach(id => {
          const c = cvar[id], tc = c.tc;
          const v = LP.addVar(w * newCost(tc), 0, Infinity, "");
          newP[id].push(v); terms.push([v, 1]);
          LP.addRow([[v, 1], [c.v, -(tc.kind === "firm" ? tc.cf : 0.95)]], "<=", 0);
          const ef = tc.kind === "thermal" ? tc.HR * FUELS[tc.fuel].ef : (tc.efMWh || 0);
          if (ef) co2Terms.push([v, w * ef]);
          if (tc.re) reTerms.push([v, w]);
        });
        // existing + new variable renewables enter the balance directly (curtailment is a free spill)
        const sol = prof.sol[t], wnd = prof.wnd[t];
        if (cvar.solar) terms.push([cvar.solar.v, sol]);
        if (cvar.wind) terms.push([cvar.wind.v, wnd]);
        const fixedRE = solCap * sol + wndCap * wnd;
        const sp = LP.addVar(0, 0, Infinity, ""); curt.push(sp); terms.push([sp, -1]);
        const sh = LP.addVar(w * st.voll, 0, Infinity, ""); shed.push(sh); terms.push([sh, 1]);
        if (hasBess) {
          const c = LP.addVar(0.1 * w, 0, Infinity, ""), x = LP.addVar(0.1 * w, 0, Infinity, ""), s = LP.addVar(0, 0, Infinity, "");
          ch.push(c); dis.push(x); soc.push(s);
          terms.push([x, 1], [c, -1]);
          const pRow = [[c, 1]], xRow = [[x, 1]], sRow = [[s, 1]];
          if (cvar.bess) { pRow.push([cvar.bess.v, -1]); xRow.push([cvar.bess.v, -1]); sRow.push([cvar.bess.v, -bHours]); }
          LP.addRow(pRow, "<=", bP0); LP.addRow(xRow, "<=", bP0); LP.addRow(sRow, "<=", bE0);
          const prev = h === 0 ? null : soc[tt - 1];
          // soc_t = soc_{t-1} + sqrt(eta) ch - dis/sqrt(eta); cyclic within each representative day
          const row = [[s, 1], [c, -sq], [x, 1 / sq]];
          if (prev != null) row.push([prev, -1]);
          LP.addRow(row, "=", 0);
          if (h === 23) LP.addRow([[s, 1], [soc[di * 24], -1], [ch[di * 24], -sq], [dis[di * 24], 1 / sq]], "=", 0);
        }
        bal.push(LP.addRow(terms, "=", loadMW(t) - fixedRE));
        reTerms.push([sp, -w]);
      }
      if (hydroTerms.length) {
        const hyd = Ui.filter(i => sys.units[i].fuel === "hydro").reduce((a, i) => a + sys.units[i].Pmax, 0);
        hydroBudget.push(LP.addRow(hydroTerms, "<=", hyd * 24 * (st.hydroCF || 0.45) * prof.hydro[m] * (st.hydroFactor || 1)));
      }
    }
    // renewable energy target (share of annual demand)
    let reRow = -1, co2Row = -1, prmRow = -1;
    const annLoad = D.reduce((a, d, di) => { let s = 0; for (let h = 0; h < 24; h++) s += loadMW(d * 24 + h); return a + Wt[di] * s; }, 0);
    const fixedREann = D.reduce((a, d, di) => { let s = 0; for (let h = 0; h < 24; h++) s += solCap * prof.sol[d * 24 + h] + wndCap * prof.wnd[d * 24 + h]; return a + Wt[di] * s; }, 0);
    if (st.reTarget > 0) {
      const terms = reTerms.slice();
      if (cvar.solar) terms.push([cvar.solar.v, D.reduce((a, d, di) => { let s = 0; for (let h = 0; h < 24; h++) s += prof.sol[d * 24 + h]; return a + Wt[di] * s; }, 0)]);
      if (cvar.wind) terms.push([cvar.wind.v, D.reduce((a, d, di) => { let s = 0; for (let h = 0; h < 24; h++) s += prof.wnd[d * 24 + h]; return a + Wt[di] * s; }, 0)]);
      reRow = LP.addRow(terms, ">=", st.reTarget * annLoad - fixedREann);
    }
    if (st.co2Cap != null && isFinite(st.co2Cap)) co2Row = LP.addRow(co2Terms, "<=", st.co2Cap);
    // planning reserve margin on derated capacity
    if (st.prm != null && st.prm >= 0) {
      const terms = [];
      let firm = 0;
      Ui.forEach(i => { const u = sys.units[i]; firm += (isFinite(u.Pmax) ? u.Pmax : 0) * u.credit; });
      firm += solCap * 0.05 + wndCap * 0.12 + bP0 * 0.8;
      Object.values(cvar).forEach(c => terms.push([c.v, c.tc.credit]));
      const peak = Math.max(...D.map(d => { let m = 0; for (let h = 0; h < 24; h++) m = Math.max(m, loadMW(d * 24 + h)); return m; }));
      if (terms.length) prmRow = LP.addRow(terms, ">=", (1 + st.prm) * peak - firm);
    }
    const res = LP.solve({ maxIter: 2e5 });
    if (res.status !== "optimal") return { ok: false, status: res.status, rows: LP.nRows, vars: LP.nVars };
    const x = res.x, du = res.duals;
    const build = {}; Object.keys(cvar).forEach(id => build[id] = x[cvar[id].v]);
    // energy by technology and hourly results on representative days
    const hourly = { load: [], price: [], shed: [], curt: [], stack: {} };
    const add = (k, tt, v) => { (hourly.stack[k] = hourly.stack[k] || new Array(T).fill(0))[tt] += v; };
    const Efuel = {}; let co2 = 0, opex = 0, shedE = 0, curtE = 0, reE = 0;
    for (let di = 0; di < nD; di++) for (let h = 0; h < 24; h++) {
      const tt = di * 24 + h, t = D[di] * 24 + h, w = Wt[di];
      hourly.load.push(loadMW(t)); hourly.price.push(du[bal[tt]] / w); hourly.shed.push(x[shed[tt]]); hourly.curt.push(x[curt[tt]]);
      Ui.forEach((i, j) => { const p = x[Pv[j][tt]], u = sys.units[i]; add(u.fuel, tt, p); Efuel[u.fuel] = (Efuel[u.fuel] || 0) + w * p; co2 += w * p * u.efMWh; opex += w * p * cost[j]; if (u.fuel === "hydro" || u.fuel === "geo") reE += w * p; });
      Object.keys(newP).forEach(id => { const tc = cvar[id].tc, p = x[newP[id][tt]]; const k = "new_" + id; add(k, tt, p); Efuel[k] = (Efuel[k] || 0) + w * p; const ef = tc.kind === "thermal" ? tc.HR * FUELS[tc.fuel].ef : (tc.efMWh || 0); co2 += w * p * ef; opex += w * p * newCost(tc); if (tc.re) reE += w * p; });
      const s = (solCap + (build.solar || 0)) * prof.sol[t], wv = (wndCap + (build.wind || 0)) * prof.wnd[t];
      const cu = x[curt[tt]], tot = s + wv, f = tot > 0 ? Math.max(0, tot - cu) / tot : 1;
      add("solar", tt, s * f); add("wind", tt, wv * f); Efuel.solar = (Efuel.solar || 0) + w * s * f; Efuel.wind = (Efuel.wind || 0) + w * wv * f; reE += w * (s + wv) * f;
      if (hasBess) { const v = x[dis[tt]] - x[ch[tt]]; add("bess", tt, v); }
      shedE += w * x[shed[tt]]; curtE += w * cu;
    }
    const capCost = Object.keys(cvar).reduce((a, id) => a + cvar[id].ann * build[id], 0);
    return {
      ok: true, build, Efuel, co2, opex, capCost, shedE, curtE, reShare: reE / Math.max(1, annLoad - shedE), annLoad, hourly, T, days: D, weights: Wt,
      prices: { energy: hourly.price, capacity: prmRow >= 0 ? du[prmRow] / 1000 : 0, co2: co2Row >= 0 ? -du[co2Row] : 0, re: reRow >= 0 ? du[reRow] : 0 },
      lp: { rows: LP.nRows, vars: LP.nVars, iters: res.iters, ms: res.ms }, obj: res.obj
    };
  }
  function FUEL_PRICE(fuel, sys, sc) {
    // representative fuel price for new-build plant: median of existing units of that fuel family, else defaults
    const fam = fuel === "coal" ? ["coal"] : ["ccgt", "ocgt"];
    const fps = sys.units.filter(u => fam.includes(u.fuel) && u.fp > 0).map(u => u.fp).sort((a, b) => a - b);
    const base = fps.length ? fps[Math.floor(fps.length / 2)] : (fuel === "coal" ? 3.5 : 9);
    const m = fuel === "coal" ? (sc.coalMult || 1) : (sc.gasMult || 1);
    return base * m;
  }

  /* ---------- adequacy (PASA) Monte Carlo ---------- */
  function adequacy(sys, o) {
    o = Object.assign({ samples: 100, seed: 1, loc: "akl", maint: "levelised", peakSigma: 0.03, extraFirm: 0, solarMult: 1, windMult: 1, bessMult: 1, loadMult: 1, hydroCF: 0.45, keep: false }, o || {});
    const U = sys.units;
    const profs = [];
    const weeklyPeak = new Float64Array(52);
    const prof0 = annualProfiles({ loc: o.loc, seed: o.seed });
    for (let w = 0; w < 52; w++) { let m = 0; for (let t = w * 168; t < (w + 1) * 168; t++) m = Math.max(m, prof0.load[t]); weeklyPeak[w] = m * sys.peak * o.loadMult; }
    const maint = scheduleMaintenance(U, weeklyPeak, o.maint);
    const r = rng(o.seed * 104729 + 7);
    const solC = sys.solar.reduce((a, s) => a + s.cap, 0) * o.solarMult, wndC = sys.wind.reduce((a, s) => a + s.cap, 0) * o.windMult;
    const bP = sys.bess.reduce((a, b) => a + b.cap, 0) * o.bessMult, bE = sys.bess.reduce((a, b) => a + b.energy, 0) * o.bessMult;
    const hIdx = U.map((u, i) => i).filter(i => U[i].fuel === "hydro");
    const samples = [];
    for (let s = 0; s < o.samples; s++) {
      const prof = s === 0 ? prof0 : annualProfiles({ loc: o.loc, seed: o.seed + 1000 * s + 1 });
      const av = sampleAvail(U, r);
      const pk = sys.peak * o.loadMult * (1 + o.peakSigma * r.n());
      const thermal = new Float32Array(H), hydroCap = new Float32Array(H), load = new Float32Array(H), vre = new Float32Array(H);
      for (let t = 0; t < H; t++) {
        let a = 0, hc = 0;
        for (let i = 0; i < U.length; i++) {
          const u = U[i];
          if (!av[i][t]) continue;
          if (maint.start[i] >= 0 && t >= maint.start[i] * 168 && t < (maint.start[i] + maint.weeks[i]) * 168) continue;
          if (u.fuel === "hydro") hc += u.Pmax; else a += isFinite(u.Pmax) ? u.Pmax : 0;
        }
        thermal[t] = a; hydroCap[t] = hc;
        load[t] = pk * prof.load[t]; vre[t] = solC * prof.sol[t] + wndC * prof.wnd[t];
      }
      samples.push({ thermal, hydroCap, load, vre, hydroM: prof.hydro });
    }
    const hydroTot = hIdx.reduce((a, i) => a + U[i].Pmax, 0);
    function evaluate(firmAdd, bPx, bEx, vreMult, loadAdd) {
      firmAdd = firmAdd || 0; bPx = bPx == null ? bP : bPx; bEx = bEx == null ? bE : bEx; vreMult = vreMult == null ? 1 : vreMult; loadAdd = loadAdd || 0;
      let lolH = 0, eue = 0, lolDays = 0, events = 0;
      const perS = [], lolByMH = new Float64Array(12 * 24), shortByWeek = new Float64Array(52);
      for (const S of samples) {
        let soc = bEx, sH = 0, sE = 0, inEvent = false;
        // hydro reservoir: daily inflow energy, used only to cover shortfalls, storage up to 45 days of inflow
        const daily = m => hydroTot * 24 * o.hydroCF * S.hydroM[m];
        let res = 10 * daily(0);
        for (let d = 0; d < DAYS; d++) {
          const m = monthOfDay(d);
          res = Math.min(res + daily(m), 45 * hydroTot * 24 * o.hydroCF);
          let dayShort = false;
          for (let h = 0; h < 24; h++) {
            const t = d * 24 + h;
            let m2 = S.thermal[t] + firmAdd + vreMult * S.vre[t] - S.load[t] - loadAdd;
            if (m2 < 0 && res > 0) { const q = Math.min(S.hydroCap[t], -m2, res); res -= q; m2 += q; }
            if (m2 < 0 && soc > 0) { const q = Math.min(-m2, bPx, soc); soc -= q; m2 += q; }
            else if (m2 > 0 && soc < bEx) { const q = Math.min(m2, bPx, (bEx - soc) / 0.9); soc += 0.9 * q; }
            if (m2 < -1e-6) {
              sH++; sE += -m2; dayShort = true; lolByMH[m * 24 + h]++; shortByWeek[Math.min(51, Math.floor(t / 168))] += -m2;
              if (!inEvent) { events++; inEvent = true; }
            } else inEvent = false;
          }
          if (dayShort) lolDays++;
        }
        lolH += sH; eue += sE; perS.push({ lolh: sH, eue: sE });
      }
      const n = samples.length;
      const totLoad = samples.reduce((a, S) => a + sum(S.load), 0) / n;
      return { lole: lolH / n, eue: eue / n, lold: lolDays / n, events: events / n, neue: eue / n / totLoad, perS, lolByMH: Array.from(lolByMH, v => v / n), shortByWeek: Array.from(shortByWeek, v => v / n), lolp: lolH / n / H };
    }
    const base = evaluate();
    // weekly reserve margin after maintenance (deterministic view, PASA style)
    const capW = new Float64Array(52);
    for (let w = 0; w < 52; w++) {
      let c = 0;
      U.forEach((u, i) => { if (!isFinite(u.Pmax)) return; const inM = maint.start[i] >= 0 && w >= maint.start[i] && w < maint.start[i] + maint.weeks[i]; if (!inM) c += u.Pmax * (1 - u.FOR); });
      capW[w] = c + 0.05 * solC + 0.12 * wndC + 0.8 * bP;
    }
    // effective load-carrying capability: perfect capacity equivalent to each resource class
    function elcc(remove) {
      const target = base.lole;
      if (target <= 1e-9) return null;
      const r0 = remove();
      let lo = 0, hi = r0.nameplate || 1;
      if (r0.lole <= target) return { mw: 0, pct: 0 };
      for (let it = 0; it < 11; it++) {
        const mid = 0.5 * (lo + hi);
        const v = r0.with(mid).lole;
        if (v > target) lo = mid; else hi = mid;
      }
      return { mw: hi, pct: r0.nameplate > 0 ? hi / r0.nameplate : 0 };
    }
    const el = {};
    if (o.elcc) {
      if (solC > 0) {
        // solar share of vre is time-varying; approximate by scaling the solar+wind together weighted by energy
        el.solarwind = elcc(() => ({ nameplate: solC + wndC, lole: evaluate(0, bP, bE, 0).lole, with: mw => evaluate(mw, bP, bE, 0) }));
      } else if (wndC > 0) el.solarwind = elcc(() => ({ nameplate: wndC, lole: evaluate(0, bP, bE, 0).lole, with: mw => evaluate(mw, bP, bE, 0) }));
      if (bP > 0) el.bess = elcc(() => ({ nameplate: bP, lole: evaluate(0, 0, 0).lole, with: mw => evaluate(mw, 0, 0) }));
    }
    return { base, maint, weeklyPeak: Array.from(weeklyPeak), capW: Array.from(capW), elcc: el, samples: o.samples, evaluate };
  }

  /* ---------- market power: offers by portfolio ---------- */
  function assignCompanies(sys, n) {
    const ids = sys.units.map((u, i) => i).filter(i => isFinite(sys.units[i].Pmax) && sys.units[i].fuel !== "import").sort((a, b) => sys.units[b].Pmax - sys.units[a].Pmax);
    const owner = sys.units.map(() => -1), cap = new Array(n).fill(0);
    ids.forEach(i => { let j = cap.indexOf(Math.min(...cap)); owner[i] = j; cap[j] += sys.units[i].Pmax; });
    return owner;
  }

  // residual supply index per company for each hour
  function rsi(sys, out, owner, nC) {
    const T = out.T, R = Array.from({ length: nC }, () => new Float32Array(T));
    const capC = new Array(nC).fill(0); let totCap = 0;
    sys.units.forEach((u, i) => { const c = isFinite(u.Pmax) ? u.Pmax : 0; totCap += c; if (owner[i] >= 0) capC[owner[i]] += c; });
    for (let t = 0; t < T; t++) {
      const supply = totCap + out.solar[t] + out.wind[t] + Math.max(0, out.bess[t]);
      const dem = out.load[t];
      for (let c = 0; c < nC; c++) R[c][t] = dem > 0 ? (supply - capC[c]) / dem : 9;
    }
    return R;
  }

  /* ---------- risk / Monte Carlo price forecasting ---------- */
  function scenarioDraws(n, seed, o) {
    const r = rng(seed * 31 + 1);
    const out = [];
    for (let s = 0; s < n; s++) {
      out.push({
        gasMult: Math.exp(o.gasSigma * r.n() - 0.5 * o.gasSigma * o.gasSigma),
        coalMult: Math.exp(o.coalSigma * r.n() - 0.5 * o.coalSigma * o.coalSigma),
        co2: Math.max(0, o.co2 * (1 + o.co2Sigma * r.n())),
        loadMult: 1 + o.loadSigma * r.n(),
        hydroFactor: Math.max(0.4, 1 + o.hydroSigma * r.n()),
        weatherSeed: 1 + Math.floor(r.u() * 9999)
      });
    }
    return out;
  }

  W.PSPlan = { H, DAYS, MONTHS, MONTH_START, MONTH_DAYS, monthOfDay, rng, quantile, mean, sum, annualProfiles, FUELS, VRE, TECHS, crf, fleet, srmc,
    sampleAvail, scheduleMaintenance, simulateYear, summarise, screenLines, repDays, expansionStage, adequacy, assignCompanies, rsi, scenarioDraws, classify, location, fuelPrice: FUEL_PRICE };
})(typeof window !== "undefined" ? window : globalThis);
