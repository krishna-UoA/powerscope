/* PowerScope PSS(R)E compatibility engine (PSPSSE)
 * - Linear sensitivities (PTDF, LODF, OTDF) and transfer capability (FCITC / TTC / ATC), DC and AC
 * - PSS(R)E RAW (v33, reads v29-v35) export / import, GENCLS .dyr export
 */
(function (W) {
  "use strict";

  /* ======================= sensitivities ======================= */
  function sens(net) {
    const S = W.PSDispatch && W.PSDispatch.sensitivities ? W.PSDispatch.sensitivities(net) : null;
    if (!S) return null;
    // map: branch index -> row index in S.P / S.L
    const row = new Map(S.lines.map((k, i) => [k, i]));
    return Object.assign(S, { row });
  }

  // two-way partition by the Fiedler vector of the DC Laplacian (spectral bisection)
  function autoAreas(net) {
    const n = net.buses.length, ix = new Map(net.buses.map((b, i) => [b.id, i]));
    const Lm = Array.from({ length: n }, () => new Float64Array(n));
    net.branches.forEach(br => {
      if (br.on === false) return;
      const a = ix.get(br.f), b = ix.get(br.t), y = 1 / Math.max(1e-4, Math.abs(br.x));
      Lm[a][a] += y; Lm[b][b] += y; Lm[a][b] -= y; Lm[b][a] -= y;
    });
    // power iteration on (cI - L) deflated by the constant vector
    let c = 0; for (let i = 0; i < n; i++) c = Math.max(c, 2 * Lm[i][i]);
    let v = Float64Array.from({ length: n }, (_, i) => Math.sin(1.7 * i + 0.3));
    for (let it = 0; it < 600; it++) {
      let m = 0; for (let i = 0; i < n; i++) m += v[i]; m /= n;
      for (let i = 0; i < n; i++) v[i] -= m;
      const w = new Float64Array(n);
      for (let i = 0; i < n; i++) { let s = c * v[i]; for (let j = 0; j < n; j++) s -= Lm[i][j] * v[j]; w[i] = s; }
      let nr = 0; for (let i = 0; i < n; i++) nr += w[i] * w[i]; nr = Math.sqrt(nr) || 1;
      for (let i = 0; i < n; i++) v[i] = w[i] / nr;
    }
    const med = Array.from(v).sort((a, b) => a - b)[Math.floor(n / 2)];
    const area = Array.from(v, x => (x >= med ? 1 : 0));
    // make sure each side keeps a connected majority: area with more generation becomes the source (1)
    const gen = [0, 0];
    net.gens.forEach(g => { if (g.on !== false) gen[area[ix.get(g.bus)]] += g.Pmax < 9e3 ? g.Pmax : g.Pg; });
    const load = [0, 0]; net.buses.forEach((b, i) => load[area[i]] += b.Pd);
    if (gen[0] - load[0] > gen[1] - load[1]) for (let i = 0; i < n; i++) area[i] = 1 - area[i];
    return area;
  }

  function presetAreas(net) {
    if (net.nz && net.nz.NI) { const ni = new Set(net.nz.SI); return net.buses.map(b => ni.has(b.id) ? 1 : 0); }
    return autoAreas(net);
  }

  function branchRates(net, pf) {
    return net.branches.map((br, k) => br.rate > 0 ? br.rate : Math.max(1.35 * ((pf && pf.branches[k] && pf.branches[k].Smax) || 0), 10));
  }

  // Transfer participation vectors: source by generator headroom, sink by load
  function participation(net, srcSet, snkSet) {
    const n = net.buses.length, ix = new Map(net.buses.map((b, i) => [b.id, i]));
    const ws = new Float64Array(n), wk = new Float64Array(n);
    net.gens.forEach(g => {
      if (g.on === false || g.kind === "condenser") return;
      const i = ix.get(g.bus); if (!srcSet.has(i)) return;
      const head = Math.max(0, (g.Pmax < 9e3 ? g.Pmax : g.Pg + 1000) - g.Pg);
      ws[i] += head;
    });
    net.buses.forEach((b, i) => { if (snkSet.has(i)) wk[i] += Math.max(0, b.Pd); });
    const s1 = ws.reduce((a, b) => a + b, 0), s2 = wk.reduce((a, b) => a + b, 0);
    if (s1 <= 0) srcSet.forEach(i => ws[i] = 1);
    if (s2 <= 0) snkSet.forEach(i => wk[i] = 1);
    const t1 = ws.reduce((a, b) => a + b, 0), t2 = wk.reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) { ws[i] /= t1 || 1; wk[i] /= t2 || 1; }
    const head = net.gens.reduce((a, g) => a + (g.on !== false && g.kind !== "condenser" && srcSet.has(ix.get(g.bus)) ? Math.max(0, (g.Pmax < 9e3 ? g.Pmax : g.Pg + 1000) - g.Pg) : 0), 0);
    return { ws, wk, headroom: head };
  }

  // DC first-contingency incremental transfer capability (MUST-style)
  function fcitc(net, pf, S, srcSet, snkSet, o) {
    o = Object.assign({ emerg: 1.2, n1: true, cutoff: 0.03, skipBase: true }, o || {});
    const P = participation(net, srcSet, snkSet);
    const rate = branchRates(net, pf);
    const nL = S.lines.length;
    const tdf = S.lines.map((k, l) => { let s = 0; const r = S.P[l]; for (let b = 0; b < r.length; b++) s += r[b] * (P.ws[b] - P.wk[b]); return s; });
    const f0 = S.lines.map(k => pf.branches[k].on ? pf.branches[k].Pf : 0);
    const lim = [], pre_viol = [];
    const push = (l, c, d, pre) => {
      if (Math.abs(d) < o.cutoff) return;
      const k = S.lines[l], R = c < 0 ? rate[k] : rate[k] * o.emerg;
      const dT = d > 0 ? (R - pre) / d : (-R - pre) / d;
      const viol = Math.abs(pre) > R;
      if (viol && o.skipBase) { pre_viol.push({ l, k, c, cont: c < 0 ? -1 : S.lines[c], dfax: d, pre, rate: R }); return; }
      lim.push({ l, k, c, cont: c < 0 ? -1 : S.lines[c], dfax: d, pre, rate: R, dT, viol });
    };
    for (let l = 0; l < nL; l++) push(l, -1, tdf[l], f0[l]);
    if (o.n1) for (let c = 0; c < nL; c++) {
      const br = net.branches[S.lines[c]];
      for (let l = 0; l < nL; l++) {
        if (l === c) continue;
        const L = S.L[l][c];
        if (!isFinite(L)) continue;           // islanding contingency
        const d = tdf[l] + L * tdf[c], pre = f0[l] + L * f0[c];
        push(l, c, d, pre);
      }
    }
    lim.sort((a, b) => a.dT - b.dT);
    const island = o.n1 ? S.lines.filter((k, c) => S.L.some((r, l) => l !== c && !isFinite(r[c]))).length : 0;
    let tie = 0; const area = new Map(); srcSet.forEach(i => area.set(i, 1)); snkSet.forEach(i => area.set(i, 0));
    const ix = new Map(net.buses.map((b, i) => [b.id, i]));
    net.branches.forEach((br, k) => {
      const a = ix.get(br.f), b = ix.get(br.t);
      if (!pf.branches[k].on) return;
      if (area.get(a) === 1 && area.get(b) === 0) tie += pf.branches[k].Pf;
      else if (area.get(a) === 0 && area.get(b) === 1) tie -= pf.branches[k].Pf;
    });
    const fc = lim.length ? Math.min(lim[0].dT, P.headroom) : P.headroom;
    return { lim, preViol: pre_viol, fcitc: fc, headLimited: !lim.length || P.headroom < lim[0].dT, headroom: P.headroom, tdf, f0, rate, tie, part: P, islandOutages: island };
  }

  // AC transfer: shift source generation up and sink load up in steps until a violation
  function acTransfer(net0, srcSet, snkSet, o) {
    o = Object.assign({ maxMW: 1000, steps: 16, vmin: 0.92, vmax: 1.1, outage: -1, loadLimit: 100, enforceQ: true }, o || {});
    const P = participation(net0, srcSet, snkSet);
    const ix = new Map(net0.buses.map((b, i) => [b.id, i]));
    const pts = [];
    let firstViol = null, lastOK = 0;
    const rate0 = branchRates(net0, W.PSPowerFlow.runPowerFlow(net0, { loadScale: 1, genScale: 1 }));
    let init = null;
    const solveAt = dT => {
      const net = JSON.parse(JSON.stringify(net0));
      if (o.outage >= 0) net.branches[o.outage].on = false;
      // generation share per generator ∝ headroom within its bus share
      const busGen = new Map();
      net.gens.forEach(g => { if (g.on === false || g.kind === "condenser") return; const i = ix.get(g.bus); if (!srcSet.has(i)) return; const h = Math.max(0, (g.Pmax < 9e3 ? g.Pmax : g.Pg + 1000) - g.Pg); busGen.set(i, (busGen.get(i) || 0) + h); });
      net.gens.forEach(g => {
        if (g.on === false || g.kind === "condenser") return;
        const i = ix.get(g.bus); if (!srcSet.has(i)) return;
        if (net.buses[i].type === "slack") return;
        const h = Math.max(0, (g.Pmax < 9e3 ? g.Pmax : g.Pg + 1000) - g.Pg), tot = busGen.get(i) || 1;
        g.Pg += dT * P.ws[i] * (h / tot);
      });
      net.buses.forEach((b, i) => {
        if (!snkSet.has(i)) return;
        const add = dT * P.wk[i];
        const pfq = b.Pd > 0 ? b.Qd / b.Pd : 0.2;
        b.Pd += add; b.Qd += add * pfq;
      });
      let pf;
      try { pf = W.PSPowerFlow.runPowerFlow(net, { loadScale: 1, genScale: 1, enforceQ: o.enforceQ, init }); } catch (e) { pf = { converged: false }; }
      return { net, pf };
    };
    for (let s = 0; s <= o.steps; s++) {
      let dT = o.maxMW * s / o.steps;
      let { net, pf } = solveAt(dT);
      if (!pf.converged) {
        // bisect towards the last converged point to locate the nose of the PV curve
        let lo = pts.length ? pts[pts.length - 1].dT : 0, hi = dT, best = null;
        for (let k = 0; k < 7 && s > 0; k++) {
          const mid = 0.5 * (lo + hi), r = solveAt(mid);
          if (r.pf.converged) { lo = mid; best = { dT: mid, net: r.net, pf: r.pf }; } else hi = mid;
        }
        if (best) { dT = best.dT; net = best.net; pf = best.pf; }
        else { pts.push({ dT, converged: false }); if (!firstViol) firstViol = { dT, why: "Power flow does not converge (voltage collapse)", base: s === 0 }; break; }
      }
      init = pf.buses;
      let vmin = 9, vmax = 0, vminBus = -1, worst = 0, worstK = -1;
      pf.buses.forEach((b, i) => { if (!b.live || net.buses[i].type !== "PQ") return; if (b.Vm < vmin) { vmin = b.Vm; vminBus = i; } vmax = Math.max(vmax, b.Vm); });
      if (vminBus < 0) { vmin = 1; vmax = 1; }
      pf.branches.forEach((br, k) => { if (!br.on) return; const ld = 100 * (br.Smax || 0) / rate0[k]; if (ld > worst) { worst = ld; worstK = k; } });
      const slack = pf.gens.reduce((a, g, i) => a + (net.buses[ix.get(net.gens[i].bus)].type === "slack" && g.on ? g.P : 0), 0);
      pts.push({ dT, converged: true, vmin, vmax, vminBus, worst, worstK, loss: pf.totals.loss, slack });
      const v = worst > o.loadLimit ? `thermal: ${worst.toFixed(0)} % on branch ${net.branches[worstK].f}–${net.branches[worstK].t}` : vmin < o.vmin ? `low voltage ${vmin.toFixed(3)} pu at ${net.buses[vminBus].name}` : vmax > o.vmax ? `high voltage ${vmax.toFixed(3)} pu` : null;
      if (v && !firstViol) { firstViol = { dT, why: v, k: worst > o.loadLimit ? worstK : -1, base: s === 0 }; }
      if (!v) lastOK = dT;
      if (dT < o.maxMW * s / o.steps - 1e-9) { if (!firstViol) firstViol = { dT, why: "Voltage collapse (nose of the PV curve)" }; break; }
      if (firstViol && s > 0 && pts.length > 2 && dT > firstViol.dT + 2 * o.maxMW / o.steps) break;
    }
    // refine first violation by linear interpolation of the monitored quantity
    let limit = lastOK;
    if (firstViol) {
      const j = pts.findIndex(p => p.dT === firstViol.dT), a = pts[j - 1], b = pts[j];
      if (a && b && b.converged && a.converged) {
        if (/thermal/.test(firstViol.why)) limit = a.dT + (b.dT - a.dT) * Math.max(0, Math.min(1, (o.loadLimit - a.worst) / Math.max(1e-6, b.worst - a.worst)));
        else if (/low voltage/.test(firstViol.why)) limit = a.dT + (b.dT - a.dT) * Math.max(0, Math.min(1, (a.vmin - o.vmin) / Math.max(1e-6, a.vmin - b.vmin)));
        else limit = a.dT;
      } else if (a) limit = a.dT;
    } else limit = o.maxMW;
    return { pts, firstViol, limit, headroom: P.headroom };
  }

  /* ======================= PSS(R)E RAW ======================= */
  const q = (s, n) => "'" + String(s == null ? "" : s).replace(/'/g, "").slice(0, n).padEnd(n) + "'";
  const f = (x, d = 4) => (Number.isFinite(+x) ? (+x).toFixed(d) : "0.0000");
  const ID_OF = { solar: "S", wind: "W", bess: "B", vsc: "V" };

  function exportRaw(net, o) {
    o = Object.assign({ pf: null, title1: "", title2: "" }, o || {});
    const pf = o.pf;
    const minId = Math.min(...net.buses.map(b => b.id));
    const off = minId < 1 ? 1 - minId : 0;            // PSS(R)E bus numbers start at 1
    if (off) {
      net = JSON.parse(JSON.stringify(net));
      net.buses.forEach(b => { b._orig = b.id; b.id += off; });
      net.branches.forEach(b => { b.f += off; b.t += off; });
      net.gens.forEach(g => g.bus += off);
      (net.res || []).forEach(r => r.bus += off);
    }
    const ix = new Map(net.buses.map((b, i) => [b.id, i]));
    const area = net.nz ? net.buses.map(b => net.nz.SI.includes(b.id) ? 2 : 1) : net.buses.map(() => 1);
    const ide = b => b.type === "slack" ? 3 : b.type === "PV" ? 2 : 1;
    const L = [];
    L.push(` 0, ${f(net.baseMVA, 2)}, 33, 0, 1, ${f(net.f || 60, 2)}     / PSS(R)E-33 RAW created by PowerScope ${new Date().toISOString().slice(0, 10)}`);
    L.push((o.title1 || net.title || net.name || "PowerScope case").slice(0, 60));
    L.push((o.title2 || ("Source: " + (net.source || "PowerScope"))).slice(0, 60));
    net.buses.forEach((b, i) => {
      const V = pf && pf.buses[i] && pf.buses[i].live ? pf.buses[i] : { Vm: b.Vm || 1, Va: b.Va || 0 };
      L.push(`${String(b.id).padStart(6)},${q(b.name, 12)},${f(b.kv || 1, 4)},${ide(b)},${String(area[i]).padStart(4)},   1,   1,${f(V.Vm, 7)},${f(V.Va, 5)},1.10000,0.90000,1.10000,0.90000   / x=${Math.round(b.x || 0)} y=${Math.round(b.y || 0)}${b._orig != null ? " orig=" + b._orig : ""}`);
    });
    L.push("0 / END OF BUS DATA, BEGIN LOAD DATA");
    net.buses.forEach(b => { if (b.Pd || b.Qd) L.push(`${String(b.id).padStart(6)},'1 ',1,${String(area[ix.get(b.id)]).padStart(4)},   1,${f(b.Pd, 5)},${f(b.Qd, 5)},0.000,0.000,0.000,0.000,   1,1,0`); });
    L.push("0 / END OF LOAD DATA, BEGIN FIXED SHUNT DATA");
    net.buses.forEach(b => { if (b.Gs || b.Bs) L.push(`${String(b.id).padStart(6)},'1 ',1,${f(b.Gs || 0, 5)},${f(b.Bs || 0, 5)}`); });
    L.push("0 / END OF FIXED SHUNT DATA, BEGIN GENERATOR DATA");
    const cnt = new Map();
    const gid = bus => { const n = (cnt.get(bus) || 0) + 1; cnt.set(bus, n); return String(n); };
    net.gens.forEach((g, k) => {
      const P = pf && pf.gens[k] ? pf.gens[k] : null;
      const pg = P && P.on ? P.P : g.Pg, qg = P && P.on ? P.Q : 0;
      const xs = g.xdpp || g.xdp || 0.25;
      L.push(`${String(g.bus).padStart(6)},'${gid(g.bus)} ',${f(pg, 5)},${f(qg, 5)},${f(g.Qmax, 3)},${f(g.Qmin, 3)},${f(g.Vg || 1, 7)},     0,${f(g.mbase || net.baseMVA, 2)},0.00000,${f(xs, 5)},0.00000,0.00000,1.00000,${g.on === false ? 0 : 1},100.0,${f(Math.min(g.Pmax || 9999, 9999), 3)},${f(g.kind === "thermal" ? 0 : (g.Pmin || 0), 3)},   1,1.0000,   0,1.0000,   0,1.0000,   0,1.0000,0,1.0000   / ${(g.name || "").replace(/\//g, "-")} | kind=${g.kind || "thermal"}${g.H ? " H=" + g.H : ""}`);
    });
    (net.res || []).forEach(r => {
      L.push(`${String(r.bus).padStart(6)},'${ID_OF[r.kind] || "R"}${r.id % 10}',${f(r.P || 0, 5)},${f(r.Q || 0, 5)},${f(r.Q || 0, 5)},${f(r.Q || 0, 5)},1.00000,     0,${f(Math.max(1, r.cap || r.cap0 || 1), 2)},0.00000,1.00000,0.00000,0.00000,1.00000,${r.on === false ? 0 : 1},100.0,${f(r.cap0 || r.cap || 0, 3)},${f(r.kind === "bess" || r.kind === "vsc" ? -(r.cap0 || r.cap || 0) : 0, 3)},   1,1.0000,   0,1.0000,   0,1.0000,   0,1.0000,${r.kind === "wind" ? 1 : 0},1.0000   / ${(r.name || "").replace(/\//g, "-")} | res=${r.kind} cap=${r.cap0 || r.cap || 0} energy=${r.energy0 || 0}`);
    });
    L.push("0 / END OF GENERATOR DATA, BEGIN BRANCH DATA");
    const ck = new Map();
    const ckt = (a, b) => { const key = Math.min(a, b) + "-" + Math.max(a, b); const n = (ck.get(key) || 0) + 1; ck.set(key, n); return String(n); };
    net.branches.forEach(br => {
      if (br.kind === "trafo") return;
      L.push(`${String(br.f).padStart(6)},${String(br.t).padStart(6)},'${ckt(br.f, br.t)} ',${f(br.r, 7)},${f(br.x, 7)},${f(br.b, 7)},${f(br.rate || 0, 2)},${f(br.rate || 0, 2)},${f(br.rate || 0, 2)},0.00000,0.00000,0.00000,0.00000,${br.on === false ? 0 : 1},1,${f(br.km || 0, 2)},   1,1.0000,   0,1.0000,   0,1.0000,   0,1.0000`);
    });
    L.push("0 / END OF BRANCH DATA, BEGIN TRANSFORMER DATA");
    net.branches.forEach(br => {
      if (br.kind !== "trafo") return;
      const a = net.buses[ix.get(br.f)], b = net.buses[ix.get(br.t)];
      L.push(`${String(br.f).padStart(6)},${String(br.t).padStart(6)},     0,'${ckt(br.f, br.t)} ',1,1,1,0.00000,${f(br.b || 0, 5)},2,${q("T" + br.f + "-" + br.t, 12)},${br.on === false ? 0 : 1},   1,1.0000,   0,1.0000,   0,1.0000,   0,1.0000,'            '`);
      L.push(`${f(br.r, 7)},${f(br.x, 7)},${f(net.baseMVA, 2)}`);
      L.push(`${f(br.ratio || 1, 7)},${f(a ? a.kv : 0, 3)},${f(br.angle || 0, 3)},${f(br.rate || 0, 2)},${f(br.rate || 0, 2)},${f(br.rate || 0, 2)},0,     0,1.10000,0.90000,1.10000,0.90000,  33,     0,0.00000,0.00000,0.00000`);
      L.push(`1.00000,${f(b ? b.kv : 0, 3)}`);
    });
    L.push("0 / END OF TRANSFORMER DATA, BEGIN AREA DATA");
    const slack = net.buses.find(b => b.type === "slack");
    if (net.nz) { L.push(`   1,${String(slack ? slack.id : 0).padStart(6)},0.000,10.000,'NORTH ISL.'`); L.push(`   2,     0,0.000,10.000,'SOUTH ISL.'`); }
    else L.push(`   1,${String(slack ? slack.id : 0).padStart(6)},0.000,10.000,${q("AREA 1", 12)}`);
    ["AREA", "TWO-TERMINAL DC", "VSC DC LINE", "IMPEDANCE CORRECTION", "MULTI-TERMINAL DC", "MULTI-SECTION LINE", "ZONE", "INTER-AREA TRANSFER", "OWNER", "FACTS DEVICE", "SWITCHED SHUNT", "GNE", "INDUCTION MACHINE"].forEach((sec, i, arr) => {
      if (sec === "ZONE") { /* zone data written below */ }
      const next = arr[i + 1];
      if (sec === "OWNER") { /* before switching to next */ }
      if (next) {
        if (sec === "MULTI-SECTION LINE") { L.push(`0 / END OF MULTI-SECTION LINE DATA, BEGIN ZONE DATA`); L.push(`   1,${q("ZONE 1", 12)}`); return; }
        if (sec === "INTER-AREA TRANSFER") { L.push(`0 / END OF INTER-AREA TRANSFER DATA, BEGIN OWNER DATA`); L.push(`   1,${q("OWNER 1", 12)}`); return; }
        L.push(`0 / END OF ${sec} DATA, BEGIN ${next} DATA`);
      } else L.push(`0 / END OF ${sec} DATA`);
    });
    L.push("Q");
    return L.join("\r\n") + "\r\n";
  }

  function exportDyr(net) {
    const L = ["/ PowerScope GENCLS (classical machine) records: IBUS 'GENCLS' ID H D", "/ H on machine MVA base; detailed models (GENROU, exciters, governors) are not exported"];
    const cnt = new Map();
    net.gens.forEach(g => {
      const n = (cnt.get(g.bus) || 0) + 1; cnt.set(g.bus, n);
      if (g.kind === "condenser" || g.kind === "grid") return;
      L.push(`${String(g.bus).padStart(6)} 'GENCLS' ${n}  ${f(g.H || 4, 3)}  ${f(g.D || 0, 3)} /`);
    });
    return L.join("\r\n") + "\r\n";
  }

  // tokeniser: comma or space separated, quotes respected, '/' comment stripped (returned separately)
  function splitRec(line) {
    let inq = false, cut = -1;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === "'" || c === '"') inq = !inq;
      else if (c === "/" && !inq) { cut = i; break; }
    }
    const body = cut >= 0 ? line.slice(0, cut) : line, comment = cut >= 0 ? line.slice(cut + 1).trim() : "";
    const tok = []; let cur = "", q = false, had = false;
    const push = () => { if (had || cur.trim().length) tok.push(cur.trim()); cur = ""; had = false; };
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === "'" || c === '"') { q = !q; had = true; continue; }
      if (!q && (c === "," || ((c === " " || c === "\t") && !body.includes(",")))) { push(); continue; }
      cur += c;
    }
    push();
    return { tok, comment };
  }
  const num = (t, d = 0) => { const v = parseFloat(t); return Number.isFinite(v) ? v : d; };

  const ORDER33 = ["bus", "load", "fixed shunt", "generator", "branch", "transformer", "area", "two-terminal dc", "vsc dc line", "impedance correction", "multi-terminal dc", "multi-section line", "zone", "inter-area transfer", "owner", "facts device", "switched shunt", "gne", "induction machine"];
  const ORDER35 = ["system-wide", "bus", "load", "fixed shunt", "generator", "branch", "system switching device", "transformer", "area", "two-terminal dc", "vsc dc line", "impedance correction", "multi-terminal dc", "multi-section line", "zone", "inter-area transfer", "owner", "facts device", "switched shunt", "gne", "induction machine", "substation"];

  function parseRaw(text, o) {
    o = o || {};
    const lines = text.replace(/\r/g, "").split("\n");
    const warn = [];
    let li = 0;
    while (li < lines.length && /^\s*@!/.test(lines[li])) li++;
    const h0 = splitRec(lines[li] || "").tok;
    const ic = num(h0[0]), sbase = num(h0[1], 100), rev = Math.round(num(h0[2], 33)) || 33, basfrq = num(h0[5], 60) || 60;
    if (ic !== 0) warn.push("IC = " + ic + " (change case) – read as a full case.");
    const title = [(lines[li + 1] || "").trim(), (lines[li + 2] || "").trim()];
    li += 3;
    const order = rev >= 34 ? ORDER35 : ORDER33;
    let si = 0, sec = order[0];
    const rec = {}; order.forEach(s => rec[s] = []);
    const extra = [];
    for (; li < lines.length; li++) {
      const raw = lines[li];
      if (/^\s*@!/.test(raw) || !raw.trim()) continue;
      const t = raw.trim();
      if (/^q\b/i.test(t) && t.length < 3) break;
      if (/^0\s*(\/|$)|^0\s*,?\s*\/|^0$/.test(t) || (/^0\s/.test(t) && /END OF/i.test(t))) {
        const m = /BEGIN\s+(.+?)\s+DATA/i.exec(t);
        if (m) {
          const name = m[1].toLowerCase().replace(/\s+/g, " ").trim();
          const k = order.indexOf(name);
          sec = k >= 0 ? name : name; si = k >= 0 ? k : si + 1;
          if (!rec[sec]) rec[sec] = [];
        } else { si++; sec = order[si] || "unknown" + si; if (!rec[sec]) rec[sec] = []; }
        continue;
      }
      if (sec === "system-wide") continue;
      if (sec === "transformer") {
        const r1 = splitRec(raw);
        const K = num(r1.tok[2]);
        const n = K ? 4 : 3;
        const block = [r1];
        for (let j = 0; j < n; j++) block.push(splitRec(lines[++li] || ""));
        rec.transformer.push(block);
        continue;
      }
      (rec[sec] = rec[sec] || []).push(splitRec(raw));
    }
    // ---- buses ----
    const buses = [], bmap = new Map();
    rec.bus.forEach(({ tok, comment }) => {
      let id = Math.round(num(tok[0])); if (!id) return;
      const IDE = Math.round(num(tok[3], 1));
      let GL = 0, BL = 0, AREA, VM, VA;
      if (rev <= 32) { GL = num(tok[4]); BL = num(tok[5]); AREA = num(tok[6], 1); VM = num(tok[8], 1); VA = num(tok[9]); }
      else { AREA = num(tok[4], 1); VM = num(tok[7], 1); VA = num(tok[8]); }
      const xy = /x=(-?\d+)\s+y=(-?\d+)/.exec(comment || "");
      const b = { id, name: (tok[1] || ("Bus " + id)).trim() || ("Bus " + id), type: IDE === 3 ? "slack" : IDE === 2 ? "PV" : "PQ", Pd: 0, Qd: 0, Gs: GL, Bs: BL, Vm: VM || 1, Va: VA || 0, kv: num(tok[2], 1) || 1, area: AREA, _ide: IDE };
      if (xy) { b.x = +xy[1]; b.y = +xy[2]; }
      const og = /orig=(-?\d+)/.exec(comment || ""); if (og) b._orig = +og[1];
      bmap.set(id, b); buses.push(b);
    });
    // ---- loads (constant power + current + admittance at nominal voltage) ----
    let zipW = false;
    rec.load.forEach(({ tok }) => {
      const b = bmap.get(Math.round(num(tok[0]))); if (!b) return;
      if (Math.round(num(tok[2], 1)) !== 1) return;
      const PL = num(tok[5]), QL = num(tok[6]), IP = num(tok[7]), IQ = num(tok[8]), YP = num(tok[9]), YQ = num(tok[10]);
      if (IP || IQ || YP || YQ) zipW = true;
      b.Pd += PL + IP + YP; b.Qd += QL + IQ - YQ;
    });
    if (zipW) warn.push("Constant-current / constant-admittance load components were converted to constant power at 1.0 pu.");
    rec["fixed shunt"].forEach(({ tok }) => {
      const b = bmap.get(Math.round(num(tok[0]))); if (!b) return;
      if (Math.round(num(tok[2], 1)) !== 1) return;
      b.Gs += num(tok[3]); b.Bs += num(tok[4]);
    });
    if ((rec["switched shunt"] || []).length) {
      rec["switched shunt"].forEach(({ tok }) => {
        const b = bmap.get(Math.round(num(tok[0]))); if (!b) return;
        const st = rev >= 35 ? num(tok[4], 1) : rev >= 34 ? num(tok[3], 1) : num(tok[3], 1);
        if (Math.round(st) === 0) return;
        const binit = rev >= 35 ? num(tok[11]) : rev >= 34 ? num(tok[10]) : rev >= 30 ? num(tok[9]) : num(tok[7]);
        b.Bs += binit;
      });
      warn.push(`${rec["switched shunt"].length} switched shunt(s) fixed at their initial susceptance BINIT.`);
    }
    // ---- generators ----
    const gens = [], res = [];
    let pqGen = 0;
    rec.generator.forEach(({ tok, comment }) => {
      const bus = Math.round(num(tok[0])), b = bmap.get(bus); if (!b) return;
      const id = (tok[1] || "1").trim();
      const PG = num(tok[2]), QG = num(tok[3]), QT = num(tok[4], 9999), QB = num(tok[5], -9999), VS = num(tok[6], 1), MB = num(tok[8], sbase), ZX = num(tok[10], 0.25), ST = Math.round(num(tok[14], 1)), PT = num(tok[16], 9999), PB = num(tok[17], 0);
      const mres = /res=(\w+)\s+cap=([\d.eE+-]+)\s+energy=([\d.eE+-]+)/.exec(comment || "");
      if (mres) {
        res.push({ id: res.length, kind: mres[1], bus, cap: +mres[2], cap0: +mres[2], energy: +mres[3], energy0: +mres[3], P: PG, Q: QG, on: ST === 1, name: (comment.split("|")[0] || "").trim() || `${mres[1]} ${bus}`, ...(mres[1] === "vsc" ? { ctrl: "gfl", conv: true } : {}) });
        return;
      }
      const nm = comment ? comment.split("|")[0].trim() : "";
      const km = /kind=(\w+)/.exec(comment || ""), hm = /H=([\d.]+)/.exec(comment || "");
      const g = { bus, Pg: PG, Vg: VS, Qmax: QT, Qmin: QB, Pmax: Math.min(PT, 9999), mbase: MB, kind: km ? km[1] : "thermal", on: ST === 1, name: nm || `G${bus}-${id}` };
      if (hm) g.H = +hm[1];
      if (ZX > 0 && ZX < 5) g.xdpp = ZX;
      if (PB > 0 && g.kind !== "thermal") g.Pmin = PB;
      if (b._ide === 1 && ST === 1) { pqGen++; b.Qd -= QG; }
      gens.push(g);
    });
    if (pqGen) warn.push(`${pqGen} generator(s) on PQ (type 1) buses: their Q output was moved into the bus load (fixed injection).`);
    // ---- branches ----
    const branches = [];
    rec.branch.forEach(({ tok }) => {
      const i = Math.round(num(tok[0])), j = Math.abs(Math.round(num(tok[1])));
      if (!bmap.has(i) || !bmap.has(j)) return;
      let R = num(tok[3]), X = num(tok[4]), B = num(tok[5]), RATE, GI, BI, GJ, BJ, ST, LEN;
      if (rev >= 34) { RATE = num(tok[7]); GI = num(tok[19]); BI = num(tok[20]); GJ = num(tok[21]); BJ = num(tok[22]); ST = num(tok[23], 1); LEN = num(tok[25]); }
      else { RATE = num(tok[6]); GI = num(tok[9]); BI = num(tok[10]); GJ = num(tok[11]); BJ = num(tok[12]); ST = num(tok[13], 1); LEN = num(tok[15]); }
      if (Math.abs(X) < 1e-6) X = 1e-4;
      if (GI || BI || GJ || BJ) { const bi = bmap.get(i), bj = bmap.get(j); bi.Gs += GI * sbase; bi.Bs += BI * sbase; bj.Gs += GJ * sbase; bj.Bs += BJ * sbase; }
      branches.push({ f: i, t: j, r: R, x: X, b: B, rate: RATE, ratio: 1, angle: 0, kind: "line", on: Math.round(ST) === 1, ...(LEN ? { km: LEN } : {}) });
    });
    // ---- transformers ----
    let n3 = 0, maxId = Math.max(0, ...buses.map(b => b.id));
    rec.transformer.forEach(block => {
      const t1 = block[0].tok, I = Math.round(num(t1[0])), J = Math.round(num(t1[1])), K = Math.round(num(t1[2]));
      const CW = Math.round(num(t1[4], 1)), CZ = Math.round(num(t1[5], 1)), CM = Math.round(num(t1[6], 1));
      const MAG1 = num(t1[7]), MAG2 = num(t1[8]), STAT = Math.round(num(t1[11], 1));
      const bi = bmap.get(I), bj = bmap.get(J), bk = K ? bmap.get(K) : null;
      if (!bi || !bj || (K && !bk)) return;
      const t2 = block[1].tok;
      const zconv = (r, x, sb) => {
        if (CZ === 1) return [r, x];
        if (CZ === 2) return [r * sbase / (sb || sbase), x * sbase / (sb || sbase)];
        // CZ=3: R is load loss in W, X is |Z| pu on winding base
        const rpu = (r / 1e6) / (sb || sbase), xpu = Math.sqrt(Math.max(0, x * x - rpu * rpu));
        return [rpu * sbase / (sb || sbase), xpu * sbase / (sb || sbase)];
      };
      const wv = (tok, bus) => {
        const w = num(tok[0], 1), nom = num(tok[1], 0);
        if (CW === 1) return w;
        if (CW === 2) return w / (bus.kv || 1);
        return w * (nom > 0 ? nom / (bus.kv || 1) : 1);
      };
      const rateOf = tok => rev >= 34 ? num(tok[3]) : num(tok[3]);
      if (!K) {
        const [r, x] = zconv(num(t2[0]), num(t2[1]), num(t2[2], sbase));
        const w1 = wv(block[2].tok, bi), w2 = wv(block[3].tok, bj);
        const ang = num(block[2].tok[2]);
        if (MAG1 && CM === 1) bi.Gs += MAG1 * sbase;
        branches.push({ f: I, t: J, r, x: Math.abs(x) < 1e-6 ? 1e-4 : x, b: CM === 1 ? MAG2 : 0, rate: rateOf(block[2].tok), ratio: w1 / (w2 || 1), angle: ang, kind: "trafo", on: STAT === 1 });
      } else {
        // three-winding: star equivalent with a fictitious star-point bus
        n3++;
        const [r12, x12] = zconv(num(t2[0]), num(t2[1]), num(t2[2], sbase));
        const [r23, x23] = zconv(num(t2[3]), num(t2[4]), num(t2[5], sbase));
        const [r31, x31] = zconv(num(t2[6]), num(t2[7]), num(t2[8], sbase));
        const z = [(r12 + r31 - r23) / 2, (x12 + x31 - x23) / 2, (r12 + r23 - r31) / 2, (x12 + x23 - x31) / 2, (r23 + r31 - r12) / 2, (x23 + x31 - x12) / 2];
        const star = { id: ++maxId, name: `Star ${I}-${J}-${K}`, type: "PQ", Pd: 0, Qd: 0, Gs: 0, Bs: 0, Vm: 1, Va: 0, kv: bi.kv, area: bi.area };
        bmap.set(star.id, star); buses.push(star);
        const ws = [wv(block[2].tok, bi), wv(block[3].tok, bj), wv(block[4].tok, bk)];
        const st = [1, 2, 3].map(w => STAT === 1 || (STAT === 2 && w !== 2) || (STAT === 3 && w !== 3) || (STAT === 4 && w !== 1));
        [[I, z[0], z[1], ws[0], num(block[2].tok[2]), rateOf(block[2].tok), st[0]], [J, z[2], z[3], ws[1], num(block[3].tok[2]), rateOf(block[3].tok), st[1]], [K, z[4], z[5], ws[2], num(block[4].tok[2]), rateOf(block[4].tok), st[2]]].forEach(([bus, r, x, w, ang, rate, on]) => {
          branches.push({ f: bus, t: star.id, r, x: Math.abs(x) < 1e-6 ? 1e-4 : x, b: 0, rate, ratio: w, angle: ang, kind: "trafo", on: STAT !== 0 && on });
        });
      }
    });
    if (n3) warn.push(`${n3} three-winding transformer(s) converted to star equivalents (one star-point bus each).`);
    ["two-terminal dc", "vsc dc line", "multi-terminal dc", "facts device", "induction machine", "gne"].forEach(s => { if ((rec[s] || []).length) warn.push(`${rec[s].length} ${s.toUpperCase()} record(s) not modelled and skipped.`); });
    // ---- tidy up ----
    const iso = buses.filter(b => b._ide === 4);
    if (iso.length) {
      const dead = new Set(iso.map(b => b.id));
      warn.push(`${iso.length} isolated bus(es) (type 4) removed.`);
      for (let i = buses.length - 1; i >= 0; i--) if (dead.has(buses[i].id)) buses.splice(i, 1);
      for (let i = branches.length - 1; i >= 0; i--) if (dead.has(branches[i].f) || dead.has(branches[i].t)) branches.splice(i, 1);
      for (let i = gens.length - 1; i >= 0; i--) if (dead.has(gens[i].bus)) gens.splice(i, 1);
    }
    // electrical islands (in-service branches): exactly one swing bus per island that has generation
    const isl = new Map(); let nIsl = 0;
    const adj = new Map(buses.map(b => [b.id, []]));
    branches.forEach(br => { if (br.on) { adj.get(br.f).push(br.t); adj.get(br.t).push(br.f); } });
    buses.forEach(b => { if (isl.has(b.id)) return; const st = [b.id]; isl.set(b.id, nIsl); while (st.length) { const x = st.pop(); for (const y of adj.get(x)) if (!isl.has(y)) { isl.set(y, nIsl); st.push(y); } } nIsl++; });
    let demoted = 0, promoted = 0;
    for (let k = 0; k < nIsl; k++) {
      const sl = buses.filter(b => isl.get(b.id) === k && b.type === "slack");
      sl.slice(1).forEach(b => { b.type = "PV"; demoted++; });
      if (!sl.length) {
        const g = gens.filter(g => g.on && isl.get(g.bus) === k).sort((a, b) => b.Pmax - a.Pmax)[0];
        if (g) { bmap.get(g.bus).type = "slack"; promoted++; warn.push(`Island without a swing bus: ${bmap.get(g.bus).name} (largest generator) made its slack.`); }
      }
    }
    if (demoted) warn.push(`${demoted} extra swing bus(es) in the same island became PV buses.`);
    if (nIsl > 1) warn.push(`${nIsl} electrical islands.`);
    buses.forEach(b => {
      if (b.type === "PV" && !gens.some(g => g.bus === b.id && g.on)) b.type = "PQ";
      const sl = b.type === "slack"; if (sl) { const g = gens.find(g => g.bus === b.id); if (g) b.Vm = g.Vg; }
      delete b._ide;
    });
    if (buses.length && buses.every(b => b._orig != null)) {
      const m = new Map(buses.map(b => [b.id, b._orig]));
      buses.forEach(b => b.id = b._orig);
      branches.forEach(br => { br.f = m.get(br.f); br.t = m.get(br.t); });
      gens.forEach(g => g.bus = m.get(g.bus)); res.forEach(r => r.bus = m.get(r.bus));
    }
    buses.forEach(b => delete b._orig);
    if (!buses.some(b => b.x != null)) layout(buses, branches);
    else buses.forEach((b, i) => { if (b.x == null) { b.x = 100 + 40 * (i % 20); b.y = 700; } });
    if (buses.length > 300) warn.push(`${buses.length} buses: PowerScope's dense solvers are designed for networks up to a few hundred buses; studies may be slow.`);
    const net = {
      id: "custom", name: "Imported RAW", title: (o.fileName || title[0] || "Imported PSS®E case").slice(0, 80), baseMVA: sbase, f: Math.round(basfrq) === 50 ? 50 : 60,
      source: `PSS®E RAW v${rev} import${o.fileName ? " · " + o.fileName : ""}`, tags: ["Imported"], level: "Imported", blurb: title.filter(Boolean).join(" · "),
      buses, branches, gens, kmPerPx: 0.5, notes: "Imported from a PSS®E RAW file."
    };
    if (res.length) net.res = res;
    return { net, warn, rev, title, counts: { bus: buses.length, load: rec.load.length, shunt: rec["fixed shunt"].length + (rec["switched shunt"] || []).length, gen: gens.length + res.length, branch: rec.branch.length, xfmr: rec.transformer.length, xfmr3: n3, area: (rec.area || []).length } };
  }

  // Fruchterman–Reingold layout into PowerScope's diagram frame
  function layout(buses, branches) {
    const n = buses.length, ix = new Map(buses.map((b, i) => [b.id, i]));
    const r = (W.PSPlan ? W.PSPlan.rng(7) : { u: Math.random });
    const X = new Float64Array(n), Y = new Float64Array(n);
    for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; X[i] = 0.5 + 0.35 * Math.cos(a) + 0.02 * r.u(); Y[i] = 0.5 + 0.35 * Math.sin(a) + 0.02 * r.u(); }
    const E = branches.map(b => [ix.get(b.f), ix.get(b.t)]).filter(([a, b]) => a != null && b != null && a !== b);
    const k = Math.sqrt(1 / Math.max(1, n)) * 0.9;
    let temp = 0.1;
    const iters = n > 400 ? 120 : 300;
    for (let it = 0; it < iters; it++) {
      const dx = new Float64Array(n), dy = new Float64Array(n);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let ex = X[i] - X[j], ey = Y[i] - Y[j]; const d2 = ex * ex + ey * ey + 1e-9, d = Math.sqrt(d2);
        const fr = k * k / d; ex /= d; ey /= d;
        dx[i] += ex * fr; dy[i] += ey * fr; dx[j] -= ex * fr; dy[j] -= ey * fr;
      }
      E.forEach(([a, b]) => {
        let ex = X[a] - X[b], ey = Y[a] - Y[b]; const d = Math.sqrt(ex * ex + ey * ey) + 1e-9;
        const fa = d * d / k; ex /= d; ey /= d;
        dx[a] -= ex * fa; dy[a] -= ey * fa; dx[b] += ex * fa; dy[b] += ey * fa;
      });
      for (let i = 0; i < n; i++) {
        const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) + 1e-9, s = Math.min(d, temp) / d;
        X[i] += dx[i] * s; Y[i] += dy[i] * s;
      }
      temp *= 0.985;
    }
    const mnx = Math.min(...X), mxx = Math.max(...X), mny = Math.min(...Y), mxy = Math.max(...Y);
    buses.forEach((b, i) => {
      b.x = Math.round(80 + 980 * (X[i] - mnx) / Math.max(1e-9, mxx - mnx));
      b.y = Math.round(50 + 650 * (Y[i] - mny) / Math.max(1e-9, mxy - mny));
    });
  }

  W.PSPSSE = { sens, autoAreas, presetAreas, branchRates, participation, fcitc, acTransfer, exportRaw, exportDyr, parseRaw, splitRec, layout };
})(typeof window !== "undefined" ? window : globalThis);
