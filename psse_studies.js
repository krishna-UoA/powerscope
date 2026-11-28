/* PowerScope studies with PSS(R)E-style workflows:
 *  - transfer: linear sensitivities (PTDF/LODF/OTDF) and transfer capability (FCITC, TTC, ATC), DC + AC check
 *  - raw: PSS(R)E RAW v33 export / import (reads v29–v35), GENCLS .dyr export, round-trip verification */
(function (W) {
  "use strict";
  const X = W.PSPSSE, UI = W.PSPlanUI;
  const { field, seg, range, check, table, card, bindSeg, bindRange, bindCheck, bindSel, opt, f0, f1, f2, csv } = UI;
  const brName = (net, k) => { const b = net.branches[k]; return `${b.kind === "trafo" ? "T" : "L"} ${b.f}–${b.t}`; };
  const f3 = x => x != null && isFinite(x) ? x.toFixed(3) : "–";

  /* ================================================================
   * Linear sensitivities & transfer capability
   * ================================================================ */
  const transfer = {
    id: "transfer", title: "Sensitivities PTDF / LODF · transfer capability (ATC / TTC)",
    defaults: { mode: "area", flip: false, src: null, snk: null, emerg: 120, cutoff: 3, n1: true, skipBase: true, trm: 5, cbm: 0, mon: -1, out: -1, ac: true, vmin: 0.92 },
    settings: ctx => {
      const c = ctx.cfg, net = ctx.net;
      const gb = net.buses.filter(b => net.gens.some(g => g.bus === b.id && g.on !== false && g.kind !== "condenser"));
      const lb = net.buses.filter(b => b.Pd > 0);
      if (c.src == null && gb.length) c.src = gb[0].id;
      if (c.snk == null && lb.length) c.snk = lb[lb.length - 1].id;
      const S = X.sens(net);
      const lines = S ? S.lines : [];
      return field("Transfer", seg("trMode", [["area", "Area → area"], ["bus", "Bus → bus"]], c.mode)) +
        (c.mode === "area" ? `<p class="hint" style="margin-top:-4px">${net.nz ? "Areas: North and South Island." : "Areas found by spectral bisection of the network (Fiedler vector), exporting area = more surplus generation."}</p>` + check("trFlip", c.flip, "Reverse the direction") :
          field("Source (generation increases)", `<select id="trSrc" style="width:100%">${gb.map(b => opt(b.id, b.name, b.id === c.src)).join("")}</select>`) +
          field("Sink (load increases)", `<select id="trSnk" style="width:100%">${lb.map(b => opt(b.id, b.name, b.id === c.snk)).join("")}</select>`)) +
        check("trN1", c.n1, "N-1: every single branch outage (LODF), islanding outages skipped") +
        field("Emergency rating for contingencies", range("trEm", 100, 150, 5, c.emerg), `${c.emerg} % of rating`) +
        field("Distribution-factor cutoff", range("trCut", 0, 10, 0.5, c.cutoff), `${c.cutoff.toFixed(1)} %`) +
        check("trSkip", c.skipBase, "Exclude elements already overloaded before the transfer (listed separately)") +
        field("Transmission reliability margin (TRM)", range("trTrm", 0, 20, 1, c.trm), `${c.trm} % of TTC`) +
        field("Capacity benefit margin (CBM)", range("trCbm", 0, 500, 10, c.cbm), `${c.cbm} MW`) +
        check("trAC", c.ac, "AC check: stepped Newton–Raphson transfer, N-0 and the critical contingency (PV curve)") +
        field("Low-voltage limit (AC check, load buses)", range("trV", 0.85, 0.97, 0.01, c.vmin), `${c.vmin.toFixed(2)} pu`) +
        field("Monitored element for the PTDF view", `<select id="trMon" style="width:100%">${opt(-1, "Limiting element (automatic)", c.mon < 0)}${lines.map(k => opt(k, brName(net, k), k === c.mon)).join("")}</select>`) +
        field("Outage for the LODF view", `<select id="trOut" style="width:100%">${opt(-1, "Critical contingency (automatic)", c.out < 0)}${lines.map(k => opt(k, brName(net, k), k === c.out)).join("")}</select>`);
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindSeg(el, "trMode", v => { c.mode = v; ctx.refreshSettings(); rerun(); });
      bindCheck(el, "trFlip", v => { c.flip = v; rerun(); });
      bindSel(el, "trSrc", v => { c.src = +v; rerun(); });
      bindSel(el, "trSnk", v => { c.snk = +v; rerun(); });
      bindCheck(el, "trN1", v => { c.n1 = v; rerun(); });
      bindRange(el, "trEm", v => { c.emerg = v; rerun(); }, v => `${v} % of rating`, 150);
      bindRange(el, "trCut", v => { c.cutoff = v; rerun(); }, v => `${v.toFixed(1)} %`, 150);
      bindCheck(el, "trSkip", v => { c.skipBase = v; rerun(); });
      bindRange(el, "trTrm", v => { c.trm = v; rerun(); }, v => `${v} % of TTC`, 150);
      bindRange(el, "trCbm", v => { c.cbm = v; rerun(); }, v => `${v} MW`, 150);
      bindCheck(el, "trAC", v => { c.ac = v; rerun(); });
      bindRange(el, "trV", v => { c.vmin = v; rerun(); }, v => `${v.toFixed(2)} pu`, 150);
      bindSel(el, "trMon", v => { c.mon = +v; rerun(); });
      bindSel(el, "trOut", v => { c.out = +v; rerun(); });
    },
    run: ctx => {
      const c = ctx.cfg, net = ctx.net, pf = ctx.pf;
      if (!pf.converged) return { error: "The base-case power flow does not converge; fix the case first." };
      const S = X.sens(net);
      if (!S) return { error: net.nz ? "The New Zealand model has two AC islands joined by HVDC: distribution factors need a single AC island. Inter-island transfer is set by the HVDC link (see NZ scenarios)." : "Distribution factors could not be formed (the network has more than one AC island or a singular B matrix)." };
      const ix = new Map(net.buses.map((b, i) => [b.id, i]));
      let src = new Set(), snk = new Set(), area = null;
      if (c.mode === "area") {
        area = X.presetAreas(net);
        if (c.flip) area = area.map(a => 1 - a);
        area.forEach((a, i) => (a ? src : snk).add(i));
      } else {
        if (!ix.has(c.src) || !ix.has(c.snk) || c.src === c.snk) return { error: "Pick a source generator bus and a different sink load bus." };
        src.add(ix.get(c.src)); snk.add(ix.get(c.snk));
      }
      const F = X.fcitc(net, pf, S, src, snk, { emerg: c.emerg / 100, n1: c.n1, cutoff: c.cutoff / 100, skipBase: c.skipBase });
      const lim = F.lim[0] || null;
      const ttc = F.tie + F.fcitc, trm = c.trm / 100 * Math.max(0, ttc), atc = F.fcitc - trm - c.cbm;
      let ac0 = null, ac1 = null;
      if (c.ac) {
        const maxMW = Math.min(F.headroom, Math.max(30, 2.2 * Math.max(0, F.fcitc), 0.15 * F.headroom));
        ac0 = X.acTransfer(net, src, snk, { maxMW, steps: 18, vmin: c.vmin });
        if (lim && lim.cont >= 0) ac1 = X.acTransfer(net, src, snk, { maxMW, steps: 18, vmin: c.vmin, outage: lim.cont, loadLimit: c.emerg });
      }
      const mon = c.mon >= 0 && S.row.has(c.mon) ? c.mon : (lim ? lim.k : S.lines[0]);
      const out = c.out >= 0 && S.row.has(c.out) ? c.out : (lim && lim.cont >= 0 ? lim.cont : S.lines[0]);
      return { S, F, lim, src, snk, area, ttc, trm, atc, ac0, ac1, mon, out };
    },
    kpis: (ctx, R) => {
      if (R.error) return UI.errKpi(R);
      const F = R.F, net = ctx.net, l = R.lim;
      return [
        ["FCITC (DC)", f0(F.fcitc), `MW · ${l ? `${brName(net, l.k)}${l.cont >= 0 ? " for loss of " + brName(net, l.cont) : " (base case)"}` : F.headLimited ? "limited by source headroom" : "no limit"}`, [F.fcitc < 0 ? "critical" : F.fcitc < 100 ? "warning" : "good", F.fcitc < 0 ? "Already violated" : F.headLimited ? "Headroom-limited" : "Thermal-limited"]],
        ["TTC", f0(R.ttc), `MW · base interface flow ${f0(F.tie)} MW`],
        ["ATC", f0(R.atc), `MW · TRM ${f0(R.trm)}, CBM ${f0(ctx.cfg.cbm)}`, [R.atc > 0 ? "good" : "serious", R.atc > 0 ? "Capacity available" : "No ATC"]],
        ["AC transfer limit N-0", R.ac0 ? f0(R.ac0.limit) : "–", R.ac0 ? (R.ac0.firstViol ? R.ac0.firstViol.why : "no violation in range") : "AC check off"],
        ["AC limit N-1", R.ac1 ? f0(R.ac1.limit) : "–", R.ac1 ? `loss of ${brName(net, R.lim.cont)} · ${R.ac1.firstViol ? R.ac1.firstViol.why : "no violation"}` : "no contingency limit"],
        ["Pre-existing violations", F.preViol.length, F.preViol.length ? "elements over their rating before the transfer" : "none", F.preViol.length ? ["warning", "See Base violations"] : ["good", "Clean base case"]]
      ];
    },
    tabs: (ctx, R) => {
      if (R.error) return UI.errTabs(R);
      const net = ctx.net, F = R.F, S = R.S;
      const rows = F.lim.slice(0, 40).map((l, i) => `<tr class="${i === 0 ? "warn" : ""}"><td>${i + 1}</td><td>${brName(net, l.k)}</td><td>${l.cont >= 0 ? brName(net, l.cont) : "base case"}</td><td>${f3(l.dfax)}</td><td>${f1(l.pre)}</td><td>${f0(l.rate)}</td><td>${f1(l.dT)}</td></tr>`).join("");
      const tabs = [
        { id: "lim", name: "FCITC table", html: table(`First-contingency incremental transfer capability: the ${Math.min(40, F.lim.length)} most limiting monitored element / contingency pairs (DFAX = transfer distribution factor; OTDF after the outage)`, "fcitc", ["#", "Monitored", "Contingency", "DFAX / OTDF", "Pre-shift MW", "Limit MVA", "FCITC MW"], rows || `<tr><td colspan="7">No element responds to this transfer above the cutoff.</td></tr>`) +
          `<p class="hint">${F.islandOutages ? `${F.islandOutages} outage(s) would island part of the network and are skipped, as in PSS®E MUST. ` : ""}Source headroom ${f0(F.headroom)} MW. Participation: source in proportion to generator headroom, sink in proportion to load.</p>`,
          csv: [["fcitc", () => csv(["monitored", "contingency", "dfax", "pre_MW", "limit_MVA", "fcitc_MW"], F.lim.map(l => [brName(net, l.k), l.cont >= 0 ? brName(net, l.cont) : "base", l.dfax, l.pre, l.rate, l.dT]))]] }
      ];
      if (R.ac0) {
        const pts0 = R.ac0.pts.filter(p => p.converged), pts1 = R.ac1 ? R.ac1.pts.filter(p => p.converged) : [];
        tabs.push({ id: "pv", name: "PV curve", caption: "Newton–Raphson power flow at each transfer step: lowest load-bus voltage and highest branch loading, intact (N-0) and after the critical contingency (N-1). The curves end at the nose (voltage collapse) or the end of the range.", charts: [
          { type: "line", title: "Lowest load-bus voltage vs transfer", xLabel: "Transfer, MW", yLabel: "pu", series: [{ name: "N-0", x: pts0.map(p => p.dT), y: pts0.map(p => p.vmin), slot: 0, marker: true }].concat(pts1.length ? [{ name: "N-1", x: pts1.map(p => p.dT), y: pts1.map(p => p.vmin), slot: 1, marker: true }] : []), hlines: [{ y: ctx.cfg.vmin, label: "limit" }], vlines: [{ x: F.fcitc, label: "DC FCITC" }], tipFormat: f3 },
          { type: "line", title: "Highest branch loading vs transfer", xLabel: "Transfer, MW", yLabel: "% of rating", series: [{ name: "N-0", x: pts0.map(p => p.dT), y: pts0.map(p => p.worst), slot: 0, marker: true }].concat(pts1.length ? [{ name: "N-1", x: pts1.map(p => p.dT), y: pts1.map(p => p.worst), slot: 1, marker: true }] : []), hlines: [{ y: 100, label: "rating" }, { y: ctx.cfg.emerg, label: "emergency" }], tipFormat: f1 }] });
      }
      const r = S.row.get(R.mon), ptdf = S.P[r];
      tabs.push({ id: "ptdf", name: "PTDF", caption: `Power transfer distribution factors on ${brName(net, R.mon)}: the change in its flow for 1 MW injected at each bus and withdrawn at the slack. The diagram colours buses by these factors.`, charts: [
        { type: "bar", title: `PTDF on ${brName(net, R.mon)}`, xLabel: "Bus", yLabel: "MW / MW", categories: net.buses.map(b => String(b.id)), series: [{ name: "PTDF", y: Array.from(ptdf) }], barColors: v => v >= 0 ? "#d95926" : "#3987e5", tipFormat: f3 }] });
      const oc = S.row.get(R.out);
      tabs.push({ id: "lodf", name: "LODF", caption: `Line outage distribution factors for the loss of ${brName(net, R.out)}: the share of its pre-outage flow (${f0(F.f0[oc])} MW) that moves onto each other branch.`, charts: [
        { type: "bar", title: `LODF for outage of ${brName(net, R.out)}`, xLabel: "Branch", yLabel: "fraction", categories: S.lines.map(k => `${net.branches[k].f}–${net.branches[k].t}`), series: [{ name: "LODF", y: S.lines.map((k, l) => l === oc ? null : (isFinite(S.L[l][oc]) ? S.L[l][oc] : null)) }], barColors: v => v >= 0 ? "#d95926" : "#3987e5", tipFormat: f3 }] });
      tabs.push({ id: "mat", name: "Matrices", html: table("PTDF matrix (branch × bus)", "ptdf", ["Branch"].concat(net.buses.map(b => b.id)), S.lines.map((k, l) => `<tr><td>${brName(net, k)}</td>${Array.from(S.P[l]).map(v => `<td style="background:rgba(${v >= 0 ? "217,89,38" : "57,135,229"},${Math.min(0.85, Math.abs(v)).toFixed(2)})">${v.toFixed(2)}</td>`).join("")}</tr>`).join("")),
        csv: [["ptdf", () => csv(["branch"].concat(net.buses.map(b => "bus" + b.id)), S.lines.map((k, l) => [brName(net, k)].concat(Array.from(S.P[l]))))], ["lodf", () => csv(["monitored\\outage"].concat(S.lines.map(k => brName(net, k))), S.lines.map((k, l) => [brName(net, k)].concat(S.L[l].map(v => isFinite(v) ? v : "island"))))]] });
      if (F.preViol.length) tabs.push({ id: "viol", name: "Base violations", html: table("Elements over their limit before any transfer (excluded from FCITC)", null, ["Monitored", "Contingency", "Flow MW", "Limit MVA"], F.preViol.slice(0, 60).map(v => `<tr class="warn"><td>${brName(net, v.k)}</td><td>${v.cont >= 0 ? brName(net, v.cont) : "base case"}</td><td>${f1(v.pre)}</td><td>${f0(v.rate)}</td></tr>`).join("")) });
      return tabs;
    },
    view: (ctx, R) => {
      const v = ctx.sld.pfView(ctx.pf);
      if (!R || R.error) return v;
      const r = R.S.row.get(R.mon), p = R.S.P[r];
      const mx = Math.max(0.05, ...Array.from(p, Math.abs));
      v.legend = "heat"; v.heatRange = [0, mx]; v.heatUnit = "|PTDF|";
      v.buses.forEach((b, i) => {
        const tag = R.src.has(i) ? "src" : R.snk.has(i) ? "snk" : "";
        b.fill = W.PSSld.heatColor(Math.abs(p[i]) / mx);
        b.val = { voltage: `${p[i].toFixed(2)} ${tag}`, angle: `${p[i].toFixed(2)} ${tag}`, flows: tag, none: "" };
      });
      if (v.branches[R.mon]) { v.branches[R.mon].stroke = "#ff6a3d"; v.branches[R.mon].cls = "critical"; v.branches[R.mon].flab = "monitored"; }
      if (R.lim && R.lim.cont >= 0 && v.branches[R.lim.cont]) { v.branches[R.lim.cont].stroke = "#9085e9"; v.branches[R.lim.cont].flab = "contingency"; }
      return v;
    },
    explain: (ctx, R) => {
      if (R.error) return UI.errExplain(R);
      const net = ctx.net, l = R.lim, F = R.F;
      return {
        what: `<p>The ${ctx.cfg.mode === "area" ? "area-to-area" : "bus-to-bus"} transfer can grow by <b>${f0(F.fcitc)} MW</b> before ${l ? `${brName(net, l.k)} reaches its ${l.cont >= 0 ? "emergency rating after losing " + brName(net, l.cont) : "rating"}: it carries ${(100 * Math.abs(l.dfax)).toFixed(0)} % of every extra MW` : "the source runs out of headroom"}. TTC is ${f0(R.ttc)} MW; after the TRM and CBM, ATC is <b>${f0(R.atc)} MW</b>.</p>${R.ac0 ? `<p>The full AC check reaches ${f0(R.ac0.limit)} MW intact${R.ac1 ? ` and ${f0(R.ac1.limit)} MW after the critical outage` : ""}. ${R.ac0.firstViol ? "The first violation is " + R.ac0.firstViol.why + "." : ""} The DC estimate ignores voltage and reactive limits, which is why the two differ.</p>` : ""}`,
        concept: "<p><b>PTDF</b>s give the share of a 1 MW transfer that flows on each branch. <b>LODF</b>s give the share of an outaged branch's flow that moves onto the others. Together they give the post-contingency transfer factor OTDF = PTDF + LODF·PTDF<sub>out</sub>. The first-contingency incremental transfer capability is FCITC = min over (element, contingency) of (limit − pre-shift flow)/OTDF, as computed by PSS®E MUST. <b>TTC</b> = base flow + FCITC and <b>ATC</b> = TTC − TRM − CBM − existing commitments. An AC power-flow transfer then checks voltage and reactive limits that the DC model ignores.</p>",
        tries: [
          ["Reverse the transfer direction", t => { ctx.cfg.mode = "area"; ctx.cfg.flip = !ctx.cfg.flip; t.refreshSettings(); t.rerun(); }],
          ["Use normal ratings after contingencies", t => { ctx.cfg.emerg = 100; t.refreshSettings(); t.rerun(); }],
          ["Raise system load to 110 %", t => t.setLoad(110)]
        ]
      };
    }
  };

  /* ================================================================
   * PSS(R)E RAW import / export
   * ================================================================ */
  let lastImport = null;
  const raw = {
    id: "raw", title: "PSS®E RAW import / export · round-trip check",
    defaults: { solved: true },
    settings: ctx => {
      const c = ctx.cfg;
      return `<div class="lbl" style="margin:2px 0 6px">Export the current network</div>` +
        check("rwSolved", c.solved, "Write solved voltages and generator outputs (otherwise the case set-points)") +
        `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px"><button class="btn primary" id="rwRaw">Download .raw (v33)</button><button class="btn" id="rwDyr">Download .dyr (GENCLS)</button></div>` +
        `<div class="lbl" style="margin:2px 0 6px">Import a PSS®E case</div>` +
        `<input type="file" id="rwFile" accept=".raw,.RAW,.txt" style="width:100%;margin-bottom:8px">` +
        `<button class="btn" id="rwOpen" style="width:100%" ${lastImport ? "" : "disabled"}>Open imported network${lastImport ? `: ${lastImport.net.title}` : ""}</button>` +
        `<p class="hint">Reads RAW v29–v35: buses, loads (ZIP converted to constant power), fixed and switched shunts, generators, branches, two- and three-winding transformers (star equivalent), areas. The imported case opens in the Custom builder slot, where every study runs on it and Save keeps it.</p>`;
    },
    bind: (ctx, el, rerun) => {
      const c = ctx.cfg;
      bindCheck(el, "rwSolved", v => { c.solved = v; rerun(); });
      el.querySelector("#rwRaw").onclick = async () => ctx.toast(await W.PSExport.save(`${ctx.net.id}.raw`, X.exportRaw(ctx.net, { pf: c.solved ? ctx.pf : null })));
      el.querySelector("#rwDyr").onclick = async () => ctx.toast(await W.PSExport.save(`${ctx.net.id}.dyr`, X.exportDyr(ctx.net)));
      el.querySelector("#rwFile").onchange = e => {
        const fl = e.target.files && e.target.files[0]; if (!fl) return;
        const rd = new FileReader();
        rd.onload = () => {
          try {
            lastImport = X.parseRaw(String(rd.result), { fileName: fl.name });
            lastImport.pf = W.PSPowerFlow.runPowerFlow(lastImport.net, { loadScale: 1, genScale: 1 });
            lastImport.fileName = fl.name;
            ctx.toast(`Read ${fl.name}: ${lastImport.counts.bus} buses, ${lastImport.counts.branch + lastImport.counts.xfmr} branches`);
          } catch (err) { console.error(err); lastImport = { error: err.message, fileName: fl.name }; ctx.toast("Could not read the file: " + err.message); }
          ctx.refreshSettings(); rerun();
        };
        rd.readAsText(fl);
      };
      el.querySelector("#rwOpen").onclick = () => openImported(ctx);
    },
    run: ctx => {
      const net = ctx.net, pf = ctx.pf, c = ctx.cfg;
      const text = X.exportRaw(net, { pf: c.solved ? pf : null });
      const back = X.parseRaw(text, {});
      const pf2 = W.PSPowerFlow.runPowerFlow(back.net, { loadScale: 1, genScale: 1 });
      const pf1 = W.PSPowerFlow.runPowerFlow(net, { loadScale: 1, genScale: 1 });
      const ix = new Map(back.net.buses.map((b, i) => [b.id, i]));
      const cmp = net.buses.map((b, i) => { const j = ix.get(b.id), a = pf1.buses[i], z = j != null ? pf2.buses[j] : null; return { b, a, z, dv: z && a.live && z.live ? Math.abs(a.Vm - z.Vm) : NaN, da: z && a.live && z.live ? Math.abs(a.Va - z.Va) : NaN }; });
      return { text, back, pf1, pf2, cmp, dv: Math.max(0, ...cmp.map(x => x.dv).filter(isFinite)), da: Math.max(0, ...cmp.map(x => x.da).filter(isFinite)), imp: lastImport };
    },
    kpis: (ctx, R) => {
      const n = ctx.net, ok = R.pf1.converged && R.pf2.converged && R.dv < 1e-5;
      const k = [
        ["Exported", n.buses.length, `buses · ${n.branches.length} branches · ${n.gens.length + (n.res || []).length} machines`],
        ["Round-trip |ΔV|", R.dv.toExponential(1), "pu max", [ok ? "good" : "critical", ok ? "Identical solution" : "Mismatch"]],
        ["Round-trip Δθ", R.da.toExponential(1), "° max"],
        ["Losses", f2(R.pf1.totals.loss), `MW · re-imported ${f2(R.pf2.totals.loss)}`]
      ];
      if (R.imp && !R.imp.error) k.push(["Imported", R.imp.counts.bus, `buses · RAW v${R.imp.rev}`, [R.imp.pf.converged ? "good" : "serious", R.imp.pf.converged ? "Power flow converges" : "Power flow fails"]], ["Import warnings", R.imp.warn.length, R.imp.fileName]);
      else if (R.imp && R.imp.error) k.push(["Import", "failed", R.imp.fileName, ["critical", R.imp.error]]);
      return k;
    },
    tabs: (ctx, R) => {
      const lines = R.text.split(/\r?\n/);
      const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const tabs = [
        { id: "txt", name: "RAW preview", html: card(`<div class="hd"><p>PSS®E RAW revision 33 (${lines.length} lines). Bus records carry the diagram position as a comment, so a file exported here re-opens with the same layout.</p><button class="btn" data-csv="raw">Download</button></div><pre style="font:11px/1.45 var(--font-mono);max-height:520px;overflow:auto;background:var(--panel-2);padding:8px;border-radius:6px;white-space:pre">${esc(lines.slice(0, 400).join("\n"))}${lines.length > 400 ? "\n…" : ""}</pre>`), csv: [["raw", () => R.text]] },
        { id: "rt", name: "Round-trip check", html: table("Export → import → Newton–Raphson: the re-imported case must reproduce the original solution", "rt", ["Bus", "|V| original", "|V| re-imported", "Δ|V|", "θ original", "θ re-imported", "Δθ"], R.cmp.map(x => `<tr class="${x.dv > 1e-5 ? "warn" : ""}"><td>${x.b.name}</td><td>${x.a.live ? x.a.Vm.toFixed(5) : "dead"}</td><td>${x.z && x.z.live ? x.z.Vm.toFixed(5) : "–"}</td><td>${isFinite(x.dv) ? x.dv.toExponential(1) : "–"}</td><td>${x.a.live ? x.a.Va.toFixed(3) : "–"}</td><td>${x.z && x.z.live ? x.z.Va.toFixed(3) : "–"}</td><td>${isFinite(x.da) ? x.da.toExponential(1) : "–"}</td></tr>`).join("")),
          csv: [["rt", () => csv(["bus", "Vm_orig", "Vm_reimport", "Va_orig", "Va_reimport"], R.cmp.map(x => [x.b.id, x.a.Vm, x.z ? x.z.Vm : "", x.a.Va, x.z ? x.z.Va : ""]))]] }
      ];
      if (R.imp && !R.imp.error) {
        const I = R.imp, n = I.net, p = I.pf;
        tabs.push({ id: "imp", name: "Import report", html: table(`${I.fileName} · RAW v${I.rev} · ${I.title.filter(Boolean).join(" · ")}`, null, ["Item", "Value"], [
          ["Buses", I.counts.bus], ["Loads", I.counts.load], ["Shunts (fixed + switched)", I.counts.shunt], ["Machines", I.counts.gen], ["Lines", I.counts.branch], ["Transformers (of which 3-winding)", `${I.counts.xfmr} (${I.counts.xfmr3})`], ["Areas", I.counts.area],
          ["Total load", `${f1(n.buses.reduce((a, b) => a + b.Pd, 0))} MW`], ["Base MVA / frequency", `${n.baseMVA} MVA · ${n.f} Hz`],
          ["Power flow", p.converged ? `converged in ${p.iterations} iterations · losses ${f2(p.totals.loss)} MW · V ${p.totals.vmin.toFixed(3)}–${p.totals.vmax.toFixed(3)} pu` : "did not converge"]
        ].map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("")) + (I.warn.length ? card(`<div class="hd"><p>Conversion notes</p></div><ul style="margin:6px 0 4px 18px;font-size:13px">${I.warn.map(w => `<li>${w}</li>`).join("")}</ul>`) : "") + `<p class="hint">Press “Open imported network” in the settings to load it into the Custom builder slot.</p>` });
      }
      tabs.push({ id: "map", name: "Field mapping", html: table("How PowerScope maps to PSS®E RAW", null, ["PowerScope", "PSS®E record", "Notes"], [
        ["Bus (slack / PV / PQ)", "BUS: IDE 3 / 2 / 1", "BASKV, VM, VA; area 1 (NZ: 1 North, 2 South)"],
        ["Bus load Pd, Qd", "LOAD: PL, QL", "Constant power; on import IP/YP added at 1.0 pu"],
        ["Bus shunt Gs, Bs", "FIXED SHUNT: GL, BL", "MW / Mvar at 1.0 pu; switched shunts read at BINIT"],
        ["Generator", "GENERATOR", "PG, QG, QT, QB, VS, MBASE, ZX = X″d, PT/PB; name and type kept in the record comment"],
        ["Solar / wind / battery / HVDC converter", "GENERATOR with ID S/W/B/V", "Fixed P and Q; restored as PowerScope devices on re-import"],
        ["Line", "BRANCH: R, X, B, RATEA, ST, LEN", "Per-unit on system base; v34+ 12-rating layout read"],
        ["Transformer (ratio, shift)", "TRANSFORMER 2-winding: CW=CZ=CM=1", "WINDV1 = ratio, ANG1 = shift; CZ 2/3 and CW 2/3 converted on import"],
        ["Three-winding transformer", "TRANSFORMER with K ≠ 0", "Import only: star equivalent with a star-point bus"],
        ["Inertia H", ".dyr GENCLS", "Classical machine records for dynamic data exchange"]
      ].map(r => `<tr>${r.map(v => `<td>${v}</td>`).join("")}</tr>`).join("")) });
      return tabs;
    },
    explain: (ctx, R) => ({
      what: `<p>The current network writes to ${R.text.split(/\r?\n/).length} lines of PSS®E RAW v33. Read back and solved again, it reproduces every bus voltage to ${R.dv.toExponential(1)} pu and every angle to ${R.da.toExponential(1)}°. ${R.imp && !R.imp.error ? `The imported file ${R.imp.fileName} has ${R.imp.counts.bus} buses and its power flow ${R.imp.pf.converged ? "converges" : "does not converge"}.` : "Import a .raw file to bring a PSS®E case into PowerScope."}</p>`,
      concept: "<p>RAW is PSS®E's plain-text power-flow format: fixed-order, comma-separated records in sections that each end with a <code>0 /</code> line. Revision 33 is the most widely exchanged. Revisions 34 and 35 add a system-wide section, twelve branch ratings and switching devices. Impedances are per unit on the system MVA base, except where a transformer's CZ code says otherwise. A round trip (export, import, solve, compare) is the standard test that a converter loses nothing.</p>",
      tries: [["Export the IEEE 39-bus case", t => { const b = document.querySelectorAll("#netlist .net")[4]; b && b.click(); }], ["Export without the solved state", t => { ctx.cfg.solved = false; t.refreshSettings(); t.rerun(); }]]
    })
  };
  function openImported(ctx) {
    if (!lastImport || lastImport.error) return ctx.toast("Import a .raw file first.");
    const i = W.PS_NETWORKS.findIndex(n => n.id === "custom");
    if (i < 0) return ctx.toast("The Custom builder slot is not available.");
    const net = JSON.parse(JSON.stringify(lastImport.net));
    net.builder = true;
    W.PS_NETWORKS[i] = Object.assign({}, W.PS_NETWORKS[i], net);
    try { localStorage.setItem("ps-custom-net", JSON.stringify(net)); } catch (e) { /* storage unavailable: the slot copy is used */ }
    const btn = document.querySelectorAll("#netlist .net")[i];
    if (btn) btn.click(); else if (W.PowerScope) W.PowerScope.loadNetwork(i);
    setTimeout(() => { const ed = document.querySelector("#btnEdit"); if (ed && ed.getAttribute("aria-pressed") === "true") ed.click(); if (W.PowerScope) W.PowerScope.pickStudy("pf"); }, 60);
    ctx.toast(`Opened ${net.title}: ${net.buses.length} buses`);
  }


  /* ---------- checks added to the built-in Validation report ---------- */
  W.PSValidExtra = function (u, p) {
    const P = W.PSPlan;
    const net = id => { const n = JSON.parse(JSON.stringify(W.PS_NETWORKS.find(x => x.id === id))); W.PSShortCircuit.ensureSeq(n); return n; };
    const flatProf = fn => { const L = new Float32Array(P.H), Z = new Float32Array(P.H); for (let t = 0; t < P.H; t++) L[t] = fn(t % 24); return { load: L, sol: Z, wnd: Z, hydro: new Array(12).fill(1) }; };
    u("Planning", "Capacity expansion = screening curve", "closed form", () => {
      // 22 h at 60 MW and 2 h at 100 MW every day; CCGT vs OCGT break-even hours decide the mix
      const prof = flatProf(h => h < 2 ? 1 : 0.6);
      const sys = { units: [], solar: [], wind: [], bess: [], peak: 100 };
      const techs = P.TECHS.filter(t => t.id === "ccgt" || t.id === "ocgt").map(t => Object.assign({}, t, { enabled: true, capexMult: 1 }));
      const r = P.expansionStage(sys, prof, { days: [0], weights: [365] }, { techs, retired: [], peak: 100, wacc: 0.07, voll: 1e5, sc: {}, reTarget: 0, prm: null });
      const A = t => P.crf(0.07, t.life) * t.capex * 1000 + t.fom * 1000, cv = t => t.HR * P.fuelPrice(t.fuel, sys, {}) + t.vom;
      const [cc, oc] = techs; const hStar = (A(cc) - A(oc)) / (cv(oc) - cv(cc));
      const expCC = (730 < hStar ? 60 : 100) / 0.95;
      p("Planning", `LP builds CCGT for base load (break-even ${hStar.toFixed(0)} h > 730 h of peak)`, "screening curve: base load to the plant with the lower cost at 8760 h", expCC, r.build.ccgt, 1e-3, "MW", true);
      p("Planning", "LP builds OCGT for the 2 h daily peak", "screening curve", 40 / 0.95, r.build.ocgt, 1e-3, "MW", true);
      const cost = A(cc) * expCC + A(oc) * 40 / 0.95 + 365 * (22 * 60 * cv(cc) + 2 * (60 * cv(cc) + 40 * cv(oc)));
      p("Planning", "Expansion LP total annual cost", "annualised capital + merit-order energy cost", cost, r.obj, 1e-4, "$", true);
    });
    u("Planning", "Merit-order price", "marginal unit sets the price", () => {
      const sys = P.fleet(net("ieee9")); sys.solar = []; sys.wind = []; sys.bess = [];
      sys.units = sys.units.filter(x => x.fuel !== "hydro"); sys.units.forEach(x => { x.FOR = 0; });
      const load = sys.units[0].Pmax + 0.5 * sys.units[1].Pmax;
      const ord = sys.units.slice().sort((a, b) => P.srmc(a, {}) - P.srmc(b, {}));
      const out = P.simulateYear(Object.assign(sys, { peak: load }), flatProf(() => 1), { reserve: 0, storage: false, hours: 24 * 7 });
      const want = P.srmc(ord[ord.length - 1], {});
      p("Planning", "Constant load between two units: price = SRMC of the part-loaded unit", "economic dispatch", want, out.price[100], 1e-6, "$/MWh");
      p("Planning", "Energy balance every hour", "Σ generation = load", load, sys.units.reduce((a, x, i) => a + out.P[i][100], 0), 1e-6, "MW");
    });
    u("Adequacy", "Outage sampler", "two-state Markov chain", () => {
      const U = [{ FOR: 0.1, MTTR: 20, Pmax: 1 }];
      const r = P.rng(11); let down = 0, n = 0;
      for (let k = 0; k < 60; k++) { const a = P.sampleAvail(U, r)[0]; for (let t = 0; t < P.H; t++) { down += 1 - a[t]; n++; } }
      p("Adequacy", "Sampled unavailability equals the forced outage rate", "FOR = λ/(λ+μ), 60 sample years", 0.1, down / n, 0.01, "");
      const two = [{ FOR: 0.05, MTTR: 30, Pmax: 1 }, { FOR: 0.05, MTTR: 30, Pmax: 1 }];
      const r2 = P.rng(5); let both = 0, m = 0;
      for (let k = 0; k < 80; k++) { const a = P.sampleAvail(two, r2); for (let t = 0; t < P.H; t++) { both += (1 - a[0][t]) * (1 - a[1][t]); m++; } }
      p("Adequacy", "Two independent units both out: LOLP = FOR²", "binomial capacity outage table", 0.0025, both / m, 0.0008, "");
    });
    u("Sensitivities", "LODF", "post-outage DC flows", () => {
      const n = net("ieee14"), S = X.sens(n);
      const inj = n.buses.map(b => -b.Pd); n.gens.forEach(g => { if (g.on !== false) inj[S.ix.get(g.bus)] += g.Pg; });
      const fl = S.P.map(r => r.reduce((a, v, i) => a + v * inj[i], 0));
      const c = S.row.get(0);
      const n2 = JSON.parse(JSON.stringify(n)); n2.branches[0].on = false;
      const S2 = X.sens(n2);
      let err = 0;
      S.lines.forEach((k, l) => { if (l === c) return; const pred = fl[l] + S.L[l][c] * fl[c]; const r2 = S2.row.get(k); const act = S2.P[r2].reduce((a, v, i) => a + v * inj[i], 0); err = Math.max(err, Math.abs(pred - act)); });
      p("Sensitivities", "IEEE 14-bus, outage of 1–2: LODF prediction vs re-solved DC flow", "f_l + LODF_l,k · f_k", 0, err, 1e-6, "MW");
      const ac0 = W.PSPowerFlow.runPowerFlow(n, {}), n3 = JSON.parse(JSON.stringify(n));
      n3.gens.find(g => g.bus === 2).Pg += 10; n3.buses.find(b => b.id === 14).Pd += 10;
      const ac1 = W.PSPowerFlow.runPowerFlow(n3, {});
      const k = n.branches.findIndex(b => b.f === 2 && b.t === 4), l = S.row.get(k);
      const ptdf = S.P[l][S.ix.get(2)] - S.P[l][S.ix.get(14)];
      p("Sensitivities", "PTDF bus 2 → bus 14 on line 2–4 vs AC power flow", "DC approximation (lossless)", ptdf, (ac1.branches[k].Pf - ac0.branches[k].Pf) / 10, 0.03, "MW/MW");
    });
    u("PSS®E RAW", "Round trip", "export → import → Newton–Raphson", () => {
      ["ieee39", "nz", "cigre_mv"].forEach(id => {
        const n = net(id); W.PSRenew.ensureFleet(n);
        const a = W.PSPowerFlow.runPowerFlow(n, {}), back = X.parseRaw(X.exportRaw(n, {}), {}), b = W.PSPowerFlow.runPowerFlow(back.net, {});
        const ix = new Map(back.net.buses.map((x, i) => [x.id, i]));
        let e = 0; n.buses.forEach((x, i) => { const j = ix.get(x.id); if (a.buses[i].live) e = Math.max(e, Math.abs(a.buses[i].Vm - b.buses[j].Vm)); });
        p("PSS®E RAW", `${n.name}: largest |V| change after a RAW v33 round trip`, "identical case", 0, e, 1e-6, "pu");
      });
      const txt = [" 0, 100.00, 33, 0, 1, 50.00 / test", "T1", "T2",
        "1,'A',220,3,1,1,1,1,0", "2,'B',110,1,1,1,1,1,0", "3,'C',33,1,1,1,1,1,0", "0 / END OF BUS DATA, BEGIN LOAD DATA", "0 / END OF LOAD DATA, BEGIN FIXED SHUNT DATA", "0 / END OF FIXED SHUNT DATA, BEGIN GENERATOR DATA",
        "1,'1',0,0,999,-999,1,0,100,0,0.2,0,0,1,1,100,999,0", "0 / END OF GENERATOR DATA, BEGIN BRANCH DATA", "0 / END OF BRANCH DATA, BEGIN TRANSFORMER DATA",
        "1,2,3,'1',1,1,1,0,0,2,'T3',1,1,1", "0.0,0.10,100,0.0,0.20,100,0.0,0.15,100,1.0,0.0", "1.0,220,0,100,100,100,0,0,1.1,0.9,1.1,0.9,33,0,0,0,0", "1.0,110,0,100,100,100", "1.0,33,0,100,100,100",
        "0 / END OF TRANSFORMER DATA, BEGIN AREA DATA", "0 / END OF AREA DATA", "Q"].join("\n");
      const q = X.parseRaw(txt, {}), star = q.net.branches.find(b => b.f === 1);
      p("PSS®E RAW", "Three-winding transformer star equivalent X₁", "X₁ = (X₁₂ + X₃₁ − X₂₃)/2", 0.025, star ? star.x : NaN, 1e-9, "pu");
    });
  };

  Object.assign(W.PSStudies, { transfer, raw });
})(window);
