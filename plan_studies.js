/* PowerScope studies: Planning & markets (capacity expansion, production cost, PASA,
 * market simulation, price/risk, gas–electric–hydrogen). Registered into PSStudies. */
(function (W) {
  "use strict";
  const P = W.PSPlan;
  /* ---------- shared UI helpers (same markup as the built-in studies) ---------- */
  const f0 = x => x != null && isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–";
  const f1 = x => x != null && isFinite(x) ? x.toFixed(1) : "–";
  const f2 = x => x != null && isFinite(x) ? x.toFixed(2) : "–";
  const opt = (v, t, sel) => `<option value="${v}"${sel ? " selected" : ""}>${t}</option>`;
  const field = (lbl, ctl, out) => `<div class="field"><div class="row"><span class="lbl">${lbl}</span>${out != null ? `<output>${out}</output>` : ""}</div>${ctl}</div>`;
  const seg = (id, items, val) => `<div class="seg" id="${id}" role="group">${items.map(([v, t]) => `<button data-v="${v}" aria-pressed="${String(v) === String(val)}">${t}</button>`).join("")}</div>`;
  const range = (id, min, max, step, val) => `<input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}">`;
  const check = (id, on, txt) => `<label class="check"><input type="checkbox" id="${id}" ${on ? "checked" : ""}> ${txt}</label>`;
  const table = (title, csvId, head, rows) => `<div class="chart-card"><div class="hd"><p>${title}</p>${csvId ? `<button class="btn" data-csv="${csvId}">CSV</button>` : ""}</div></div><div class="tbl-wrap"><table class="data"><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const card = html => `<div class="chart-card">${html}</div>`;
  function bindSeg(el, id, cb) {
    const g = el.querySelector("#" + id); if (!g) return;
    g.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; g.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); cb(b.dataset.v); });
  }
  function bindRange(el, id, cb, fmt, delay) {
    const r = el.querySelector("#" + id); if (!r) return;
    r.oninput = e => {
      const v = +e.target.value, out = e.target.parentElement.querySelector("output");
      if (out && fmt) out.textContent = fmt(v);
      clearTimeout(r._t); r._t = setTimeout(() => cb(v), delay == null ? 250 : delay);
    };
  }
  function bindCheck(el, id, cb) { const c = el.querySelector("#" + id); if (c) c.onchange = e => cb(e.target.checked); }
  function bindSel(el, id, cb) { const c = el.querySelector("#" + id); if (c) c.onchange = e => cb(e.target.value); }
  const locSel = (id, v) => `<select id="${id}" style="width:100%">${(W.PSRenew.LOCATIONS || []).map(l => opt(l.id, l.name, l.id === v)).join("")}</select>`;
  const csv = (h, rows) => W.PSExport.csv(h, rows);
  const FUEL_ORDER = ["nuclear", "geo", "hydro", "coal", "ccgt", "ocgt", "diesel", "import", "wind", "solar", "bess", "new_geo", "new_ccgt", "new_ocgt"];
  const COL = { nuclear: "#4a9e8a", geo: "#9c6bd6", hydro: "#3987e5", coal: "#6f6253", ccgt: "#e0a03a", ocgt: "#e66a3a", diesel: "#b05050", import: "#8a96a3", wind: "#2fb58b", solar: "#f0c419", bess: "#d55181", new_geo: "#b996ea", new_ccgt: "#f0c070", new_ocgt: "#f59a72", shed: "#d03b3b", curt: "#7c8fa2" };
  const NAME = k => ({ new_geo: "New geothermal", new_ccgt: "New CCGT", new_ocgt: "New OCGT", bess: "Battery", curt: "Curtailed", shed: "Unserved" }[k] || (P.FUELS[k] ? P.FUELS[k].name : P.VRE[k] ? P.VRE[k].name : k));
  const hasGen = net => net.gens.some(g => g.on !== false && g.kind !== "condenser");
  const noPlan = net => {
    const s = P.fleet(net);
    if (!s.units.length && !s.solar.length && !s.wind.length) return "This network has no generation to plan.";
    if (s.peak < 1) return "This network has no load: pick a transmission network such as IEEE 39-bus, Kundur two-area or New Zealand.";
    return null;
  };
  const errStudy = msg => ({ error: msg });
  const errKpi = r => [["Study", "–", "", ["critical", r.error]]];
  const errTabs = r => [{ id: "m", name: "Result", html: card(`<p>${r.error}</p>`) }];
  const errExplain = r => ({ what: `<p>${r.error}</p>`, concept: "", tries: [] });

  /* ================================================================
   * 1. Capacity expansion (long-term plan)
   * ================================================================ */
  const capexp = {
    id: "capexp", title: "Capacity expansion · long-term plan (LT)", heavy: true,
    defaults: { loc: "akl", seed: 1, years: "2027,2030,2035,2040", growth: 1.5, days: 4, wacc: 7, policy: "price", co2: 50, co2Step: 4, capPct: 60, reTarget: 0, prm: 15, retire: "never", gasMult: 1, learn: true, voll: 10000,
      techs: { solar: [1, 1100, 99], wind: [1, 1900, 99], bess: [1, 1300, 99], ccgt: [1, 1400, 99], ocgt: [1, 900, 99], geo: [1, 5200, 0.6] } },
    settings: ctx => {
      const c = ctx.cfg;
      const trows = P.TECHS.map(t => { const v = c.techs[t.id] || [1, t.capex, t.maxGW]; return `<div class="fr" style="grid-template-columns:auto 1fr 70px 58px"><input type="checkbox" data-te="${t.id}" ${v[0] ? "checked" : ""} aria-label="Allow ${t.name}"><span>${t.name}</span><input type="number" data-tc="${t.id}" value="${v[1]}" step="50" min="0" aria-label="Capex $/kW" title="Overnight capex, $/kW"><input type="number" data-tm="${t.id}" value="${v[2]}" step="0.1" min="0" aria-label="Max GW" title="Build limit over the horizon, GW"></div>`; }).join("");
      return field("Weather & load location", locSel("ceLoc", c.loc)) +
        field("Investment years", seg("ceYears", [["2030,2040", "2030 · 40"], ["2027,2030,2035,2040", "2027–40"], ["2030,2035,2040,2045,2050", "2030–50"]], c.years)) +
        field("Demand growth", range("ceGrow", 0, 4, 0.1, c.growth), `${c.growth.toFixed(1)} %/yr`) +
        field("Representative days per year", seg("ceDays", [[3, "3"], [4, "4"], [6, "6"], [8, "8"]], c.days)) +
        field("Carbon policy", seg("cePol", [["none", "None"], ["price", "Carbon price"], ["cap", "Emissions cap"]], c.policy)) +
        (c.policy === "price" ? field("Carbon price (first year, + per year)", range("ceCo2", 0, 200, 5, c.co2) + range("ceCo2s", 0, 15, 1, c.co2Step), `${c.co2} $/t + ${c.co2Step} $/t/yr`) : "") +
        (c.policy === "cap" ? field("Emissions cut by the final year", range("ceCap", 0, 100, 5, c.capPct), `${c.capPct} % below today`) : "") +
        field("Renewable energy target (final year)", range("ceRE", 0, 100, 5, c.reTarget), c.reTarget ? `${c.reTarget} %` : "none") +
        field("Planning reserve margin", range("cePrm", 0, 40, 1, c.prm), `${c.prm} %`) +
        field("Retire coal units in", `<select id="ceRet" style="width:100%">${[["never", "Never"], ["2030", "2030"], ["2035", "2035"], ["2040", "2040"]].map(([v, t]) => opt(v, t, v === c.retire)).join("")}</select>`) +
        field("Gas price", range("ceGas", 0.5, 2.5, 0.05, c.gasMult), `${(100 * c.gasMult).toFixed(0)} % of today`) +
        field("Discount rate (WACC)", range("ceWacc", 2, 12, 0.5, c.wacc), `${c.wacc.toFixed(1)} %`) +
        check("ceLearn", c.learn, "Cost learning (solar −2 %/yr, wind −1 %/yr, batteries −3.5 %/yr)") +
        `<div class="lbl" style="margin:8px 0 4px">Candidate technologies · capex $/kW · max GW</div><div class="fleet">${trows}</div>` +
        `<p class="hint">LP over representative days with perfect foresight inside each investment year (rolling, myopic between years). Existing plant stays unless retired. Builds carry forward.</p>`;
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSel(el, "ceLoc", v => { c.loc = v; rerun(); });
      bindSeg(el, "ceYears", v => { c.years = v; rerun(); });
      bindRange(el, "ceGrow", v => { c.growth = v; rerun(); }, v => `${v.toFixed(1)} %/yr`);
      bindSeg(el, "ceDays", v => { c.days = +v; rerun(); });
      bindSeg(el, "cePol", v => { c.policy = v; ctx.refreshSettings(); rerun(); });
      bindRange(el, "ceCo2", v => { c.co2 = v; rerun(); }, v => `${v} $/t + ${c.co2Step} $/t/yr`);
      bindRange(el, "ceCo2s", v => { c.co2Step = v; rerun(); }, v => `${c.co2} $/t + ${v} $/t/yr`);
      bindRange(el, "ceCap", v => { c.capPct = v; rerun(); }, v => `${v} % below today`);
      bindRange(el, "ceRE", v => { c.reTarget = v; rerun(); }, v => v ? `${v} %` : "none");
      bindRange(el, "cePrm", v => { c.prm = v; rerun(); }, v => `${v} %`);
      bindSel(el, "ceRet", v => { c.retire = v; rerun(); });
      bindRange(el, "ceGas", v => { c.gasMult = v; rerun(); }, v => `${(100 * v).toFixed(0)} % of today`);
      bindRange(el, "ceWacc", v => { c.wacc = v; rerun(); }, v => `${v.toFixed(1)} %`);
      bindCheck(el, "ceLearn", v => { c.learn = v; rerun(); });
      el.querySelectorAll("[data-te]").forEach(x => x.onchange = () => { c.techs[x.dataset.te][0] = x.checked ? 1 : 0; rerun(); });
      el.querySelectorAll("[data-tc]").forEach(x => x.onchange = () => { c.techs[x.dataset.tc][1] = Math.max(0, +x.value); rerun(); });
      el.querySelectorAll("[data-tm]").forEach(x => x.onchange = () => { c.techs[x.dataset.tm][2] = Math.max(0, +x.value); rerun(); });
    },
    run: ctx => {
      const c = ctx.cfg, net = ctx.net;
      const bad = noPlan(net); if (bad) return errStudy(bad);
      const sys0 = P.fleet(net), prof = P.annualProfiles({ loc: c.loc, seed: c.seed });
      const years = c.years.split(",").map(Number), Y0 = 2026;
      const rd = P.repDays(prof, c.days, c.seed);
      const learnRate = { solar: 0.02, wind: 0.01, bess: 0.035 };
      // baseline emissions with today's fleet (chronological run)
      const base = P.summarise(sys0, P.simulateYear(sys0, prof, { sc: { gasMult: c.gasMult } }));
      const sys = JSON.parse(JSON.stringify({ units: sys0.units, solar: sys0.solar, wind: sys0.wind, bess: sys0.bess, peak: sys0.peak, loadShare: sys0.loadShare }));
      sys.units.forEach((u, i) => u.F = sys0.units[i].F); sys.net = sys0.net;
      const cum = {}; P.TECHS.forEach(t => cum[t.id] = 0);
      const stages = [];
      const firstShare = base.reShare;
      const newBus = (() => { let b = net.buses[0].id, m = -1; net.buses.forEach(x => { if (x.Pd > m) { m = x.Pd; b = x.id; } }); return b; })();
      let ok = true, err = "";
      for (let s = 0; s < years.length; s++) {
        const y = years[s], dy = y - Y0;
        const techs = P.TECHS.map(t => {
          const v = c.techs[t.id] || [1, t.capex, t.maxGW];
          return Object.assign({}, t, { enabled: !!v[0], capex: v[1], maxGW: v[2], capexMult: c.learn && learnRate[t.id] ? Math.pow(1 - learnRate[t.id], dy) : 1 });
        });
        const retired = sys.units.map(u => u.fuel === "coal" && c.retire !== "never" && y >= +c.retire);
        const sc = { gasMult: c.gasMult, co2: c.policy === "price" ? c.co2 + c.co2Step * Math.max(0, y - years[0]) : 0 };
        const frac = years.length > 1 ? (y - years[0]) / (years[years.length - 1] - years[0]) : 1;
        const st = {
          techs, retired, peak: sys.peak * Math.pow(1 + c.growth / 100, dy), wacc: c.wacc / 100, voll: c.voll, sc, prevBuild: cum,
          reTarget: c.reTarget > 0 ? Math.max(0, firstShare + (c.reTarget / 100 - firstShare) * frac) : 0,
          co2Cap: c.policy === "cap" ? base.co2 * (1 - c.capPct / 100 * (years.length > 1 ? frac : 1)) : null,
          prm: c.prm / 100
        };
        const r = P.expansionStage(sys, prof, rd, st);
        if (!r.ok) { ok = false; err = `The ${y} plan is infeasible (${r.status}). Relax the emissions cap, renewable target or build limits.`; break; }
        // commit the builds into the system for the next stage
        Object.entries(r.build).forEach(([id, mw]) => {
          if (mw < 0.5) return;
          cum[id] = (cum[id] || 0) + mw;
          const t = techs.find(x => x.id === id);
          if (id === "solar") sys.solar.push({ name: `Solar ${y}`, bus: newBus, cap: mw, newBuild: y });
          else if (id === "wind") sys.wind.push({ name: `Wind ${y}`, bus: newBus, cap: mw, newBuild: y });
          else if (id === "bess") sys.bess.push({ name: `Battery ${y}`, bus: newBus, cap: mw, energy: mw * t.hours, eta: t.eta, newBuild: y });
          else {
            const F = P.FUELS[t.fuel];
            const fp = t.kind === "thermal" ? P.fuelPrice(t.fuel, sys, {}) : 0;
            sys.units.push({ k: -1, name: `${t.name} ${y}`, bus: newBus, fuel: t.fuel, F, Pmax: mw, Pmin: t.fuel === "geo" ? 0.7 * mw : t.fuel === "ccgt" ? 0.35 * mw : 0, HR: t.HR || 0, fp, vom: t.vom, baseCost: t.vom,
              efMWh: t.kind === "thermal" ? t.HR * F.ef : (t.efMWh || 0), startCost: t.fuel === "ccgt" ? 40 * mw : t.fuel === "ocgt" ? 10 * mw : 0, minUp: F.minUp, FOR: F.FOR, MTTR: F.MTTR, maint: F.maint, credit: t.credit, ramp: mw, newBuild: y });
          }
        });
        const capMix = {};
        sys.units.forEach((u, i) => { if (retired[i] && u.fuel === "coal" && !u.newBuild) return; if (!isFinite(u.Pmax)) return; const k = u.newBuild ? "new_" + u.fuel : u.fuel; capMix[k] = (capMix[k] || 0) + u.Pmax; });
        capMix.solar = sys.solar.reduce((a, x) => a + x.cap, 0); capMix.wind = sys.wind.reduce((a, x) => a + x.cap, 0); capMix.bess = sys.bess.reduce((a, x) => a + x.cap, 0);
        stages.push({ year: y, r, sc, st, capMix, retiredMW: sys.units.reduce((a, u, i) => a + (retired[i] ? u.Pmax : 0), 0) });
        // permanently remove retired units for later stages
        for (let i = sys.units.length - 1; i >= 0; i--) if (retired[i]) sys.units.splice(i, 1);
      }
      if (!ok) return errStudy(err);
      // chronological (8760 h) check of the final-year plan with unit commitment
      const last = stages[stages.length - 1];
      const chk = P.simulateYear(sys, prof, { peak: last.st.peak, sc: last.sc });
      const chkS = P.summarise(sys, chk);
      // discounted system cost: each stage's annual cost holds until the next stage
      let npv = 0;
      stages.forEach((s, i) => {
        const y1 = s.year, y2 = i + 1 < stages.length ? stages[i + 1].year : s.year + 5;
        const ann = s.r.capCost + s.r.opex * 365 / s.r.weights.reduce((a, b) => a + b, 0);
        for (let y = y1; y < y2; y++) npv += ann / Math.pow(1 + c.wacc / 100, y - Y0);
      });
      return { stages, base, chk, chkS, sys, rd, npv, years, cum, prof };
    },
    kpis: (ctx, R) => {
      if (R.error) return errKpi(R);
      const L = R.stages[R.stages.length - 1], F = R.stages[0];
      const built = Object.values(R.cum).reduce((a, b) => a + b, 0);
      const scale = 365 / L.r.weights.reduce((a, b) => a + b, 0);
      const co2L = L.r.co2 * scale / 1e6, co2B = R.base.co2 / 1e6;
      return [
        ["New capacity", f1(built / 1e3), `GW by ${L.year}`],
        ["System cost (NPV)", f1(R.npv / 1e9), `G$ · ${R.years[0]}–${L.year + 4}`],
        ["Emissions " + L.year, f2(co2L), `Mt · ${co2B > 0 ? (100 * (co2L / co2B - 1)).toFixed(0) : "–"} % vs today`, [co2L < co2B * 0.6 ? "good" : co2L < co2B ? "warning" : "serious", co2L < co2B ? "Falling" : "Rising"]],
        ["Renewable share", (100 * L.r.reShare).toFixed(0), `% in ${L.year} · today ${(100 * R.base.reShare).toFixed(0)} %`],
        ["Avg price " + L.year, f1(R.chkS.loadWeighted), "$/MWh (8760 h check)"],
        ["Unserved " + L.year, f0(R.chkS.shed), "MWh (8760 h check)", R.chkS.shed > 0.5 ? ["critical", "Plan short of capacity"] : ["good", "Adequate"]]
      ];
    },
    tabs: (ctx, R) => {
      if (R.error) return errTabs(R);
      const yrs = R.stages.map(s => String(s.year));
      const techIds = P.TECHS.map(t => t.id);
      const buildSeries = techIds.filter(id => R.stages.some(s => (s.r.build[id] || 0) > 0.5)).map(id => ({ name: P.TECHS.find(t => t.id === id).name, color: COL[id === "ccgt" || id === "ocgt" || id === "geo" ? "new_" + id : id], y: R.stages.map(s => (s.r.build[id] || 0)) }));
      const capKeys = FUEL_ORDER.filter(k => R.stages.some(s => (s.capMix[k] || 0) > 0.5));
      const capSeries = capKeys.map(k => ({ name: NAME(k), color: COL[k], y: R.stages.map(s => (s.capMix[k] || 0) / 1e3) }));
      const scale = s => 365 / s.r.weights.reduce((a, b) => a + b, 0);
      const eKeys = FUEL_ORDER.filter(k => R.stages.some(s => (s.r.Efuel[k] || 0) > 1));
      const eSeries = eKeys.map(k => ({ name: NAME(k), color: COL[k], y: R.stages.map(s => (s.r.Efuel[k] || 0) * scale(s) / 1e6) }));
      const L = R.stages[R.stages.length - 1];
      const hours = L.r.hourly, T = L.r.T;
      const stackKeys = FUEL_ORDER.filter(k => hours.stack[k] && hours.stack[k].some(v => Math.abs(v) > 0.5));
      const cats = Array.from({ length: T }, (_, i) => `D${Math.floor(i / 24) + 1} ${String(i % 24).padStart(2, "0")}`);
      const lcoeRows = P.TECHS.map(t => {
        const v = ctx.cfg.techs[t.id] || [1, t.capex, t.maxGW];
        const ann = P.crf(ctx.cfg.wacc / 100, t.life) * v[1] + t.fom;
        let cf = t.kind === "solar" ? P.mean(R.prof.sol) : t.kind === "wind" ? P.mean(R.prof.wnd) : t.kind === "firm" ? t.cf : t.id === "ccgt" ? 0.6 : t.id === "ocgt" ? 0.1 : 0.15;
        const fuel = t.kind === "thermal" ? t.HR * P.fuelPrice(t.fuel, R.sys, { gasMult: ctx.cfg.gasMult }) : 0;
        const lcoe = t.kind === "bess" ? null : ann * 1000 / (8760 * cf) + fuel + t.vom;
        return `<tr><td>${t.name}</td><td>${f0(v[1])}</td><td>${t.life}</td><td>${f1(ann)}</td><td>${(100 * cf).toFixed(0)} %</td><td>${lcoe != null ? f1(lcoe) : "storage"}</td><td>${f1(t.credit * 100)} %</td><td>${f0(R.cum[t.id] || 0)}</td></tr>`;
      }).join("");
      const stRows = R.stages.map(s => `<tr><td>${s.year}</td>${techIds.map(id => `<td>${f0(s.r.build[id] || 0)}</td>`).join("")}<td>${f0(s.retiredMW)}</td><td>${f1(s.r.capCost / 1e6)}</td><td>${f1(s.r.opex * scale(s) / 1e6)}</td><td>${f2(s.r.co2 * scale(s) / 1e6)}</td><td>${(100 * s.r.reShare).toFixed(0)} %</td><td>${f1(s.r.prices.capacity)}</td><td>${f1(s.r.prices.co2 || s.sc.co2)}</td><td>${s.r.lp.rows}×${s.r.lp.vars} · ${s.r.lp.iters} it · ${f0(s.r.lp.ms)} ms</td></tr>`).join("");
      const pdc = Array.from(R.chk.price).sort((a, b) => b - a), xs = pdc.map((_, i) => 100 * i / pdc.length);
      const months = R.chkS.months;
      const mKeys = FUEL_ORDER.filter(k => months.some(m => (m[k] || 0) > 1));
      return [
        { id: "build", name: "Build plan", caption: "New capacity chosen by the LP in each investment year (MW). The optimiser trades annualised capital cost against fuel, carbon and unserved-energy cost on representative days.", charts: [{ type: "bar", stacked: true, title: "New capacity by investment year", xLabel: "Year", yLabel: "MW", categories: yrs, series: buildSeries.length ? buildSeries : [{ name: "None", y: yrs.map(() => 0) }], tipFormat: f0, tipUnit: "MW" }] },
        { id: "mix", name: "Capacity mix", caption: "Installed capacity after each year's builds and retirements.", charts: [{ type: "bar", stacked: true, title: "Installed capacity", xLabel: "Year", yLabel: "GW", categories: yrs, series: capSeries, tipFormat: f2, tipUnit: "GW" }] },
        { id: "energy", name: "Energy mix", caption: "Annual energy by source, scaled from the representative days by their weights.", charts: [{ type: "bar", stacked: true, title: "Annual generation", xLabel: "Year", yLabel: "TWh", categories: yrs, series: eSeries, tipFormat: f2, tipUnit: "TWh" }] },
        { id: "cost", name: "Cost & emissions", caption: "Annualised capital cost of new build and operating cost (fuel, carbon, start-up proxy) per year; emissions with the cap path if one applies.", charts: [
          { type: "bar", stacked: true, title: "Annual system cost", xLabel: "Year", yLabel: "M$/yr", categories: yrs, series: [{ name: "Capital (annualised)", y: R.stages.map(s => s.r.capCost / 1e6), slot: 0 }, { name: "Operating", y: R.stages.map(s => s.r.opex * scale(s) / 1e6), slot: 1 }], tipFormat: f1 },
          { type: "line", title: "CO₂ emissions", xLabel: "Year", yLabel: "Mt/yr", series: [{ name: "Plan", x: R.stages.map(s => s.year), y: R.stages.map(s => s.r.co2 * scale(s) / 1e6), slot: 2, marker: true }].concat(ctx.cfg.policy === "cap" ? [{ name: "Cap", x: R.stages.map(s => s.year), y: R.stages.map(s => s.st.co2Cap * scale(s) / 1e6), dash: [4, 3], slot: 7 }] : []), hlines: [{ y: R.base.co2 / 1e6, label: "today" }], tipFormat: f2 }] },
        { id: "days", name: `Dispatch ${L.year}`, caption: `Hourly dispatch on the ${R.rd.days.length} representative days of ${L.year} (weights ${R.rd.weights.join(", ")} days). Battery charging shows below zero.`, charts: [
          { type: "bar", stacked: true, title: `Representative-day dispatch — ${L.year}`, xLabel: "Representative day and hour", yLabel: "MW", categories: cats, series: stackKeys.map(k => ({ name: NAME(k), color: COL[k], y: hours.stack[k] })), tipFormat: f0, tipUnit: "MW" },
          { type: "line", title: "Shadow price of energy (balance dual)", xLabel: "Hour of representative days", yLabel: "$/MWh", series: [{ name: "Price", x: hours.price.map((_, i) => i), y: hours.price, step: true, slot: 1 }], tipFormat: f1 }] },
        { id: "check", name: "8760 h check", caption: `Chronological year ${L.year} with unit commitment, minimum up times and battery arbitrage, run on the final plan: the short-term check that PLEXOS-style LT plans are followed by.`, charts: [
          { type: "line", title: "Price duration curve", xLabel: "% of hours", yLabel: "$/MWh", series: [{ name: "Price", x: xs, y: pdc.map(v => Math.min(v, 500)), slot: 1 }], yMin: 0, tipFormat: f1 },
          { type: "bar", stacked: true, title: "Monthly generation", xLabel: "Month", yLabel: "GWh", categories: P.MONTHS, series: mKeys.map(k => ({ name: NAME(k), color: COL[k], y: months.map(m => (m[k] || 0) / 1e3) })), tipFormat: f0, tipUnit: "GWh" }] },
        { id: "tbl", name: "Tables", html: table("Investment plan by year (MW) · annual cost (M$) · emissions (Mt) · shadow prices", "plan", ["Year"].concat(P.TECHS.map(t => t.name)).concat(["Retired", "Capex", "Opex", "CO₂", "RE", "Cap. price $/kW-yr", "CO₂ $/t", "LP"]), stRows) + table("Technology economics (indicative 2026 $)", "lcoe", ["Technology", "Capex $/kW", "Life", "Annualised $/kW-yr", "CF", "LCOE $/MWh", "Capacity credit", "Built MW"], lcoeRows),
          csv: [["plan", () => csv(["year"].concat(P.TECHS.map(t => t.id + "_MW")).concat(["retired_MW", "capex_Mdollar", "opex_Mdollar", "co2_Mt", "re_share"]), R.stages.map(s => [s.year].concat(P.TECHS.map(t => s.r.build[t.id] || 0)).concat([s.retiredMW, s.r.capCost / 1e6, s.r.opex * scale(s) / 1e6, s.r.co2 * scale(s) / 1e6, s.r.reShare])))],
            ["lcoe", () => csv(["tech", "capex", "life"], P.TECHS.map(t => [t.id, (ctx.cfg.techs[t.id] || [])[1], t.life]))]] }
      ];
    },
    explain: (ctx, R) => {
      if (R.error) return errExplain(R);
      const L = R.stages[R.stages.length - 1];
      const LBL = { solar: "solar PV", wind: "onshore wind", bess: "4-hour batteries", ccgt: "gas CCGT", ocgt: "gas peakers (OCGT)", geo: "geothermal" };
      const top = Object.entries(R.cum).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${f0(v)} MW of ${LBL[k] || k}`);
      return {
        what: `<p>Over ${R.years[0]}–${L.year} the least-cost plan builds ${top.length ? top.join(", ") : "nothing new"}. Demand grows ${ctx.cfg.growth.toFixed(1)} %/yr, so the ${L.year} peak is ${f0(L.st.peak)} MW. The renewable share moves from ${(100 * R.base.reShare).toFixed(0)} % today to ${(100 * L.r.reShare).toFixed(0)} %.</p><p>The chronological 8760-hour check of the ${L.year} system shows ${R.chkS.shed > 0.5 ? `<b>${f0(R.chkS.shed)} MWh unserved</b>: representative days miss some tight hours, so raise the reserve margin or the number of days` : "no unserved energy"}, with an average price of ${f1(R.chkS.loadWeighted)} $/MWh.</p>`,
        concept: "<p>Capacity expansion minimises <b>annualised investment + operating cost</b> subject to the energy balance in every hour, unit limits, storage state of charge, a planning reserve margin and policy constraints (carbon price or cap, renewable target). The duals price each constraint: the balance gives the hourly energy price, the reserve margin a capacity price, the cap a carbon shadow price. Representative days (k-means on load, solar and wind, plus the peak day) keep the LP small; a full chronological run then checks the plan, as LT and ST phases do in PLEXOS.</p>",
        tries: [
          ["Retire coal by 2035", t => { ctx.cfg.retire = "2035"; t.refreshSettings(); t.rerun(); }],
          ["Cap emissions 80 % below today", t => { ctx.cfg.policy = "cap"; ctx.cfg.capPct = 80; t.refreshSettings(); t.rerun(); }],
          ["Double the gas price", t => { ctx.cfg.gasMult = 2; t.refreshSettings(); t.rerun(); }]
        ]
      };
    }
  };

  /* ================================================================
   * 2. Annual production cost (8760 h chronological)
   * ================================================================ */
  const prodcost = {
    id: "prodcost", title: "Annual production cost · 8760 h chronological", heavy: true,
    defaults: { loc: "akl", seed: 1, loadMult: 100, solarMult: 100, windMult: 100, co2: 0, gasMult: 1, coalMult: 1, outages: true, uc: true, reserve: 8, hydroCF: 50, week: 27, screen: true },
    settings: ctx => {
      const c = ctx.cfg;
      return field("Weather & load location", locSel("pcLoc", c.loc)) +
        field("Weather year (seed)", `<input type="number" id="pcSeed" min="1" step="1" value="${c.seed}" style="width:80px">`) +
        field("Peak demand", range("pcLoad", 60, 140, 5, c.loadMult), `${c.loadMult} % of case load`) +
        field("Solar fleet", range("pcSol", 0, 400, 10, c.solarMult), `${c.solarMult} %`) +
        field("Wind fleet", range("pcWnd", 0, 400, 10, c.windMult), `${c.windMult} %`) +
        field("Carbon price", range("pcCo2", 0, 250, 5, c.co2), `${c.co2} $/t`) +
        field("Gas price", range("pcGas", 0.3, 3, 0.05, c.gasMult), `${(100 * c.gasMult).toFixed(0)} %`) +
        field("Coal price", range("pcCoal", 0.3, 3, 0.05, c.coalMult), `${(100 * c.coalMult).toFixed(0)} %`) +
        field("Hydro inflows (average capacity factor)", range("pcHyd", 20, 80, 1, c.hydroCF), `${c.hydroCF} %`) +
        field("Spinning reserve", range("pcRes", 0, 20, 1, c.reserve), `${c.reserve} %`) +
        check("pcOut", c.outages, "Random forced outages (two-state Markov, one sampled year)") +
        check("pcUC", c.uc, "Unit commitment (priority list, minimum up/down, start costs)") +
        check("pcScr", c.screen, "Screen line flows hourly (DC PTDF)") +
        field("Week shown in the dispatch tab", range("pcWeek", 1, 52, 1, c.week), `week ${c.week}`);
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSel(el, "pcLoc", v => { c.loc = v; rerun(); });
      const sd = el.querySelector("#pcSeed"); sd && (sd.onchange = () => { c.seed = Math.max(1, Math.round(+sd.value)); rerun(); });
      bindRange(el, "pcLoad", v => { c.loadMult = v; rerun(); }, v => `${v} % of case load`);
      bindRange(el, "pcSol", v => { c.solarMult = v; rerun(); }, v => `${v} %`);
      bindRange(el, "pcWnd", v => { c.windMult = v; rerun(); }, v => `${v} %`);
      bindRange(el, "pcCo2", v => { c.co2 = v; rerun(); }, v => `${v} $/t`);
      bindRange(el, "pcGas", v => { c.gasMult = v; rerun(); }, v => `${(100 * v).toFixed(0)} %`);
      bindRange(el, "pcCoal", v => { c.coalMult = v; rerun(); }, v => `${(100 * v).toFixed(0)} %`);
      bindRange(el, "pcHyd", v => { c.hydroCF = v; rerun(); }, v => `${v} %`);
      bindRange(el, "pcRes", v => { c.reserve = v; rerun(); }, v => `${v} %`);
      bindCheck(el, "pcOut", v => { c.outages = v; rerun(); });
      bindCheck(el, "pcUC", v => { c.uc = v; rerun(); });
      bindCheck(el, "pcScr", v => { c.screen = v; rerun(); });
      bindRange(el, "pcWeek", v => { c.week = v; ctx.rerenderTabs(); }, v => `week ${v}`, 60);
    },
    run: ctx => {
      const c = ctx.cfg, bad = noPlan(ctx.net); if (bad) return errStudy(bad);
      const sys = P.fleet(ctx.net), prof = P.annualProfiles({ loc: c.loc, seed: c.seed });
      const sc = { co2: c.co2, gasMult: c.gasMult, coalMult: c.coalMult };
      const avail = c.outages ? P.sampleAvail(sys.units, P.rng(c.seed * 17 + 3)) : null;
      const o = { peak: sys.peak * c.loadMult / 100, solarMult: c.solarMult / 100, windMult: c.windMult / 100, sc, avail, uc: c.uc, reserve: c.reserve / 100, hydroCF: c.hydroCF / 100 };
      const out = P.simulateYear(sys, prof, o);
      const S = P.summarise(sys, out);
      const scr = c.screen ? P.screenLines(sys, out) : null;
      // carbon price sweep (abatement curve)
      const sweep = [0, 25, 50, 75, 100, 150, 200].map(p => { const r = P.summarise(sys, P.simulateYear(sys, prof, Object.assign({}, o, { sc: Object.assign({}, sc, { co2: p }) }))); return { p, co2: r.co2, cost: r.cost, price: r.loadWeighted, re: r.reShare }; });
      return { sys, prof, out, S, scr, sweep };
    },
    kpis: (ctx, R) => {
      if (R.error) return errKpi(R);
      const S = R.S, cu = S.curt / Math.max(1, S.Es + S.Ew + S.curt);
      const ovl = R.scr ? Array.from(R.scr.over).filter(v => v > 0).length : 0;
      return [
        ["Production cost", f0(S.cost / 1e6), "M$/yr"],
        ["Avg price", f1(S.loadWeighted), `$/MWh load-weighted · ${f1(P.quantile(R.out.price, 0.05))}–${f1(P.quantile(R.out.price, 0.95))} (P5–P95)`],
        ["CO₂", f2(S.co2 / 1e6), `Mt · ${f0(1000 * S.intensity)} g/kWh`],
        ["Renewable share", (100 * S.reShare).toFixed(0), `% · curtailed ${(100 * cu).toFixed(1)} %`],
        ["Unserved energy", f0(S.shed), "MWh", S.shed > 0.5 ? ["critical", `${Array.from(R.out.shed).filter(v => v > 0).length} h with shedding`] : ["good", "None"]],
        ["Line limits", R.scr ? ovl : "–", R.scr ? `lines overloaded at least 1 h` : "screening off / not available", R.scr ? (ovl ? ["warning", "Congestion: see Transmission"] : ["good", "No overloads"]) : null]
      ];
    },
    tabs: (ctx, R) => {
      if (R.error) return errTabs(R);
      const { out, S, sys } = R;
      const w = Math.min(51, Math.max(0, ctx.cfg.week - 1)), t0 = w * 168, t1 = t0 + 168;
      const cats = Array.from({ length: 168 }, (_, i) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][((Math.floor((t0 + i) / 24)) + 3) % 7] + " " + String(i % 24).padStart(2, "0"));
      const fuels = FUEL_ORDER.filter(k => sys.units.some(u => u.fuel === k));
      const series = fuels.map(k => ({ name: NAME(k), color: COL[k], y: Array.from({ length: 168 }, (_, i) => sys.units.reduce((a, u, j) => a + (u.fuel === k ? out.P[j][t0 + i] : 0), 0)) }))
        .concat([{ name: "Wind", color: COL.wind, y: Array.from(out.wind.slice(t0, t1)) }, { name: "Solar", color: COL.solar, y: Array.from(out.solar.slice(t0, t1)) }])
        .concat(sys.bess.length ? [{ name: "Battery", color: COL.bess, y: Array.from(out.bess.slice(t0, t1)) }] : [])
        .concat(S.shed > 0 ? [{ name: "Unserved", color: COL.shed, y: Array.from(out.shed.slice(t0, t1)) }] : [])
        .filter(s => s.y.some(v => Math.abs(v) > 0.01));
      const pdc = Array.from(out.price).sort((a, b) => b - a), xs = pdc.map((_, i) => 100 * i / pdc.length);
      const nl = Array.from(out.load, (v, t) => v - out.solar[t] - out.wind[t]).sort((a, b) => b - a);
      const mKeys = FUEL_ORDER.filter(k => S.months.some(m => (m[k] || 0) > 1));
      const per = S.per.slice().sort((a, b) => b.E - a.E);
      const prow = per.map(p => `<tr><td>${p.name}</td><td>${NAME(p.fuel)}</td><td>${isFinite(p.cap) ? f0(p.cap) : "∞"}</td><td>${f0(p.E / 1e3)}</td><td>${(100 * p.cf).toFixed(0)}</td><td>${p.starts}</td><td>${f1(p.srmc)}</td><td>${f1(p.capture)}</td><td>${f1(p.rev / 1e6)}</td><td>${f1(p.margin / 1e6)}</td><td>${f2(p.co2 / 1e6)}</td></tr>`).join("") +
        `<tr><td>Solar fleet</td><td>Solar</td><td>${f0(sys.solar.reduce((a, s) => a + s.cap, 0) * ctx.cfg.solarMult / 100)}</td><td>${f0(S.Es / 1e3)}</td><td>–</td><td>–</td><td>0</td><td>${f1(S.Es > 0 ? S.revS / S.Es : 0)}</td><td>${f1(S.revS / 1e6)}</td><td>${f1(S.revS / 1e6)}</td><td>0</td></tr>` +
        `<tr><td>Wind fleet</td><td>Wind</td><td>${f0(sys.wind.reduce((a, s) => a + s.cap, 0) * ctx.cfg.windMult / 100)}</td><td>${f0(S.Ew / 1e3)}</td><td>–</td><td>–</td><td>0</td><td>${f1(S.Ew > 0 ? S.revW / S.Ew : 0)}</td><td>${f1(S.revW / 1e6)}</td><td>${f1(S.revW / 1e6)}</td><td>0</td></tr>` +
        (sys.bess.length ? `<tr><td>Battery fleet</td><td>Battery</td><td>${f0(sys.bess.reduce((a, b) => a + b.cap, 0))}</td><td>${f0(S.bessE / 1e3)}</td><td>–</td><td>–</td><td>–</td><td>–</td><td>${f1(S.bessRev / 1e6)}</td><td>${f1(S.bessRev / 1e6)}</td><td>0</td></tr>` : "");
      const tabs = [
        { id: "wk", name: "Dispatch week", caption: `Hourly dispatch in week ${ctx.cfg.week} (move the slider in the settings). Unit commitment by priority list with minimum up times; hydro follows net load within its daily water budget; batteries arbitrage the price.`, charts: [
          { type: "bar", stacked: true, title: `Generation — week ${ctx.cfg.week}`, xLabel: "Hour", yLabel: "MW", categories: cats, series, tipFormat: f0, tipUnit: "MW" },
          { type: "line", title: "System marginal price", xLabel: "Hour of week", yLabel: "$/MWh", series: [{ name: "Price", x: Array.from({ length: 168 }, (_, i) => i), y: Array.from(out.price.slice(t0, t1), v => Math.min(v, 1000)), step: true, slot: 1 }], yMin: 0, tipFormat: f1 }] },
        { id: "mo", name: "Monthly mix", caption: "Energy by source and month, with the monthly average price.", charts: [
          { type: "bar", stacked: true, title: "Monthly generation", xLabel: "Month", yLabel: "GWh", categories: P.MONTHS, series: mKeys.map(k => ({ name: NAME(k), color: COL[k], y: S.months.map(m => (m[k] || 0) / 1e3) })), tipFormat: f0, tipUnit: "GWh" },
          { type: "bar", title: "Average price", xLabel: "Month", yLabel: "$/MWh", categories: P.MONTHS, series: [{ name: "Price", y: S.months.map(m => m._n ? m._p / m._n : 0) }], tipFormat: f1 }] },
        { id: "dur", name: "Duration curves", caption: "Price and net-load (load minus wind and solar) duration curves over the 8760 hours.", charts: [
          { type: "line", title: "Price duration", xLabel: "% of hours", yLabel: "$/MWh", series: [{ name: "Price", x: xs, y: pdc.map(v => Math.min(v, 500)), slot: 1 }], yMin: 0, tipFormat: f1 },
          { type: "line", title: "Load and net-load duration", xLabel: "% of hours", yLabel: "MW", series: [{ name: "Load", x: xs, y: Array.from(out.load).sort((a, b) => b - a), slot: 0 }, { name: "Net load", x: xs, y: nl, slot: 2 }], tipFormat: f0 }] },
        { id: "gen", name: "Generators", html: table("Annual results by unit · energy GWh · CF % · SRMC and capture price $/MWh · revenue and margin M$ · CO₂ Mt", "units", ["Unit", "Type", "MW", "GWh", "CF %", "Starts", "SRMC", "Capture", "Revenue", "Margin", "CO₂"], prow),
          csv: [["units", () => csv(["unit", "fuel", "MW", "GWh", "cf", "starts", "srmc", "capture_price", "revenue", "margin", "co2_t"], per.map(p => [p.name, p.fuel, p.cap, p.E / 1e3, p.cf, p.starts, p.srmc, p.capture, p.rev, p.margin, p.co2]))],
            ["hourly", () => csv(["hour", "load", "price", "solar", "wind", "bess", "shed", "curtail"].concat(sys.units.map(u => u.name.replace(/[\s,]/g, "_"))), Array.from({ length: out.T }, (_, t) => [t, out.load[t], out.price[t], out.solar[t], out.wind[t], out.bess[t], out.shed[t], out.curt[t]].concat(sys.units.map((u, i) => out.P[i][t]))))]] },
        { id: "co2", name: "Carbon price", caption: "The same year re-run at carbon prices from 0 to 200 $/t: emissions fall as gas displaces coal and renewables are curtailed less; the cost rises by the carbon paid. The slope is the abatement achieved per $/t.", charts: [
          { type: "line", title: "Emissions vs carbon price", xLabel: "$/t CO₂", yLabel: "Mt/yr", series: [{ name: "CO₂", x: R.sweep.map(s => s.p), y: R.sweep.map(s => s.co2 / 1e6), slot: 2, marker: true }], vlines: [{ x: ctx.cfg.co2, label: "current" }], tipFormat: f2 },
          { type: "line", title: "Average price vs carbon price", xLabel: "$/t CO₂", yLabel: "$/MWh", series: [{ name: "Load-weighted price", x: R.sweep.map(s => s.p), y: R.sweep.map(s => s.price), slot: 1, marker: true }], tipFormat: f1 }] }
      ];
      if (R.scr) {
        const net = ctx.net, scr = R.scr;
        const ord = scr.lines.map((k, l) => l).sort((a, b) => scr.maxL[b] - scr.maxL[a]);
        const top = ord.slice(0, Math.min(14, ord.length));
        tabs.push({ id: "tx", name: "Transmission", caption: `DC power flow (PTDF) of every hourly dispatch: hours each branch would exceed its rating${scr.derived ? " (branches without published ratings use 135 % of the base-case flow)" : ""}. A production-cost model with these limits enforced would redispatch around them and split nodal prices.`, charts: [
          { type: "bar", title: "Maximum loading over the year", xLabel: "Branch", yLabel: "% of rating", categories: top.map(l => `${net.branches[scr.lines[l]].f}–${net.branches[scr.lines[l]].t}`), series: [{ name: "Max loading", y: top.map(l => 100 * scr.maxL[l]) }], barColors: v => v > 100 ? "#d03b3b" : v > 90 ? "#ec835a" : v > 70 ? "#fab219" : "#0ca30c", tipFormat: f0, tipUnit: "%" },
          { type: "bar", title: "Hours over the rating", xLabel: "Branch", yLabel: "h/yr", categories: top.map(l => `${net.branches[scr.lines[l]].f}–${net.branches[scr.lines[l]].t}`), series: [{ name: "Hours", y: top.map(l => scr.over[l]) }], tipFormat: f0, tipUnit: "h" }] });
      }
      if (sys.bess.length) tabs.push({ id: "st", name: "Storage", caption: `Battery net output and state of charge in week ${ctx.cfg.week}. The fleet earns ${f1(S.bessRev / 1e6)} M$/yr of arbitrage.`, charts: [
        { type: "line", title: "Battery state of charge", xLabel: "Hour of week", yLabel: "MWh", series: [{ name: "SoC", x: Array.from({ length: 168 }, (_, i) => i), y: Array.from(out.soc.slice(t0, t1)), slot: 4 }], yMin: 0, tipFormat: f0 },
        { type: "line", title: "Battery output (+ discharge)", xLabel: "Hour of week", yLabel: "MW", series: [{ name: "Net output", x: Array.from({ length: 168 }, (_, i) => i), y: Array.from(out.bess.slice(t0, t1)), step: true, slot: 4 }], tipFormat: f0 }] });
      return tabs;
    },
    view: (ctx, R) => {
      const v = ctx.sld.pfView(ctx.pf);
      if (!R || R.error || !R.scr) return v;
      const mx = new Map(R.scr.lines.map((k, l) => [k, R.scr.maxL[l]]));
      v.branches.forEach((b, k) => {
        if (!mx.has(k)) return;
        const L = mx.get(k);
        b.stroke = L > 1 ? "#d03b3b" : L > 0.9 ? "#ec835a" : L > 0.7 ? "#fab219" : "#0ca30c";
        b.cls = L > 1 ? "critical" : L > 0.9 ? "serious" : L > 0.7 ? "warning" : "good";
        b.flab = `max ${(100 * L).toFixed(0)} %`;
      });
      return v;
    },
    explain: (ctx, R) => {
      if (R.error) return errExplain(R);
      const S = R.S, top = S.per.slice().sort((a, b) => b.E - a.E)[0];
      const sw = R.sweep, ab = sw[sw.length - 1].co2 < sw[0].co2 ? (sw[0].co2 - sw[sw.length - 1].co2) / sw[0].co2 : 0;
      return {
        what: `<p>Serving ${f0(S.load / 1e3)} GWh over the year costs <b>${f0(S.cost / 1e6)} M$</b>. ${top ? `${top.name} (${NAME(top.fuel).toLowerCase()}) runs most, at ${(100 * top.cf).toFixed(0)} % capacity factor.` : ""} Prices average ${f1(S.loadWeighted)} $/MWh. They spike when peakers or shortfalls set the price and fall to zero when renewables are curtailed (${f0(S.curt / 1e3)} GWh).</p><p>Raising the carbon price to 200 $/t would cut emissions by ${(100 * ab).toFixed(0)} %.${R.scr ? ` ${Array.from(R.scr.over).filter(v => v > 0).length} branches would overload in some hours.` : ""}</p>`,
        concept: "<p>A <b>production cost</b> model steps through every hour of a year in time order. It commits units (start costs, minimum up times, reserve), dispatches them by marginal cost and schedules energy-limited hydro and storage. The marginal unit sets the system price. Forced outages are sampled as a two-state Markov process from each unit's forced outage rate and repair time. Unit results (capacity factor, starts, capture price, margin) feed revenue and adequacy studies.</p>",
        tries: [
          ["Add a 100 $/t carbon price", t => { ctx.cfg.co2 = 100; t.refreshSettings(); t.rerun(); }],
          ["Triple the wind fleet", t => { ctx.cfg.windMult = 300; t.refreshSettings(); t.rerun(); }],
          ["Dry year (hydro 30 %)", t => { ctx.cfg.hydroCF = 30; t.refreshSettings(); t.rerun(); }]
        ]
      };
    }
  };

  /* ================================================================
   * 3. Resource adequacy (PASA)
   * ================================================================ */
  const STD = { lole3: ["LOLE ≤ 3 h/yr", r => r.lole, 3, "h/yr"], lold01: ["LOLE ≤ 0.1 d/yr (1 day in 10 years)", r => r.lold, 0.1, "d/yr"], neue: ["Unserved energy ≤ 0.002 %", r => 100 * r.neue, 0.002, "%"] };
  const pasa = {
    id: "pasa", title: "Resource adequacy · PASA · LOLE / EUE · ELCC", heavy: true,
    defaults: { loc: "akl", seed: 1, samples: 50, maint: "levelised", loadMult: 100, peakSigma: 3, std: "lole3", elcc: true, hydroCF: 50 },
    settings: ctx => {
      const c = ctx.cfg;
      return field("Weather & load location", locSel("paLoc", c.loc)) +
        field("Monte Carlo years", seg("paN", [[25, "25"], [50, "50"], [100, "100"], [250, "250"]], c.samples)) +
        field("Planned maintenance", seg("paM", [["levelised", "Levelised (PASA)"], ["naive", "Naive"], ["none", "None"]], c.maint)) +
        field("Peak demand", range("paLoad", 70, 140, 1, c.loadMult), `${c.loadMult} % of case load`) +
        field("Peak demand uncertainty (σ)", range("paSig", 0, 10, 0.5, c.peakSigma), `${c.peakSigma} %`) +
        field("Hydro inflows (average capacity factor)", range("paHyd", 20, 80, 1, c.hydroCF), `${c.hydroCF} %`) +
        field("Reliability standard", `<select id="paStd" style="width:100%">${Object.entries(STD).map(([k, v]) => opt(k, v[0], k === c.std)).join("")}</select>`) +
        check("paEl", c.elcc, "Compute ELCC of wind + solar and storage (bisection, common random numbers)") +
        `<p class="hint">Each sample year draws forced outages (two-state Markov), a weather year for load, wind and solar, and a peak-demand error. Hydro is energy-limited by day; batteries discharge in shortfall hours.</p>`;
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSel(el, "paLoc", v => { c.loc = v; rerun(); });
      bindSeg(el, "paN", v => { c.samples = +v; rerun(); });
      bindSeg(el, "paM", v => { c.maint = v; rerun(); });
      bindRange(el, "paLoad", v => { c.loadMult = v; rerun(); }, v => `${v} % of case load`);
      bindRange(el, "paSig", v => { c.peakSigma = v; rerun(); }, v => `${v} %`);
      bindRange(el, "paHyd", v => { c.hydroCF = v; rerun(); }, v => `${v} %`);
      bindSel(el, "paStd", v => { c.std = v; rerun(); });
      bindCheck(el, "paEl", v => { c.elcc = v; rerun(); });
    },
    run: ctx => {
      const c = ctx.cfg, bad = noPlan(ctx.net); if (bad) return errStudy(bad);
      const sys = P.fleet(ctx.net);
      const A = P.adequacy(sys, { samples: c.samples, seed: c.seed, loc: c.loc, maint: c.maint, peakSigma: c.peakSigma / 100, loadMult: c.loadMult / 100, elcc: c.elcc, hydroCF: c.hydroCF / 100 });
      const std = STD[c.std], m = std[1], target = std[2];
      // perfect capacity needed (+) or surplus (−) to meet the standard exactly
      let lo = -sys.peak, hi = sys.peak, need = 0;
      const met = x => m(A.evaluate(x)) <= target;
      if (met(0)) { hi = 0; if (met(lo)) need = lo; else { for (let i = 0; i < 13; i++) { const mid = (lo + hi) / 2; if (met(mid)) hi = mid; else lo = mid; } need = hi; } }
      else { lo = 0; if (!met(hi)) need = hi; else { for (let i = 0; i < 13; i++) { const mid = (lo + hi) / 2; if (met(mid)) hi = mid; else lo = mid; } need = hi; } }
      const firm = sys.units.reduce((a, u) => a + (isFinite(u.Pmax) ? u.Pmax * (1 - u.FOR) : 0), 0);
      const rm = (firm + 0.05 * sys.solar.reduce((a, s) => a + s.cap, 0) + 0.12 * sys.wind.reduce((a, s) => a + s.cap, 0) + 0.8 * sys.bess.reduce((a, b) => a + b.cap, 0)) / (sys.peak * c.loadMult / 100) - 1;
      return { A, sys, need, rm, std };
    },
    kpis: (ctx, R) => {
      if (R.error) return errKpi(R);
      const b = R.A.base, m = R.std[1](b), ok = m <= R.std[2];
      return [
        ["LOLE", f2(b.lole), `h/yr · LOLP ${(100 * b.lolp).toFixed(3)} %`, ctx.cfg.std === "lole3" ? [ok ? "good" : "critical", ok ? "Meets 3 h/yr" : "Above 3 h/yr"] : null],
        ["Loss-of-load days", f2(b.lold), "d/yr", ctx.cfg.std === "lold01" ? [ok ? "good" : "critical", ok ? "Meets 0.1 d/yr" : "Above 1 day in 10 yr"] : null],
        ["Expected unserved energy", f0(b.eue), `MWh/yr · ${f2(b.events)} events/yr`],
        ["Normalised EUE", (100 * b.neue).toFixed(4), "% of demand", ctx.cfg.std === "neue" ? [ok ? "good" : "critical", ok ? "Meets 0.002 %" : "Above 0.002 %"] : null],
        ["Reserve margin", (100 * R.rm).toFixed(0), "% derated over peak"],
        [R.need > 0 ? "Capacity shortfall" : "Capacity surplus", f0(Math.abs(R.need)), "MW of perfect capacity to meet the standard", [R.need > 0 ? "serious" : "good", R.need > 0 ? "Procure capacity" : "Standard met"]]
      ];
    },
    tabs: (ctx, R) => {
      if (R.error) return errTabs(R);
      const A = R.A, U = R.sys.units;
      const wk = Array.from({ length: 52 }, (_, i) => i + 1);
      const mRows = U.map((u, i) => A.maint.start[i] >= 0 ? `<tr><td>${u.name}</td><td>${NAME(u.fuel)}</td><td>${f0(u.Pmax)}</td><td>${A.maint.weeks[i]}</td><td>${A.maint.start[i] + 1}–${A.maint.start[i] + A.maint.weeks[i]}</td><td>${(100 * u.FOR).toFixed(0)} %</td><td>${u.MTTR} h</td></tr>` : "").join("");
      const heat = A.base.lolByMH, mx = Math.max(1e-9, ...heat);
      const hm = `<div class="chart-card"><div class="hd"><p>Loss-of-load probability by month and hour of day (share of sample years with a shortfall in that hour; darker = riskier)</p><button class="btn" data-csv="heat">CSV</button></div></div><div class="tbl-wrap"><table class="data" style="font-size:11px"><thead><tr><th>Month</th>${Array.from({ length: 24 }, (_, h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${P.MONTHS.map((mn, m) => `<tr><td>${mn}</td>${Array.from({ length: 24 }, (_, h) => { const v = heat[m * 24 + h] / P.MONTH_DAYS[m]; const a = heat[m * 24 + h] / mx; return `<td title="${(100 * v).toFixed(2)} % of days" style="background:${heat[m * 24 + h] > 0 ? `rgba(208,59,59,${(0.12 + 0.83 * a).toFixed(2)})` : "transparent"};color:${a > 0.5 ? "#fff" : "inherit"}">${heat[m * 24 + h] > 0 ? (heat[m * 24 + h]).toFixed(2) : ""}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
      const ls = A.base.perS.map(s => s.lolh), bins = [0, 0.5, 1, 2, 3, 5, 8, 12, 20, 40, 1e9], lab = ["0", "0–1", "1–2", "2–3", "3–5", "5–8", "8–12", "12–20", "20–40", "40+"];
      const hist = lab.map((_, i) => ls.filter(v => i === 0 ? v === 0 : v > bins[i] - (i === 1 ? 0.5 : 0) && v <= bins[i + 1]).length);
      const tabs = [
        { id: "wk", name: "Weekly reserve", caption: "Projected Assessment of System Adequacy: weekly peak demand against capacity available after planned maintenance and expected forced outages. Levelising places each unit's outage in the weeks with the most spare capacity.", charts: [
          { type: "line", title: "Available capacity vs weekly peak", xLabel: "Week", yLabel: "MW", series: [{ name: "Available (derated)", x: wk, y: A.capW, slot: 2, step: true }, { name: "Weekly peak demand", x: wk, y: A.weeklyPeak, slot: 1, step: true }], tipFormat: f0 },
          { type: "bar", title: "Weekly reserve margin", xLabel: "Week", yLabel: "MW", categories: wk.map(String), series: [{ name: "Reserve", y: A.capW.map((c, i) => c - A.weeklyPeak[i]) }], barColors: v => v < 0 ? "#d03b3b" : v < 0.1 * Math.max(...A.weeklyPeak) ? "#fab219" : "#0ca30c", tipFormat: f0, tipUnit: "MW" }] },
        { id: "risk", name: "When is risk?", html: hm, csv: [["heat", () => csv(["month"].concat(Array.from({ length: 24 }, (_, h) => "h" + h)), P.MONTHS.map((mn, m) => [mn].concat(Array.from({ length: 24 }, (_, h) => heat[m * 24 + h]))))]] },
        { id: "dist", name: "Distribution", caption: `Loss-of-load hours in each of the ${A.samples} sample years. Most years have none; a few tight years carry the risk — the reason adequacy is judged on expectations over many years.`, charts: [
          { type: "bar", title: "Sample years by loss-of-load hours", xLabel: "LOLH in the year", yLabel: "Years", categories: lab, series: [{ name: "Years", y: hist }], tipFormat: f0 },
          { type: "line", title: "Expected unserved energy by week", xLabel: "Week", yLabel: "MWh", series: [{ name: "EUE", x: wk, y: A.base.shortByWeek, slot: 7, step: true }], yMin: 0, tipFormat: f1 }] },
        { id: "mnt", name: "Maintenance", html: mRows ? table(`Planned outage schedule (${ctx.cfg.maint})`, null, ["Unit", "Type", "MW", "Weeks", "Scheduled", "FOR", "MTTR"], mRows) : card("<p>No planned maintenance scheduled.</p>") }
      ];
      if (A.elcc && (A.elcc.solarwind || A.elcc.bess)) {
        const cats = [], np = [], el = [];
        const sc = R.sys.solar.reduce((a, s) => a + s.cap, 0) + R.sys.wind.reduce((a, s) => a + s.cap, 0), bc = R.sys.bess.reduce((a, b) => a + b.cap, 0);
        if (A.elcc.solarwind) { cats.push("Wind + solar"); np.push(sc); el.push(A.elcc.solarwind.mw); }
        if (A.elcc.bess) { cats.push("Battery"); np.push(bc); el.push(A.elcc.bess.mw); }
        tabs.push({ id: "elcc", name: "ELCC", caption: "Effective load-carrying capability: the perfectly reliable capacity that gives the same LOLE as the resource. It is the capacity credit used in reserve-margin accounting and in the capacity-expansion study.", charts: [
          { type: "bar", title: "Nameplate vs ELCC", xLabel: "Resource", yLabel: "MW", categories: cats, series: [{ name: "Nameplate", y: np, slot: 0 }, { name: "ELCC", y: el, slot: 2 }], tipFormat: f0, tipUnit: "MW" }] });
      }
      return tabs;
    },
    explain: (ctx, R) => {
      if (R.error) return errExplain(R);
      const b = R.A.base, ok = R.std[1](b) <= R.std[2];
      const el = R.A.elcc || {};
      return {
        what: `<p>Across ${R.A.samples} simulated years the system loses load for <b>${f2(b.lole)} h/yr</b> on average, leaving ${f0(b.eue)} MWh/yr unserved. ${ok ? "That meets" : "That fails"} the ${R.std[0]} standard. ${R.need > 0 ? `It needs about <b>${f0(R.need)} MW</b> more perfectly reliable capacity.` : `There is about ${f0(-R.need)} MW of surplus.`}</p>${el.solarwind ? `<p>Wind and solar carry ${(100 * el.solarwind.pct).toFixed(0)} % of their nameplate as firm capacity${el.bess ? `, and batteries ${(100 * el.bess.pct).toFixed(0)} %` : ""}. Risk concentrates where the heat map is dark, typically winter evening peaks after solar has gone.</p>` : ""}`,
        concept: "<p><b>Adequacy</b> asks whether there is enough capacity, not whether the network is secure. Monte Carlo draws forced outages, weather and demand for many years. <b>LOLE</b> is the expected hours of shortfall, <b>EUE</b> the expected energy not served and <b>ELCC</b> the firm-equivalent value of a resource. <b>PASA</b> projects weekly reserve after planned outages so maintenance can be moved out of tight weeks.</p>",
        tries: [
          ["Schedule maintenance naively", t => { ctx.cfg.maint = "naive"; t.refreshSettings(); t.rerun(); }],
          ["Grow peak demand 10 %", t => { ctx.cfg.loadMult = Math.round(ctx.cfg.loadMult * 1.1); t.refreshSettings(); t.rerun(); }],
          ["Use the 1-day-in-10-years standard", t => { ctx.cfg.std = "lold01"; t.refreshSettings(); t.rerun(); }]
        ]
      };
    }
  };

  /* ================================================================
   * 4. Market simulation · bidding · market power
   * ================================================================ */
  const WEEKS = [14, 105, 196, 287]; // a week per season
  const dayListWeeks = () => WEEKS.flatMap(d => Array.from({ length: 7 }, (_, i) => d + i));
  const market = {
    id: "market", title: "Market simulation · bidding · market power", heavy: true,
    defaults: { loc: "akl", seed: 1, nComp: 3, strategy: "rsi", markup: 25, rsiStar: 1.2, rsiK: 2.5, elasticity: 0.1, cap: 3000, hedge: 0, week: 0 },
    settings: ctx => {
      const c = ctx.cfg;
      return field("Weather & load location", locSel("mkLoc", c.loc)) +
        field("Generating companies", seg("mkN", [[1, "1 (monopoly)"], [2, "2"], [3, "3"], [4, "4"], [6, "6"]], c.nComp)) +
        field("Bidding behaviour", `<select id="mkS" style="width:100%">${[["comp", "Perfect competition (offer at SRMC)"], ["fixed", "Fixed mark-up"], ["rsi", "Pivotal-supplier mark-up (RSI)"], ["cournot", "Cournot–Nash (quantity withholding)"]].map(([v, t]) => opt(v, t, v === c.strategy)).join("")}</select>`) +
        (c.strategy === "fixed" ? field("Mark-up on SRMC", range("mkMu", 0, 200, 5, c.markup), `${c.markup} %`) : "") +
        (c.strategy === "rsi" ? field("RSI threshold", range("mkRs", 1, 1.6, 0.05, c.rsiStar), c.rsiStar.toFixed(2)) + field("Mark-up per unit of RSI below the threshold", range("mkRk", 0, 10, 0.25, c.rsiK), `${(100 * c.rsiK).toFixed(0)} %`) : "") +
        (c.strategy === "cournot" ? field("Demand elasticity (short run)", range("mkEl", 0.02, 0.5, 0.01, c.elasticity), c.elasticity.toFixed(2)) + field("Forward-contract cover", range("mkH", 0, 95, 5, c.hedge), `${c.hedge} % of output`) : "") +
        field("Offer price cap", range("mkCap", 300, 15000, 100, c.cap), `${f0(c.cap)} $/MWh`) +
        field("Week shown", seg("mkW", [[0, "Summer"], [1, "Autumn"], [2, "Winter"], [3, "Spring"]].map(([v, t]) => [v, ctx.net && P.location(c.loc).lat > 0 ? ["Winter", "Spring", "Summer", "Autumn"][v] : t]), c.week)) +
        `<p class="hint">Thermal and hydro units are split between companies to equalise capacity; wind, solar and imports are price-takers. Four seasonal weeks (672 h) are simulated and scaled to a year.</p>`;
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSel(el, "mkLoc", v => { c.loc = v; rerun(); });
      bindSeg(el, "mkN", v => { c.nComp = +v; rerun(); });
      bindSel(el, "mkS", v => { c.strategy = v; ctx.refreshSettings(); rerun(); });
      bindRange(el, "mkMu", v => { c.markup = v; rerun(); }, v => `${v} %`);
      bindRange(el, "mkRs", v => { c.rsiStar = v; rerun(); }, v => v.toFixed(2));
      bindRange(el, "mkRk", v => { c.rsiK = v; rerun(); }, v => `${(100 * v).toFixed(0)} %`);
      bindRange(el, "mkEl", v => { c.elasticity = v; rerun(); }, v => v.toFixed(2));
      bindRange(el, "mkH", v => { c.hedge = v; rerun(); }, v => `${v} % of output`);
      bindRange(el, "mkCap", v => { c.cap = v; rerun(); }, v => `${f0(v)} $/MWh`);
      bindSeg(el, "mkW", v => { c.week = +v; ctx.rerenderTabs(); });
    },
    run: ctx => {
      const c = ctx.cfg, bad = noPlan(ctx.net); if (bad) return errStudy(bad);
      const sys = P.fleet(ctx.net), prof = P.annualProfiles({ loc: c.loc, seed: c.seed });
      const dl = dayListWeeks();
      const base = { dayList: dl, voll: c.cap, storage: true };
      const comp = P.simulateYear(sys, prof, base);
      const owner = P.assignCompanies(sys, c.nComp);
      const nC = c.nComp;
      const R = P.rsi(sys, comp, owner, nC);
      const srmc = comp.srmc;
      let strat;
      if (c.strategy === "comp") strat = comp;
      else if (c.strategy === "fixed") strat = P.simulateYear(sys, prof, Object.assign({}, base, { offerHour: (i, t, cst) => owner[i] >= 0 ? Math.min(c.cap, cst * (1 + c.markup / 100)) : cst }));
      else if (c.strategy === "rsi") {
        const tIndex = new Map(comp.dayList.flatMap((d, di) => Array.from({ length: 24 }, (_, h) => [d * 24 + h, di * 24 + h])));
        strat = P.simulateYear(sys, prof, Object.assign({}, base, { offerHour: (i, t, cst) => { const j = owner[i]; if (j < 0) return cst; const r = R[j][tIndex.get(t)]; const mu = c.rsiK * Math.max(0, c.rsiStar - r); return Math.min(c.cap, cst * (1 + mu) + (r < 1 ? c.cap * 0.25 * (1 - r) * 4 : 0)); } }));
      } else strat = cournot(sys, comp, owner, nC, c);
      // company accounts
      const T = comp.T, scale = 365 / (T / 24);
      const acc = (out, qty) => Array.from({ length: nC }, (_, j) => {
        let E = 0, rev = 0, cost = 0, cap = 0, lerN = 0, ler = 0;
        sys.units.forEach((u, i) => {
          if (owner[i] !== j) return; cap += isFinite(u.Pmax) ? u.Pmax : 0;
          for (let t = 0; t < T; t++) { const p = out.P[i][t]; E += p; rev += p * out.price[t]; cost += p * srmc[i]; }
        });
        for (let t = 0; t < T; t++) if (out.price[t] > 0) { // Lerner index of the company's marginal unit
          let mc = 0; sys.units.forEach((u, i) => { if (owner[i] === j && out.P[i][t] > 0) mc = Math.max(mc, srmc[i]); });
          if (mc > 0) { ler += (out.price[t] - mc) / out.price[t]; lerN++; }
        }
        let piv = 0, piv11 = 0; for (let t = 0; t < T; t++) { if (R[j][t] < 1) piv++; if (R[j][t] < 1.1) piv11++; }
        return { j, cap, E: E * scale, rev: rev * scale, cost: cost * scale, profit: (rev - cost) * scale, lerner: lerN ? ler / lerN : 0, piv: piv / T, piv11: piv11 / T };
      });
      const A0 = acc(comp), A1 = acc(strat);
      const capTot = A0.reduce((a, x) => a + x.cap, 0) || 1, eTot = A1.reduce((a, x) => a + x.E, 0) || 1;
      const hhiCap = A0.reduce((a, x) => a + (100 * x.cap / capTot) ** 2, 0), hhiE = A1.reduce((a, x) => a + (100 * x.E / eTot) ** 2, 0);
      const cons = o => { let s = 0; for (let t = 0; t < T; t++) s += o.price[t] * (o.load[t] - o.shed[t]); return s * scale; };
      return { sys, comp, strat, owner, R, A0, A1, hhiCap, hhiE, consComp: cons(comp), consStrat: cons(strat), scale, nC };
    },
    kpis: (ctx, R) => {
      if (R.error) return errKpi(R);
      const pc = P.mean(R.comp.price), ps = P.mean(R.strat.price);
      const ler = R.A1.reduce((a, x) => a + x.lerner * x.E, 0) / Math.max(1, R.A1.reduce((a, x) => a + x.E, 0));
      const piv = Math.max(...R.A0.map(x => x.piv));
      return [
        ["Avg price", f1(ps), `$/MWh · competitive ${f1(pc)}`, [ps > pc * 1.3 ? "serious" : ps > pc * 1.05 ? "warning" : "good", ps > pc * 1.05 ? `+${(100 * (ps / pc - 1)).toFixed(0)} % mark-up` : "Competitive"]],
        ["Consumer cost", f0(R.consStrat / 1e6), `M$/yr · +${f0((R.consStrat - R.consComp) / 1e6)} vs competitive`],
        ["Lerner index", f2(ler), "(P − MC)/P, output-weighted"],
        ["HHI (capacity)", f0(R.hhiCap), R.hhiCap > 2500 ? "highly concentrated" : R.hhiCap > 1500 ? "moderately concentrated" : "unconcentrated", [R.hhiCap > 2500 ? "serious" : R.hhiCap > 1500 ? "warning" : "good", R.hhiCap > 2500 ? "> 2500" : R.hhiCap > 1500 ? "1500–2500" : "< 1500"]],
        ["Pivotal hours", (100 * piv).toFixed(0), "% of hours the largest firm is pivotal (RSI < 1)"],
        ["Producer profit", f0(R.A1.reduce((a, x) => a + x.profit, 0) / 1e6), `M$/yr · competitive ${f0(R.A0.reduce((a, x) => a + x.profit, 0) / 1e6)}`]
      ];
    },
    tabs: (ctx, R) => {
      if (R.error) return errTabs(R);
      const w = ctx.cfg.week, t0 = w * 168, t1 = t0 + 168, x = Array.from({ length: 168 }, (_, i) => i);
      const pc = Array.from(R.comp.price).sort((a, b) => b - a), ps = Array.from(R.strat.price).sort((a, b) => b - a), xs = pc.map((_, i) => 100 * i / pc.length);
      const names = Array.from({ length: R.nC }, (_, j) => `GenCo ${String.fromCharCode(65 + j)}`);
      const rows = R.A1.map((a, j) => `<tr><td>${names[j]}</td><td>${f0(a.cap)}</td><td>${(100 * R.A0[j].E / Math.max(1, R.A0.reduce((s, x) => s + x.E, 0))).toFixed(0)} → ${(100 * a.E / Math.max(1, R.A1.reduce((s, x) => s + x.E, 0))).toFixed(0)}</td><td>${f0(a.E / 1e3)}</td><td>${f0(a.rev / 1e6)}</td><td>${f0(R.A0[j].profit / 1e6)} → ${f0(a.profit / 1e6)}</td><td>${f2(a.lerner)}</td><td>${(100 * R.A0[j].piv).toFixed(0)} %</td><td>${(100 * R.A0[j].piv11).toFixed(0)} %</td></tr>`).join("");
      const own = R.sys.units.map((u, i) => `<tr><td>${u.name}</td><td>${NAME(u.fuel)}</td><td>${isFinite(u.Pmax) ? f0(u.Pmax) : "∞"}</td><td>${R.owner[i] >= 0 ? names[R.owner[i]] : "price-taker"}</td><td>${f1(R.comp.srmc[i])}</td></tr>`).join("");
      return [
        { id: "px", name: "Prices", caption: "System price with the chosen bidding behaviour against perfect competition (offers at short-run marginal cost) in the selected week.", charts: [
          { type: "line", title: "Price: strategic vs competitive", xLabel: "Hour of week", yLabel: "$/MWh", series: [{ name: "Competitive", x, y: Array.from(R.comp.price.slice(t0, t1)), step: true, slot: 0 }, { name: "Strategic", x, y: Array.from(R.strat.price.slice(t0, t1)), step: true, slot: 1 }], yMin: 0, tipFormat: f1 },
          { type: "line", title: "Price duration (four seasonal weeks)", xLabel: "% of hours", yLabel: "$/MWh", series: [{ name: "Competitive", x: xs, y: pc, slot: 0 }, { name: "Strategic", x: xs, y: ps, slot: 1 }], yMin: 0, tipFormat: f1 }] },
        { id: "rsi", name: "Pivotal suppliers", caption: "Residual supply index RSI = (all supply − company's capacity) / demand. Below 1 the company is pivotal: demand cannot be met without it, so it can raise its offers almost without limit.", charts: [
          { type: "line", title: "RSI by company", xLabel: "Hour of week", yLabel: "RSI", series: names.map((n, j) => ({ name: n, x, y: Array.from(R.R[j].slice(t0, t1)), slot: j })), hlines: [{ y: 1, label: "pivotal" }, { y: ctx.cfg.rsiStar, label: "threshold" }], tipFormat: f2 }] },
        { id: "co", name: "Companies", html: table("Company results (annualised) · energy share % competitive → strategic · profit M$ competitive → strategic", "co", ["Company", "MW", "Share %", "GWh", "Revenue M$", "Profit M$", "Lerner", "RSI<1", "RSI<1.1"], rows) + table("Portfolio assignment", null, ["Unit", "Type", "MW", "Owner", "SRMC $/MWh"], own),
          csv: [["co", () => csv(["company", "MW", "GWh", "revenue", "profit_comp", "profit_strat", "lerner", "pivotal_share"], R.A1.map((a, j) => [names[j], a.cap, a.E / 1e3, a.rev, R.A0[j].profit, a.profit, a.lerner, R.A0[j].piv]))]] }
      ];
    },
    explain: (ctx, R) => {
      if (R.error) return errExplain(R);
      const pc = P.mean(R.comp.price), ps = P.mean(R.strat.price);
      const s = ctx.cfg.strategy;
      return {
        what: `<p>With ${R.nC} compan${R.nC > 1 ? "ies" : "y"} (capacity HHI ${f0(R.hhiCap)}), ${s === "comp" ? "offers at marginal cost give" : "strategic offers lift"} the average price ${s === "comp" ? "of" : "from " + f1(pc) + " to"} <b>${f1(ps)} $/MWh</b>${s === "comp" ? "" : `. That shifts ${f0((R.consStrat - R.consComp) / 1e6)} M$/yr from consumers to producers`}. The largest company is pivotal in ${(100 * Math.max(...R.A0.map(x => x.piv))).toFixed(0)} % of hours. Those hours are where withholding pays.</p>`,
        concept: "<p>PLEXOS-style competitive-behaviour models replace cost-based offers with strategic ones. A <b>fixed mark-up</b> is the simplest. <b>RSI mark-ups</b> follow regressions from real markets: offers rise as the residual supply index falls below about 1.1–1.2. <b>Cournot–Nash</b> lets each firm choose its output against a downward-sloping demand curve until no firm can profit by changing its own. Forward contracts reduce the incentive to withhold, because a hedged firm gains little from a higher spot price.</p>",
        tries: [
          ["Merge into two companies", t => { ctx.cfg.nComp = 2; t.refreshSettings(); t.rerun(); }],
          ["Cournot with 60 % contract cover", t => { ctx.cfg.strategy = "cournot"; ctx.cfg.hedge = 60; t.refreshSettings(); t.rerun(); }],
          ["Back to perfect competition", t => { ctx.cfg.strategy = "comp"; t.refreshSettings(); t.rerun(); }]
        ]
      };
    }
  };
  // Cournot–Nash by iterated best response, hour by hour, against linear demand through the competitive point
  function cournot(sys, comp, owner, nC, c) {
    const T = comp.T, U = sys.units, srmc = comp.srmc;
    const out = { T, P: U.map(() => new Float32Array(T)), price: new Float32Array(T), load: new Float32Array(T), shed: new Float32Array(T), solar: comp.solar, wind: comp.wind, bess: comp.bess, curt: comp.curt, srmc, dayList: comp.dayList, starts: new Int32Array(U.length) };
    const firmUnits = Array.from({ length: nC }, (_, j) => U.map((u, i) => i).filter(i => owner[i] === j).sort((a, b) => srmc[a] - srmc[b]));
    const fringe = U.map((u, i) => i).filter(i => owner[i] < 0).sort((a, b) => srmc[a] - srmc[b]);
    const capF = j => firmUnits[j].reduce((a, i) => a + (isFinite(U[i].Pmax) ? U[i].Pmax : 0), 0);
    const costOf = (j, q) => { let c2 = 0, r = q; for (const i of firmUnits[j]) { const a = Math.min(r, U[i].Pmax); c2 += a * srmc[i]; r -= a; if (r <= 0) break; } return c2; };
    const h = c.hedge / 100;
    for (let t = 0; t < T; t++) {
      const D = comp.load[t] - comp.solar[t] - comp.wind[t] - comp.bess[t];
      const P0 = Math.max(10, comp.price[t] > c.cap * 0.99 ? c.cap * 0.5 : comp.price[t] || 10);
      // competitive quantities as the starting point
      const q = firmUnits.map(us => us.reduce((a, i) => a + comp.P[i][t], 0));
      const qbar = q.slice();
      const fringeAt = p => fringe.reduce((a, i) => a + (srmc[i] <= p ? (isFinite(U[i].Pmax) ? U[i].Pmax : 0) : 0), 0);
      const price = Q => Math.min(c.cap, Math.max(0, P0 * (1 + (D - Q) / (c.elasticity * Math.max(1, D)))));
      for (let it = 0; it < 12; it++) {
        let moved = 0;
        for (let j = 0; j < nC; j++) {
          const others = q.reduce((a, v, k) => a + (k === j ? 0 : v), 0);
          const cap = capF(j); let best = q[j], bv = -Infinity;
          const N = 40;
          for (let k = 0; k <= N; k++) {
            const qq = cap * k / N;
            let pp = price(others + qq);
            pp = price(others + qq + Math.min(fringeAt(pp), Math.max(0, D - others - qq)));
            const v = pp * (qq - h * qbar[j]) - costOf(j, qq);
            if (v > bv) { bv = v; best = qq; }
          }
          if (Math.abs(best - q[j]) > 0.5) moved++;
          q[j] = best;
        }
        if (!moved) break;
      }
      const Qs = q.reduce((a, b) => a + b, 0);
      let pp = price(Qs); const fq = Math.min(fringeAt(pp), Math.max(0, D - Qs)); pp = price(Qs + fq);
      out.price[t] = pp; out.load[t] = comp.load[t] - Math.max(0, D - Qs - fq); out.shed[t] = 0;
      firmUnits.forEach((us, j) => { let r = q[j]; for (const i of us) { const a = Math.min(r, U[i].Pmax); out.P[i][t] = a; r -= a; } });
      let r = fq; for (const i of fringe) { const a = Math.min(r, isFinite(U[i].Pmax) ? U[i].Pmax : r); out.P[i][t] = a; r -= a; }
    }
    return out;
  }

  /* ================================================================
   * 5. Price forecasting · portfolio risk · asset valuation
   * ================================================================ */
  const ASSETS = [["solar", "New solar farm"], ["wind", "New wind farm"], ["bess", "New 4 h battery"], ["ccgt", "New gas CCGT"]];
  const risk = {
    id: "risk", title: "Price forecasting · portfolio risk · asset valuation", heavy: true,
    defaults: { loc: "akl", seed: 1, n: 30, gasSigma: 30, coalSigma: 15, co2: 30, co2Sigma: 40, loadSigma: 3, hydroSigma: 20, asset: "solar", assetMW: 100, hedge: 50, wacc: 7 },
    settings: ctx => {
      const c = ctx.cfg, net = ctx.net;
      const units = P.fleet(net).units;
      return field("Weather & load location", locSel("rkLoc", c.loc)) +
        field("Scenarios", seg("rkN", [[20, "20"], [30, "30"], [60, "60"], [100, "100"]], c.n)) +
        field("Gas price volatility (σ, lognormal)", range("rkGs", 0, 80, 5, c.gasSigma), `${c.gasSigma} %`) +
        field("Coal price volatility", range("rkCs", 0, 60, 5, c.coalSigma), `${c.coalSigma} %`) +
        field("Carbon price (mean, σ)", range("rkC", 0, 200, 5, c.co2) + range("rkCsg", 0, 100, 5, c.co2Sigma), `${c.co2} $/t ± ${c.co2Sigma} %`) +
        field("Demand uncertainty", range("rkL", 0, 10, 0.5, c.loadSigma), `${c.loadSigma} %`) +
        field("Hydro inflow uncertainty", range("rkH", 0, 50, 5, c.hydroSigma), `${c.hydroSigma} %`) +
        field("Asset to value", `<select id="rkA" style="width:100%">${ASSETS.map(([v, t]) => opt(v, t, v === c.asset)).join("")}${units.map((u, i) => opt("u" + i, "Existing: " + u.name, c.asset === "u" + i)).join("")}</select>`) +
        (/^u/.test(c.asset) ? "" : field("Asset size", range("rkMW", 10, 1000, 10, c.assetMW), `${c.assetMW} MW`)) +
        field("Hedge: fixed-price swap", range("rkHg", 0, 100, 5, c.hedge), `${c.hedge} % of expected output`) +
        field("Discount rate", range("rkW", 2, 12, 0.5, c.wacc), `${c.wacc.toFixed(1)} %`) +
        `<p class="hint">Each scenario re-runs the 8760 h production-cost model with sampled fuel and carbon prices, demand, hydro inflows and a weather year. New assets are price-takers valued against the scenario's hourly prices.</p>`;
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSel(el, "rkLoc", v => { c.loc = v; rerun(); });
      bindSeg(el, "rkN", v => { c.n = +v; rerun(); });
      bindRange(el, "rkGs", v => { c.gasSigma = v; rerun(); }, v => `${v} %`);
      bindRange(el, "rkCs", v => { c.coalSigma = v; rerun(); }, v => `${v} %`);
      bindRange(el, "rkC", v => { c.co2 = v; rerun(); }, v => `${v} $/t ± ${c.co2Sigma} %`);
      bindRange(el, "rkCsg", v => { c.co2Sigma = v; rerun(); }, v => `${c.co2} $/t ± ${v} %`);
      bindRange(el, "rkL", v => { c.loadSigma = v; rerun(); }, v => `${v} %`);
      bindRange(el, "rkH", v => { c.hydroSigma = v; rerun(); }, v => `${v} %`);
      bindSel(el, "rkA", v => { c.asset = v; ctx.refreshSettings(); rerun(); });
      bindRange(el, "rkMW", v => { c.assetMW = v; rerun(); }, v => `${v} MW`);
      bindRange(el, "rkHg", v => { c.hedge = v; rerun(); }, v => `${v} % of expected output`);
      bindRange(el, "rkW", v => { c.wacc = v; rerun(); }, v => `${v.toFixed(1)} %`);
    },
    run: ctx => {
      const c = ctx.cfg, bad = noPlan(ctx.net); if (bad) return errStudy(bad);
      const sys = P.fleet(ctx.net);
      const draws = P.scenarioDraws(c.n, c.seed, { gasSigma: c.gasSigma / 100, coalSigma: c.coalSigma / 100, co2: c.co2, co2Sigma: c.co2Sigma / 100, loadSigma: c.loadSigma / 100, hydroSigma: c.hydroSigma / 100 });
      const nW = Math.min(8, c.n), profs = Array.from({ length: nW }, (_, k) => P.annualProfiles({ loc: c.loc, seed: c.seed + 101 * k }));
      const tech = P.TECHS.find(t => t.id === c.asset);
      const ex = /^u(\d+)$/.exec(c.asset), ui = ex ? +ex[1] : -1;
      const scen = draws.map((d, s) => {
        const prof = profs[s % nW];
        const out = P.simulateYear(sys, prof, { peak: sys.peak * d.loadMult, sc: { gasMult: d.gasMult, coalMult: d.coalMult, co2: d.co2 }, hydroFactor: d.hydroFactor });
        const monthly = P.MONTHS.map(() => [0, 0]);
        for (let t = 0; t < out.T; t++) { const m = P.monthOfDay(Math.floor(t / 24)); monthly[m][0] += out.price[t]; monthly[m][1]++; }
        // asset dispatch and margin (price-taker)
        let gen = new Float64Array(out.T), vcost = 0;
        if (ui >= 0) { for (let t = 0; t < out.T; t++) gen[t] = out.P[ui][t]; vcost = P.sum(gen) * out.srmc[ui]; }
        else if (c.asset === "solar") for (let t = 0; t < out.T; t++) gen[t] = c.assetMW * prof.sol[t];
        else if (c.asset === "wind") for (let t = 0; t < out.T; t++) gen[t] = c.assetMW * prof.wnd[t];
        else if (c.asset === "ccgt") {
          const mc = tech.HR * P.fuelPrice("ccgt", sys, { gasMult: d.gasMult }) + tech.vom + d.co2 * tech.HR * P.FUELS.ccgt.ef;
          for (let t = 0; t < out.T; t++) if (out.price[t] > mc) { gen[t] = c.assetMW; vcost += c.assetMW * mc; }
        } else if (c.asset === "bess") {
          const E = 4 * c.assetMW, eta = 0.88;
          for (let d0 = 0; d0 < 365; d0++) {
            const hrs = Array.from({ length: 24 }, (_, h) => d0 * 24 + h).sort((a, b) => out.price[a] - out.price[b]);
            const lo = hrs.slice(0, 5), hi = hrs.slice(-4);
            if (out.price[hi[0]] * eta - out.price[lo[lo.length - 1]] <= 2) continue;
            lo.forEach(t => gen[t] -= E / 5 / eta); hi.forEach(t => gen[t] += E / 4);
          }
        }
        let rev = 0; for (let t = 0; t < out.T; t++) rev += gen[t] * out.price[t];
        return { d, avg: P.mean(out.price), lw: P.summarise(sys, out).loadWeighted, monthly: monthly.map(([s2, n]) => s2 / n), pdc: Array.from(out.price).sort((a, b) => b - a).filter((_, i) => i % 24 === 0), gen, price: out.price, rev, vcost, E: P.sum(gen) };
      });
      // hedge: flat swap on the expected output, strike = expected capture value per MWh
      const Emean = P.mean(scen.map(s => s.E)), strikeNum = P.mean(scen.map(s => s.rev)), strike = Emean > 0 ? strikeNum / Emean : P.mean(scen.map(s => s.avg));
      const V = c.hedge / 100 * Math.max(0, Emean) / 8760;
      scen.forEach(s => { let pay = 0; for (let t = 0; t < 8760; t++) pay += V * (strike - s.price[t]); s.margin = s.rev - s.vcost; s.hedged = s.margin + pay; s.pay = pay; });
      // project NPV for new assets
      let capex = 0, fom = 0, life = 25;
      if (tech) { capex = tech.capex * 1000 * c.assetMW; fom = tech.fom * 1000 * c.assetMW; life = tech.life; }
      const annF = (1 - Math.pow(1 + c.wacc / 100, -life)) / (c.wacc / 100);
      scen.forEach(s => { s.npv = tech ? -capex + (s.hedged - fom) * annF : null; });
      return { scen, strike, V, tech, ui, capex, fom, life, sys };
    },
    kpis: (ctx, R) => {
      if (R.error) return errKpi(R);
      const avg = R.scen.map(s => s.lw), m = R.scen.map(s => s.margin), h = R.scen.map(s => s.hedged);
      const var95 = (a) => P.mean(a) - P.quantile(a, 0.05);
      const cvar = a => { const q = P.quantile(a, 0.05), t = a.filter(v => v <= q); return P.mean(a) - P.mean(t); };
      const k = [
        ["Price P50", f1(P.quantile(avg, 0.5)), `$/MWh · P10 ${f1(P.quantile(avg, 0.1))} – P90 ${f1(P.quantile(avg, 0.9))}`],
        ["Asset margin", f1(P.mean(m) / 1e6), `M$/yr mean · σ ${f1(Math.sqrt(P.mean(m.map(v => (v - P.mean(m)) ** 2))) / 1e6)}`],
        ["VaR 95 %", f1(var95(m) / 1e6), `M$ unhedged · hedged ${f1(var95(h) / 1e6)}`, [var95(h) < var95(m) ? "good" : "warning", var95(h) < var95(m) ? "Hedge cuts risk" : "Hedge adds risk"]],
        ["CVaR 95 %", f1(cvar(m) / 1e6), `M$ unhedged · hedged ${f1(cvar(h) / 1e6)}`]
      ];
      if (R.tech) { const n = R.scen.map(s => s.npv); k.push(["Project NPV P50", f0(P.quantile(n, 0.5) / 1e6), `M$ · capex ${f0(R.capex / 1e6)} M$`], ["P(NPV > 0)", (100 * n.filter(v => v > 0).length / n.length).toFixed(0), "% of scenarios", [n.filter(v => v > 0).length / n.length > 0.5 ? "good" : "serious", n.filter(v => v > 0).length / n.length > 0.5 ? "Likely viable" : "Likely loss"]]); }
      else k.push(["Capture price", f1(P.mean(R.scen.map(s => s.E > 0 ? s.rev / s.E : 0))), "$/MWh mean"], ["Swap strike", f1(R.strike), `$/MWh on ${f0(R.V)} MW flat`]);
      return k;
    },
    tabs: (ctx, R) => {
      if (R.error) return errTabs(R);
      const mi = Array.from({ length: 12 }, (_, i) => i + 0.5);
      const q = p => Array.from({ length: 12 }, (_, m) => P.quantile(R.scen.map(s => s.monthly[m]), p));
      const p10 = q(0.1), p50 = q(0.5), p90 = q(0.9);
      const hist = (vals, n) => { const lo = Math.min(...vals), hi = Math.max(...vals), w = (hi - lo) / n || 1; const b = new Array(n).fill(0); vals.forEach(v => b[Math.min(n - 1, Math.floor((v - lo) / w))]++); return { cats: b.map((_, i) => f1((lo + (i + 0.5) * w) / (Math.abs(hi) > 1e5 ? 1e6 : 1))), b, lo, w }; };
      const H1 = hist(R.scen.map(s => s.lw), 12);
      const mm = R.scen.map(s => s.margin), hh = R.scen.map(s => s.hedged);
      const lo = Math.min(...mm, ...hh), hi = Math.max(...mm, ...hh), nb = 12, w = (hi - lo) / nb || 1;
      const bin = a => { const b = new Array(nb).fill(0); a.forEach(v => b[Math.min(nb - 1, Math.floor((v - lo) / w))]++); return b; };
      const pd = k => R.scen[0].pdc.map((_, i) => P.quantile(R.scen.map(s => s.pdc[i]), k));
      const xs = R.scen[0].pdc.map((_, i) => 100 * i / R.scen[0].pdc.length);
      const corr = key => { const x = R.scen.map(s => s.d[key]), y = R.scen.map(s => s.lw), mx = P.mean(x), my = P.mean(y); let a = 0, b = 0, c2 = 0; x.forEach((v, i) => { a += (v - mx) * (y[i] - my); b += (v - mx) ** 2; c2 += (y[i] - my) ** 2; }); return b > 0 && c2 > 0 ? a / Math.sqrt(b * c2) : 0; };
      const drivers = [["gasMult", "Gas price"], ["coalMult", "Coal price"], ["co2", "Carbon price"], ["loadMult", "Demand"], ["hydroFactor", "Hydro inflow"]];
      const tabs = [
        { id: "fan", name: "Price forecast", caption: "Monthly average price: median and P10–P90 range across scenarios (shaded).", charts: [{ type: "line", title: "Monthly price forecast", xLabel: "Month", yLabel: "$/MWh", polys: [{ x: mi.concat(mi.slice().reverse()), y: p90.concat(p10.slice().reverse()), color: "rgba(57,135,229,0.18)" }], series: [{ name: "P50", x: mi, y: p50, slot: 0, marker: true }, { name: "P10", x: mi, y: p10, slot: 0, dash: [3, 3] }, { name: "P90", x: mi, y: p90, slot: 0, dash: [3, 3] }], xFormat: v => P.MONTHS[Math.max(0, Math.min(11, Math.floor(v)))], xMin: 0, xMax: 12, tipFormat: f1 }] },
        { id: "dist", name: "Price distribution", caption: "Annual load-weighted price across scenarios, and the P10/P50/P90 price-duration curves.", charts: [
          { type: "bar", title: "Annual average price", xLabel: "$/MWh", yLabel: "Scenarios", categories: H1.cats, series: [{ name: "Scenarios", y: H1.b }], tipFormat: f0 },
          { type: "line", title: "Price duration P10 / P50 / P90", xLabel: "% of hours", yLabel: "$/MWh", series: [{ name: "P90", x: xs, y: pd(0.9).map(v => Math.min(v, 500)), slot: 1 }, { name: "P50", x: xs, y: pd(0.5).map(v => Math.min(v, 500)), slot: 0 }, { name: "P10", x: xs, y: pd(0.1).map(v => Math.min(v, 500)), slot: 2 }], yMin: 0, tipFormat: f1 }] },
        { id: "mg", name: "Asset margin", caption: `Annual gross margin of the asset (revenue minus variable cost), unhedged and with a fixed-price swap on ${ctx.cfg.hedge} % of expected output at ${f1(R.strike)} $/MWh. The hedge narrows the distribution: lower downside, less upside.`, charts: [
          { type: "bar", title: "Gross margin distribution", xLabel: "M$/yr", yLabel: "Scenarios", categories: Array.from({ length: nb }, (_, i) => f1((lo + (i + 0.5) * w) / 1e6)), series: [{ name: "Unhedged", y: bin(mm), slot: 0 }, { name: "Hedged", y: bin(hh), slot: 2 }], tipFormat: f0 }] },
        { id: "drv", name: "Price drivers", caption: "Correlation of each uncertain driver with the annual average price across scenarios: the tornado of what moves prices in this system.", charts: [
          { type: "bar", title: "Correlation with annual price", xLabel: "Driver", yLabel: "ρ", categories: drivers.map(d => d[1]), series: [{ name: "ρ", y: drivers.map(d => corr(d[0])) }], barColors: v => v >= 0 ? "#d95926" : "#3987e5", yMin: -1, yMax: 1, tipFormat: f2 }] },
        { id: "tbl", name: "Scenarios", html: table("Scenario drivers and results", "scen", ["#", "Gas ×", "Coal ×", "CO₂ $/t", "Demand ×", "Hydro ×", "Price $/MWh", "Margin M$", "Hedged M$"].concat(R.tech ? ["NPV M$"] : []), R.scen.map((s, i) => `<tr><td>${i + 1}</td><td>${f2(s.d.gasMult)}</td><td>${f2(s.d.coalMult)}</td><td>${f0(s.d.co2)}</td><td>${f2(s.d.loadMult)}</td><td>${f2(s.d.hydroFactor)}</td><td>${f1(s.lw)}</td><td>${f1(s.margin / 1e6)}</td><td>${f1(s.hedged / 1e6)}</td>${R.tech ? `<td>${f0(s.npv / 1e6)}</td>` : ""}</tr>`).join("")),
          csv: [["scen", () => csv(["scenario", "gas_mult", "coal_mult", "co2", "load_mult", "hydro_factor", "price", "margin", "hedged", "npv"], R.scen.map((s, i) => [i + 1, s.d.gasMult, s.d.coalMult, s.d.co2, s.d.loadMult, s.d.hydroFactor, s.lw, s.margin, s.hedged, s.npv]))]] }
      ];
      if (R.tech) {
        const n = R.scen.map(s => s.npv / 1e6).sort((a, b) => a - b);
        tabs.splice(3, 0, { id: "npv", name: "Valuation", caption: `Project NPV over ${R.life} years at ${ctx.cfg.wacc} % (capex ${f0(R.capex / 1e6)} M$, fixed O&M ${f1(R.fom / 1e6)} M$/yr), each scenario's hedged margin held for the life. The S-curve is the cumulative probability.`, charts: [
          { type: "line", title: "NPV distribution (S-curve)", xLabel: "NPV, M$", yLabel: "Cumulative probability", series: [{ name: "P(NPV ≤ x)", x: n, y: n.map((_, i) => (i + 1) / n.length), slot: 2, step: true }], vlines: [{ x: 0, label: "break-even" }], yMin: 0, yMax: 1, tipFormat: f2 }] });
      }
      return tabs;
    },
    explain: (ctx, R) => {
      if (R.error) return errExplain(R);
      const avg = R.scen.map(s => s.lw), m = R.scen.map(s => s.margin), h = R.scen.map(s => s.hedged);
      const sd = a => Math.sqrt(P.mean(a.map(v => (v - P.mean(a)) ** 2)));
      const nm = R.tech ? ({ solar: "solar farm", wind: "wind farm", bess: "battery", ccgt: "gas CCGT" }[R.tech.id] || R.tech.name) : R.sys.units[R.ui].name;
      return {
        what: `<p>Across ${R.scen.length} scenarios the annual price has a median of <b>${f1(P.quantile(avg, 0.5))} $/MWh</b>, with a P10–P90 range of ${f1(P.quantile(avg, 0.1))}–${f1(P.quantile(avg, 0.9))}. The ${nm} earns ${f1(P.mean(m) / 1e6)} M$/yr on average. Hedging ${ctx.cfg.hedge} % cuts the standard deviation from ${f1(sd(m) / 1e6)} to ${f1(sd(h) / 1e6)} M$.${R.tech ? ` NPV is positive in ${(100 * R.scen.filter(s => s.npv > 0).length / R.scen.length).toFixed(0)} % of scenarios.` : ""}</p>`,
        concept: "<p><b>Stochastic price forecasting</b> runs the market model many times with sampled fuel prices, carbon, demand, hydrology and weather. The result is a distribution of prices, not a single forecast. A portfolio is judged by its expected margin and its tail: <b>VaR</b> is the loss from the mean at the 5th percentile, <b>CVaR</b> the average loss beyond it. A fixed-price swap pays (strike − spot) × volume. It offsets spot exposure, but leaves volume risk when output and prices move together.</p>",
        tries: [
          ["Value a 200 MW battery", t => { ctx.cfg.asset = "bess"; ctx.cfg.assetMW = 200; t.refreshSettings(); t.rerun(); }],
          ["Volatile gas (σ 60 %)", t => { ctx.cfg.gasSigma = 60; t.refreshSettings(); t.rerun(); }],
          ["Hedge 90 %", t => { ctx.cfg.hedge = 90; t.refreshSettings(); t.rerun(); }]
        ]
      };
    }
  };

  /* ================================================================
   * 6. Gas–electric–hydrogen co-optimisation
   * ================================================================ */
  const gasel = {
    id: "gasel", title: "Gas–electric–hydrogen co-optimisation", heavy: true,
    defaults: { days: 3, cold: true, pipe: 100, field: 100, store: 100, gasPrice: 9, elz: 15, h2: 100, smr: true, co2: 30, h2store: 12 },
    settings: ctx => {
      const c = ctx.cfg;
      return field("Horizon", seg("geD", [[2, "48 h"], [3, "72 h"], [4, "96 h"]], c.days)) +
        check("geCold", c.cold, "Cold snap after day 1: non-power gas demand +60 %, wind −60 %") +
        field("Pipeline capacity", range("gePipe", 30, 200, 5, c.pipe), `${c.pipe} % of design`) +
        field("Gas field deliverability", range("geField", 40, 200, 5, c.field), `${c.field} % of design`) +
        field("Gas storage at the hub", range("geSt", 0, 300, 10, c.store), `${c.store} % of design`) +
        field("Wellhead gas price", range("geGp", 2, 30, 0.5, c.gasPrice), `${c.gasPrice.toFixed(1)} $/GJ`) +
        field("Electrolysers", range("geElz", 0, 50, 1, c.elz), `${c.elz} % of peak load`) +
        field("Hydrogen demand", range("geH2", 0, 300, 10, c.h2), `${c.h2} % of design`) +
        field("Hydrogen storage", range("geHs", 0, 48, 2, c.h2store), `${c.h2store} h of demand`) +
        check("geSmr", c.smr, "Steam methane reforming (SMR) allowed") +
        field("Carbon price", range("geCo2", 0, 200, 5, c.co2), `${c.co2} $/t`) +
        `<p class="hint">Gas network: field → hub (storage, power stations) → city (non-power demand, power stations). Gas-fired units burn heat rate × output from their node. Hydrogen comes from electrolysis (52.5 kWh/kg) or SMR (165 MJ gas/kg, 9 kg CO₂/kg).</p>`;
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSeg(el, "geD", v => { c.days = +v; rerun(); });
      bindCheck(el, "geCold", v => { c.cold = v; rerun(); });
      bindRange(el, "gePipe", v => { c.pipe = v; rerun(); }, v => `${v} % of design`);
      bindRange(el, "geField", v => { c.field = v; rerun(); }, v => `${v} % of design`);
      bindRange(el, "geSt", v => { c.store = v; rerun(); }, v => `${v} % of design`);
      bindRange(el, "geGp", v => { c.gasPrice = v; rerun(); }, v => `${v.toFixed(1)} $/GJ`);
      bindRange(el, "geElz", v => { c.elz = v; rerun(); }, v => `${v} % of peak load`);
      bindRange(el, "geH2", v => { c.h2 = v; rerun(); }, v => `${v} % of design`);
      bindRange(el, "geHs", v => { c.h2store = v; rerun(); }, v => `${v} h of demand`);
      bindCheck(el, "geSmr", v => { c.smr = v; rerun(); });
      bindRange(el, "geCo2", v => { c.co2 = v; rerun(); }, v => `${v} $/t`);
    },
    run: ctx => {
      const c = ctx.cfg, bad = noPlan(ctx.net); if (bad) return errStudy(bad);
      const sys = P.fleet(ctx.net);
      const T = 24 * c.days;
      const gasU = sys.units.map((u, i) => i).filter(i => u_is_gas(sys.units[i]));
      // design values scaled to this system
      const gasFull = gasU.reduce((a, i) => a + sys.units[i].Pmax * sys.units[i].HR / 1000, 0); // TJ/h at full output
      const peak = sys.peak;
      const npBase = Math.max(0.6 * gasFull, 0.0015 * peak);            // TJ/h non-power demand
      const h2Design = 0.02 * peak / 52.5;                              // t/h: 2 % of peak load as electrolysis-equivalent
      const cityGas = gasU.filter(i => sys.units[i].bus % 2 === 0).reduce((a, i) => a + sys.units[i].Pmax * sys.units[i].HR / 1000, 0);
      const D = {
        field: c.field / 100 * (0.3 * gasFull + (gasFull > 0 ? 1.52 : 1.85) * npBase),
        p1: c.pipe / 100 * (0.35 * gasFull + (gasFull > 0 ? 1.57 : 1.9) * npBase),
        p2: c.pipe / 100 * (1.95 * npBase + 0.5 * cityGas),
        store: c.store / 100 * 8 * npBase, storeRate: c.store / 100 * 0.45 * npBase,
        elz: c.elz / 100 * peak, h2: c.h2 / 100 * h2Design, smrCap: c.smr ? 1.2 * c.h2 / 100 * h2Design : 0
      };
      D.h2store = c.h2store * D.h2;
      const prof = P.annualProfiles({ loc: "akl", seed: 3 });
      const d0 = 190; // a winter day (southern hemisphere)
      const load = [], vre = [], np = [];
      const sol = sys.solar.reduce((a, s) => a + s.cap, 0), wnd = sys.wind.reduce((a, s) => a + s.cap, 0);
      for (let t = 0; t < T; t++) {
        const cold = c.cold && t >= 24, h = t % 24;
        load.push(peak * prof.load[d0 * 24 + t] * (cold ? 1.06 : 1));
        vre.push(sol * prof.sol[d0 * 24 + t] + wnd * prof.wnd[d0 * 24 + t] * (cold ? 0.4 : 1));
        np.push(npBase * (0.8 + 0.35 * Math.exp(-0.5 * ((h - 8) / 2.5) ** 2) + 0.3 * Math.exp(-0.5 * ((h - 19) / 2.5) ** 2)) * (cold ? 1.6 : 1));
      }
      const co = solveGasEl(sys, gasU, D, c, load, vre, np, true);
      const seqA = solveGasEl(sys, gasU, D, c, load, vre, np, false);
      let seq = null;
      if (seqA.ok) seq = gasOnly(sys, gasU, D, c, np, seqA);
      return { sys, gasU, D, co, seqA, seq, T, load, vre, np };
    },
    kpis: (ctx, R) => {
      if (R.error) return errKpi(R);
      if (!R.co.ok) return [["Co-optimisation", "–", "", ["critical", "LP " + R.co.status]]];
      const co = R.co, sq = R.seq;
      return [
        ["Total cost (co-opt)", f1(co.cost / 1e6), `M$ over ${R.T} h`],
        ["Sequential", sq ? f1((R.seqA.costNoGasShed + sq.cost) / 1e6) : "–", sq ? `M$ · +${f1((R.seqA.costNoGasShed + sq.cost - co.cost) / 1e6)} vs co-opt` : "", sq ? [sq.shed > 1 ? "critical" : "good", sq.shed > 1 ? `${f0(sq.shed)} TJ gas curtailed` : "Feasible"] : null],
        ["Gas curtailed (co-opt)", f1(co.gasShed), "TJ non-power demand", co.gasShed > 1 ? ["serious", "Gas shortfall"] : ["good", "None"]],
        ["Avg electricity price", f1(P.mean(co.elPrice)), "$/MWh"],
        ["Gas price at city", f1(P.mean(co.gasPrice.city)), `$/GJ · hub ${f1(P.mean(co.gasPrice.hub))}`],
        ["Hydrogen cost", f2(P.mean(co.h2Price)), `$/kg · electrolysis ${(100 * co.h2E / Math.max(1e-9, co.h2E + co.h2S)).toFixed(0)} %`]
      ];
    },
    tabs: (ctx, R) => {
      if (R.error) return errTabs(R);
      if (!R.co.ok) return [{ id: "m", name: "Result", html: card(`<p>The co-optimisation LP is ${R.co.status}.</p>`) }];
      const co = R.co, T = R.T, x = Array.from({ length: T }, (_, i) => i), cats = x.map(i => `D${Math.floor(i / 24) + 1} ${String(i % 24).padStart(2, "0")}`);
      const st = Object.keys(co.stack).filter(k => co.stack[k].some(v => Math.abs(v) > 0.5));
      const tab = [
        { id: "el", name: "Electricity", caption: "Co-optimised electricity dispatch. Electrolyser demand is shown below zero.", charts: [
          { type: "bar", stacked: true, title: "Generation and electrolysis", xLabel: "Hour", yLabel: "MW", categories: cats, series: FUEL_ORDER.concat(["vre", "elz", "shed"]).filter(k => st.includes(k)).map(k => ({ name: k === "elz" ? "Electrolysers" : k === "vre" ? "Wind + solar" : NAME(k), color: k === "elz" ? "#5db3c9" : k === "vre" ? COL.wind : COL[k], y: co.stack[k] })), tipFormat: f0, tipUnit: "MW" },
          { type: "line", title: "Electricity price", xLabel: "Hour", yLabel: "$/MWh", series: [{ name: "Co-optimised", x, y: co.elPrice, step: true, slot: 1 }].concat(R.seqA.ok ? [{ name: "Electricity-only (ignores gas limits)", x, y: R.seqA.elPrice, step: true, slot: 0, dash: [4, 3] }] : []), yMin: 0, tipFormat: f1 }] },
        { id: "gas", name: "Gas network", caption: "Pipeline flows against capacity, hub storage and non-power gas demand served.", charts: [
          { type: "line", title: "Gas flows", xLabel: "Hour", yLabel: "TJ/h", series: [{ name: "Field → hub", x, y: co.f1, slot: 0 }, { name: "Hub → city", x, y: co.f2, slot: 1 }, { name: "Non-power demand", x, y: R.np, slot: 7, dash: [3, 3] }], hlines: [{ y: R.D.p1, label: "field→hub cap" }, { y: R.D.p2, label: "hub→city cap" }], yMin: 0, tipFormat: f2 },
          { type: "line", title: "Gas storage and power-sector burn", xLabel: "Hour", yLabel: "TJ, TJ/h", series: [{ name: "Hub storage (TJ)", x, y: co.soc, slot: 2 }, { name: "Power burn (TJ/h)", x, y: co.burn, slot: 3 }], yMin: 0, tipFormat: f2 }] },
        { id: "pr", name: "Prices", caption: "Nodal gas prices (duals of the node balances) rise above the wellhead price when a pipeline binds; the electricity price then follows the gas price at the node of the marginal gas unit.", charts: [
          { type: "line", title: "Gas price by node", xLabel: "Hour", yLabel: "$/GJ", series: [{ name: "Field", x, y: co.gasPrice.field, slot: 0, step: true }, { name: "Hub", x, y: co.gasPrice.hub, slot: 3, step: true }, { name: "City", x, y: co.gasPrice.city, slot: 1, step: true }], yMin: 0, tipFormat: f2 },
          { type: "line", title: "Hydrogen marginal cost", xLabel: "Hour", yLabel: "$/kg", series: [{ name: "H₂", x, y: co.h2Price, slot: 5, step: true }], yMin: 0, tipFormat: f2 }] },
        { id: "h2", name: "Hydrogen", caption: "Hydrogen supply by route and storage level. Electrolysers run when electricity is cheap; SMR fills in when it is not, unless gas is short.", charts: [
          { type: "bar", stacked: true, title: "Hydrogen production", xLabel: "Hour", yLabel: "t/h", categories: cats, series: [{ name: "Electrolysis", y: co.h2e, color: "#5db3c9" }, { name: "SMR", y: co.h2s, color: "#e0a03a" }, { name: "From storage", y: co.h2w, color: "#9085e9" }], tipFormat: f2, tipUnit: "t/h" },
          { type: "line", title: "Hydrogen storage", xLabel: "Hour", yLabel: "t", series: [{ name: "Stored H₂", x, y: co.hsoc, slot: 6 }], yMin: 0, tipFormat: f1 }] },
        { id: "cmp", name: "Co-opt vs sequential", html: table("Joint optimisation against planning electricity first and checking gas afterwards", null, ["Metric", "Co-optimised", "Sequential"], [
          ["Total cost (M$)", f1(co.cost / 1e6), R.seq ? f1((R.seqA.costNoGasShed + R.seq.cost) / 1e6) : "–"],
          ["Non-power gas curtailed (TJ)", f1(co.gasShed), R.seq ? f1(R.seq.shed) : "–"],
          ["Power-sector gas burn (TJ)", f1(P.sum(co.burn)), R.seqA.ok ? f1(P.sum(R.seqA.burn)) : "–"],
          ["Unserved electricity (MWh)", f1(co.elShed), R.seqA.ok ? f1(R.seqA.elShed) : "–"],
          ["Hydrogen from electrolysis (t)", f1(co.h2E), R.seqA.ok ? f1(R.seqA.h2E) : "–"],
          ["Hydrogen from SMR (t)", f1(co.h2S), R.seqA.ok ? f1(R.seqA.h2S) : "–"],
          ["CO₂ (kt)", f1(co.co2 / 1e3), R.seqA.ok ? f1(R.seqA.co2 / 1e3) : "–"],
          ["LP size", `${co.lp.rows}×${co.lp.vars} · ${co.lp.iters} it`, R.seqA.ok ? `${R.seqA.lp.rows}×${R.seqA.lp.vars}` : "–"]
        ].map(r => `<tr>${r.map(v => `<td>${v}</td>`).join("")}</tr>`).join("")) }
      ];
      return tab;
    },
    explain: (ctx, R) => {
      if (R.error) return errExplain(R);
      if (!R.co.ok) return { what: "<p>The LP did not solve.</p>", concept: "", tries: [] };
      const co = R.co, sq = R.seq;
      const bind = co.f2.some(v => v > R.D.p2 * 0.999) || co.f1.some(v => v > R.D.p1 * 0.999);
      return {
        what: `<p>${R.gasU.length ? `${R.gasU.length} gas-fired unit(s) share the pipeline with ${f1(P.mean(R.np))} TJ/h of non-power demand.` : "This network has no gas-fired generation, so gas only feeds non-power demand and SMR."} ${bind ? "A pipeline binds, so city gas prices rise above the wellhead price and gas units downstream become more expensive." : "No pipeline binds."} ${sq ? (sq.shed > 1 ? `Planning electricity first, as if gas were unlimited, would leave <b>${f0(sq.shed)} TJ</b> of non-power gas demand unserved during the cold snap. The co-optimised plan avoids most of that by shifting to other plant and storage.` : "Planning electricity first would also have been feasible here.") : ""}</p><p>Hydrogen costs ${f2(P.mean(co.h2Price))} $/kg at the margin, and ${(100 * co.h2E / Math.max(1e-9, co.h2E + co.h2S)).toFixed(0)} % comes from electrolysis.</p>`,
        concept: "<p>Multi-commodity models (PLEXOS's power–gas–water–hydrogen co-optimisation) solve the networks together. Gas-fired units are loads on the gas network: burn = heat rate × output. Nodal gas prices are the duals of the gas balances, just as LMPs are for electricity. Electrolysers couple hydrogen to electricity; SMR couples it to gas. A sequential plan that ignores the coupling can be infeasible exactly when both systems are stressed, as in a cold, still winter week.</p>",
        tries: [
          ["Halve pipeline capacity", t => { ctx.cfg.pipe = 50; t.refreshSettings(); t.rerun(); }],
          ["Ban SMR (green hydrogen only)", t => { ctx.cfg.smr = false; t.refreshSettings(); t.rerun(); }],
          ["Triple hub gas storage", t => { ctx.cfg.store = 300; t.refreshSettings(); t.rerun(); }]
        ]
      };
    }
  };
  function u_is_gas(u) { return u.fuel === "ccgt" || u.fuel === "ocgt"; }
  // Joint LP. coupled=false relaxes the gas network (unlimited gas at the wellhead price).
  function solveGasEl(sys, gasU, D, c, load, vre, np, coupled) {
    const LP = W.PSLP.create(), T = load.length, U = sys.units;
    const BIG = 1e6;
    const sc = { co2: c.co2 };
    const node = i => (U[i].bus % 2 ? "hub" : "city");
    const v = { P: U.map(() => []), curt: [], shed: [], elz: [], s: [], f1: [], f2: [], inj: [], wd: [], soc: [], smr: [], hin: [], hw: [], hsoc: [], gshed: [], hshed: [] };
    const rows = { el: [], fld: [], hub: [], city: [], h2: [] };
    const bP = sys.bess.reduce((a, b) => a + b.cap, 0), bE = sys.bess.reduce((a, b) => a + b.energy, 0);
    const ch = [], dis = [], bs = [];
    const hydro = U.map((u, i) => i).filter(i => U[i].fuel === "hydro");
    const hydroE = hydro.reduce((a, i) => a + U[i].Pmax, 0) * 24 * 0.45;
    for (let t = 0; t < T; t++) {
      const el = [];
      U.forEach((u, i) => {
        const gas = gasU.includes(i);
        const cost = gas ? (coupled ? u.vom + c.co2 * u.efMWh : u.vom + c.co2 * u.efMWh + u.HR * c.gasPrice) : P.srmc(u, sc);
        const x = LP.addVar(cost, 0, isFinite(u.Pmax) ? u.Pmax : BIG); v.P[i].push(x); el.push([x, 1]);
      });
      const cu = LP.addVar(0, 0, vre[t]); v.curt.push(cu); el.push([cu, -1]);
      const sh = LP.addVar(10000, 0, BIG); v.shed.push(sh); el.push([sh, 1]);
      const ez = LP.addVar(0, 0, D.elz); v.elz.push(ez); el.push([ez, -1]);
      if (bP > 0) {
        const a = LP.addVar(0.1, 0, bP), b = LP.addVar(0.1, 0, bP), s = LP.addVar(0, 0, bE); ch.push(a); dis.push(b); bs.push(s); el.push([b, 1], [a, -1]);
        LP.addRow([[s, 1], [a, -0.94], [b, 1 / 0.94]].concat(t ? [[bs[t - 1], -1]] : []), "=", t ? 0 : 0.5 * bE);
      }
      rows.el.push(LP.addRow(el, "=", load[t] - vre[t]));
      // gas: field supply, pipes, storage, burn
      const s = LP.addVar(c.gasPrice * 1000, 0, coupled ? D.field : BIG); v.s.push(s);
      const f1 = LP.addVar(0.01, 0, coupled ? D.p1 : BIG), f2 = LP.addVar(0.01, 0, coupled ? D.p2 : BIG); v.f1.push(f1); v.f2.push(f2);
      const inj = LP.addVar(0.02, 0, coupled ? D.storeRate : 0), wd = LP.addVar(0.02, 0, coupled ? D.storeRate : 0), so = LP.addVar(0, 0, coupled ? D.store : 0);
      v.inj.push(inj); v.wd.push(wd); v.soc.push(so);
      LP.addRow([[so, 1], [inj, -1], [wd, 1]].concat(t ? [[v.soc[t - 1], -1]] : []), "=", t ? 0 : (coupled ? 0.6 * D.store : 0));
      const gsh = LP.addVar(100 * 1000, 0, np[t]); v.gshed.push(gsh);
      const smr = LP.addVar(0, 0, D.smrCap); v.smr.push(smr);
      rows.fld.push(LP.addRow([[s, 1], [f1, -1]], "=", 0));
      // in the electricity-only (sequential) plan gas burn is bought at the wellhead price and kept off the gas network
      const hub = [[f1, 1], [f2, -1], [wd, 1], [inj, -1]].concat(coupled ? [[smr, -0.165]] : []);
      const city = [[f2, 1], [gsh, 1]];
      if (coupled) gasU.forEach(i => { (node(i) === "hub" ? hub : city).push([v.P[i][t], -U[i].HR / 1000]); });
      rows.hub.push(LP.addRow(hub, "=", 0));
      rows.city.push(LP.addRow(city, "=", np[t]));
      // hydrogen
      const hin = LP.addVar(0.01, 0, D.h2), hw = LP.addVar(0.01, 0, D.h2 * 2), hs = LP.addVar(0, 0, D.h2store), hsh = LP.addVar(10 * 1000, 0, D.h2);
      v.hin.push(hin); v.hw.push(hw); v.hsoc.push(hs); v.hshed.push(hsh);
      LP.addRow([[hs, 1], [hin, -1], [hw, 1]].concat(t ? [[v.hsoc[t - 1], -1]] : []), "=", t ? 0 : 0.5 * D.h2store);
      rows.h2.push(LP.addRow([[ez, 1 / 52.5], [smr, 1], [hw, 1], [hin, -1], [hsh, 1]], "=", D.h2));
    }
    // carbon of SMR
    v.smr.forEach(x => LP.setCost(x, c.co2 * 9 + (coupled ? 0 : 0.165 * c.gasPrice * 1000)));
    // end-of-horizon storage at least as full as at the start
    if (D.store > 0 && coupled) LP.addRow([[v.soc[T - 1], 1]], ">=", 0.6 * D.store * 0.9);
    if (D.h2store > 0) LP.addRow([[v.hsoc[T - 1], 1]], ">=", 0.5 * D.h2store * 0.9);
    if (bP > 0) LP.addRow([[bs[T - 1], 1]], ">=", 0.45 * bE);
    // daily hydro budgets
    if (hydro.length) for (let d = 0; d < T / 24; d++) LP.addRow(hydro.flatMap(i => Array.from({ length: 24 }, (_, h) => [v.P[i][d * 24 + h], 1])), "<=", hydroE);
    const r = LP.solve({ maxIter: 3e5 });
    if (r.status !== "optimal") return { ok: false, status: r.status };
    const x = r.x, du = r.duals;
    const stack = {};
    const add = (k, t, val) => { (stack[k] = stack[k] || new Array(T).fill(0))[t] += val; };
    let co2 = 0, elShed = 0, gasShed = 0, h2E = 0, h2S = 0;
    const burn = new Array(T).fill(0), burnHub = new Array(T).fill(0);
    for (let t = 0; t < T; t++) {
      U.forEach((u, i) => { const p = x[v.P[i][t]]; add(u.fuel, t, p); co2 += p * u.efMWh; if (gasU.includes(i)) { burn[t] += p * u.HR / 1000; if (node(i) === "hub") burnHub[t] += p * u.HR / 1000; } });
      add("vre", t, vre[t] - x[v.curt[t]]);
      if (bP > 0) add("bess", t, x[dis[t]] - x[ch[t]]);
      add("elz", t, -x[v.elz[t]]); add("shed", t, x[v.shed[t]]);
      elShed += x[v.shed[t]]; gasShed += x[v.gshed[t]]; h2E += x[v.elz[t]] / 52.5; h2S += x[v.smr[t]]; co2 += x[v.smr[t]] * 9;
    }
    const costNoGasShed = r.obj - gasShed * 100 * 1000;
    return {
      ok: true, cost: r.obj, costNoGasShed, stack, burn, burnHub,
      f1: v.f1.map(i => x[i]), f2: v.f2.map(i => x[i]), soc: v.soc.map(i => x[i]),
      h2e: v.elz.map(i => x[i] / 52.5), h2s: v.smr.map(i => x[i]), h2w: v.hw.map((i, t) => Math.max(0, x[i] - x[v.hin[t]])), hsoc: v.hsoc.map(i => x[i]),
      elPrice: rows.el.map(i => du[i]), gasPrice: { field: rows.fld.map(i => du[i] / 1000), hub: rows.hub.map(i => du[i] / 1000), city: rows.city.map(i => du[i] / 1000) },
      h2Price: rows.h2.map(i => du[i] / 1000), co2, elShed, gasShed, h2E, h2S, lp: { rows: LP.nRows, vars: LP.nVars, iters: r.iters }
    };
  }
  // Sequential check: gas network with power burn and SMR fixed from the electricity-only plan
  function gasOnly(sys, gasU, D, c, np, plan) {
    const LP = W.PSLP.create(), T = np.length;
    const soc = [], shedTot = [];
    for (let t = 0; t < T; t++) {
      const s = LP.addVar(c.gasPrice * 1000, 0, D.field), f1 = LP.addVar(0.01, 0, D.p1), f2 = LP.addVar(0.01, 0, D.p2);
      const inj = LP.addVar(0.02, 0, D.storeRate), wd = LP.addVar(0.02, 0, D.storeRate), so = LP.addVar(0, 0, D.store);
      soc.push(so);
      LP.addRow([[so, 1], [inj, -1], [wd, 1]].concat(t ? [[soc[t - 1], -1]] : []), "=", t ? 0 : 0.6 * D.store);
      const gsh = LP.addVar(100 * 1000, 0, 1e6); shedTot.push(gsh);
      LP.addRow([[s, 1], [f1, -1]], "=", 0);
      // burn at each node from the electricity-only plan
      let burnHub = plan.burnHub[t], burnCity = plan.burn[t] - plan.burnHub[t];
      const tot = plan.burn[t];
      LP.addRow([[f1, 1], [f2, -1], [wd, 1], [inj, -1]], "=", burnHub + 0.165 * plan.h2s[t]);
      LP.addRow([[f2, 1], [gsh, 1]], "=", np[t] + burnCity);
    }
    if (D.store > 0) LP.addRow([[soc[T - 1], 1]], ">=", 0.6 * D.store * 0.9);
    const r = LP.solve({ maxIter: 2e5 });
    if (r.status !== "optimal") return { shed: NaN, cost: NaN };
    const shed = shedTot.reduce((a, i) => a + r.x[i], 0);
    return { shed, cost: shed * 100 * 1000 };   // penalty for curtailed non-power gas; fuel is already in the electricity plan
  }

  Object.assign(W.PSStudies, { capexp, prodcost, pasa, market, risk, gasel });
  W.PSPlanUI = { field, seg, range, check, table, card, bindSeg, bindRange, bindCheck, bindSel, opt, f0, f1, f2, csv, errStudy, errKpi, errTabs, errExplain };
})(window);
