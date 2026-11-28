# PowerScope: planning, markets and PSS®E extension

PowerScope is a one-file, browser-based power-system simulation lab (K. Kumar, A. Lekić, N.-K. C. Nair; University of Auckland and TU Delft). This build adds **8 studies** that cover what PowerScope 1.2.1 lacked compared with **PLEXOS** (long-term planning, production cost, adequacy, markets, risk, multi-commodity) and **PSS®E** (transfer capability, distribution factors, RAW data exchange). The catalogue grows from 59 to **67 studies**.

Open `index.html` in Chrome or Edge, as before. No installation and no server are needed, and every new engine runs locally.

## Study catalogue (67 studies)

This is the list in the app's left-hand sidebar. 🆕 marks the 8 studies added in this build; the other 59 are PowerScope 1.2.1's own (see the PDF user guide for those).

**Power flow & network** (10)
- AC power flow (Newton–Raphson)
- DC power flow
- N-1 contingency ranking
- PV / QV curves · voltage collapse
- Tap-changer & reactive control
- Switching & operator error
- pandapower cross-check (real Python in browser)
- Unbalanced three-phase power flow
- Sensitivities PTDF / LODF · transfer capability (ATC / TTC) 🆕
- PSS®E RAW import / export · round-trip check 🆕

**Electrical faults** (6)
- Shunt faults LG · LL · LLG · LLL · LLLG
- IEC 60909 / ANSI short-circuit levels
- Open-conductor & broken-conductor
- Cross-country & evolving faults
- EMT faults · arcing · high-impedance
- Intermittent / restriking faults

**Stability** (5)
- Transient stability · CCT · equal-area
- Small-signal · eigenvalues · modes
- Frequency stability · inertia · RoCoF
- Inter-area & local oscillations · PSS
- Voltage stability & weak grids (dynamic)

**Renewables & variability** (6)
- Solar PV day · clouds · seasons
- Wind · turbulence · gusts · cut-out
- Hydro inflow · dry/wet year · spill
- Battery storage · FFR · smoothing
- Renewable penetration 0–100 %
- Grid-forming vs grid-following

**Islanding & restoration** (3)
- Generator trip · N-1 / N-2 · AUFLS
- Islanding · anti-islanding · resync
- Black-start test & restoration path

**Equipment faults** (5)
- Busbar, cable, insulator & conductor-clash faults
- Transformer energisation & inrush
- Generator: stator, rotor, loss of field, reverse power
- Breaker failure · stuck pole · restrike
- CT saturation · VT fuse fail · ferroresonance

**Protection** (5)
- Overcurrent · IEC/IEEE curves · TCC
- Distance protection · R-X zones
- Differential protection
- Coordination & selectivity
- Maloperation · power swing · cascading

**Digital substation (IEC 61850)** (6)
- GOOSE messaging · trip transfer time
- Sampled Values · merging units
- PTP time sync · holdover
- Comms fault injection · PRP/HSR
- Virtual FAT / SAT test
- Spoofed GOOSE / SV injection

**Power quality** (3)
- Sags · swells · transient overvoltage (EMT)
- Harmonics · THD · resonance scan
- Flicker & unbalance

**DC & HVDC** (3)
- Pole-pole / pole-ground faults · di/dt
- DC breaker interruption
- LCC commutation failure

**Operations & control** (4)
- State estimation & bad data
- Optimal dispatch · unit commitment · SCOPF
- AGC & reserves
- SCADA / comms loss

**Planning & markets** (6)
- Capacity expansion · long-term plan (LT) 🆕
- Annual production cost · 8760 h chronological 🆕
- Resource adequacy · PASA · LOLE / EUE · ELCC 🆕
- Market simulation · bidding · market power 🆕
- Price forecasting · portfolio risk · asset valuation 🆕
- Gas–electric–hydrogen co-optimisation 🆕

**Validation** (1)
- Validation report (all engines)

**Environment & New Zealand** (4)
- Lightning strike & back-flashover
- Storm · earthquake multi-contingency
- Vegetation fault on resonant earthing
- NZ scenarios: HVDC pole trip, Tiwai, AUFLS

## What each tool can do, and where to find it in PowerScope

| Study | PLEXOS | PSS®E | PowerScope (this build) |
|---|---|---|---|
| AC / DC power flow | – | ✅ | ✅ Power flow & network |
| N-1 contingency ranking | – | ✅ ACCC | ✅ N-1 contingency ranking |
| PV / QV curves, voltage stability | – | ✅ | ✅ PV / QV curves · Voltage stability (dynamic) |
| Short circuit (IEC 60909 / ANSI, unbalanced) | – | ✅ | ✅ Electrical faults |
| Transient & small-signal stability, frequency | – | ✅ | ✅ Stability |
| Optimal power flow, unit commitment, SCOPF | ✅ (ST) | ✅ OPF | ✅ Optimal dispatch · UC · SCOPF (24 h, network) |
| **PTDF / LODF / OTDF, FCITC, TTC, ATC** | partly | ✅ MUST | 🆕 **Sensitivities · transfer capability** |
| **RAW case exchange** | – | ✅ | 🆕 **PSS®E RAW import / export** |
| **Capacity expansion / LT plan** | ✅ | – | 🆕 **Capacity expansion · long-term plan** |
| **Chronological production cost (8760 h)** | ✅ MT/ST | – | 🆕 **Annual production cost** |
| **Adequacy, PASA, LOLE / EUE, ELCC** | ✅ PASA | – | 🆕 **Resource adequacy · PASA** |
| **Competitive behaviour, market power** | ✅ | – | 🆕 **Market simulation · bidding** |
| **Price forecasting, portfolio risk, valuation** | ✅ | – | 🆕 **Price forecasting · portfolio risk** |
| **Gas–electric–hydrogen co-optimisation** | ✅ | – | 🆕 **Gas–electric–hydrogen** |
| Protection, IEC 61850, EMT, power quality, HIL | – | partly | ✅ (PowerScope only) |

## The new studies

All the new studies run on any network that has load and generation. The IEEE 39-bus, Kundur two-area and New Zealand networks give the most realistic results. Weather, demand, solar and wind are synthesised for a chosen location (the same 9 locations as the renewables studies) from a reproducible seed.

### Planning & markets (new category)

**Capacity expansion · long-term plan (LT)** (about 5 s)
- An LP over representative days. The days are picked by k-means on load, solar and wind, with the peak net-load day kept.
- Investment years run in sequence (myopic between years).
- Candidates are solar, wind, 4 h batteries, CCGT, OCGT peakers and geothermal. Capex, build limits and learning rates can be edited.
- Constraints: carbon price or emissions cap, renewable target, planning reserve margin with capacity credits, optional coal retirement.
- Results: build plan, capacity and energy mix, cost and emissions, representative-day dispatch, and shadow prices (energy, capacity, CO₂).
- A full 8760 h chronological check of the final plan follows, as the LT then ST phases do in PLEXOS.

**Annual production cost · 8760 h chronological** (under 1 s)
- Unit commitment by priority list with minimum up/down times, start costs and spinning reserve, followed by merit-order dispatch.
- Hydro water-filling within daily water budgets, with reservoir borrowing.
- Battery price arbitrage, VOLL load shedding and forced outages (two-state Markov).
- Each unit's capacity factor, starts, capture price, revenue and margin.
- Hourly DC (PTDF) screening of every branch, plus a carbon-price abatement sweep. The CSV export holds all 8760 hours.

**Resource adequacy · PASA · LOLE / EUE · ELCC** (under 1 s)
- Monte Carlo over 25–250 sampled years: outages, weather years and peak-demand error.
- Hydro reservoir and battery support during shortfalls.
- LOLE, LOLD, EUE and normalised EUE against a choice of standards (3 h/yr, 0.1 d/yr, 0.002 %).
- Planned maintenance scheduling: levelised PASA, naive or none, with weekly reserve margins.
- A month × hour risk heat map, the capacity needed or surplus against the standard, and the ELCC of wind + solar and of storage.

**Market simulation · bidding · market power** (under 1 s)
- Thermal and hydro units are split into 1–6 companies.
- Bidding behaviours: perfect competition, fixed mark-up, RSI-based pivotal-supplier mark-up, or Cournot–Nash quantity withholding (with demand elasticity and forward-contract cover).
- Results: price uplift, consumer cost transfer, Lerner index, HHI, RSI and pivotal hours, and company profits.

**Price forecasting · portfolio risk · asset valuation** (about 1–3 s)
- Stochastic scenarios of gas, coal and carbon prices, demand, hydro inflows and weather, each a full 8760 h run.
- A monthly price fan (P10/P50/P90), price distributions and duration curves, and a price-driver tornado.
- Asset margins for a new solar, wind, battery or CCGT plant, or any existing unit, unhedged and hedged with a fixed-price swap.
- VaR / CVaR at 95 %, and NPV S-curve with P(NPV > 0).

**Gas–electric–hydrogen co-optimisation** (about 1–2 s)
- A joint LP over 48–96 h covering electricity dispatch and a three-node gas network (field → hub with storage → city).
- Gas-fired units are loads on the gas network.
- Hydrogen comes from electrolysis or SMR, with hydrogen storage, and includes an optional cold snap.
- Outputs: nodal gas prices, electricity price, hydrogen marginal cost, and a comparison of co-optimised and sequential planning. The sequential plan (electricity first, then a gas-feasibility check) shows the gas curtailment that co-optimisation avoids.

### Power flow & network (2 new studies)

**Sensitivities PTDF / LODF · transfer capability (ATC / TTC)**
- A MUST-style FCITC: the minimum over monitored element and contingency of (limit − pre-shift flow)/OTDF.
- Emergency ratings for contingencies, a distribution-factor cutoff, and islanding outages skipped.
- Base-case violations are listed separately. TTC = base flow + FCITC, and ATC = FCITC − TRM − CBM.
- Transfers can be area → area (automatic spectral bisection, or the NZ islands) or bus → bus.
- An AC check steps a Newton–Raphson transfer, intact and after the critical contingency, to give PV curves, thermal limits and the nose point.
- PTDF and LODF charts and full matrices, all exportable to CSV. The diagram colours buses by PTDF.

**PSS®E RAW import / export · round-trip check**
- Exports RAW **v33** plus a GENCLS `.dyr`.
- Imports RAW **v29–v35**:
  - buses, loads (ZIP converted to constant power at 1 pu), fixed and switched shunts and generators
  - lines (including the v34+ 12-rating layout)
  - two-winding transformers (all CW/CZ/CM codes) and three-winding transformers (star equivalent)
  - areas
- Isolated buses are removed, and each island gets one swing bus.
- An imported case opens in the Custom builder slot, where every study runs on it.
- Solar, wind, battery and HVDC converter devices, bus coordinates and original bus numbers survive a round trip. The round-trip tab proves that the re-imported case reproduces the original power-flow solution.

## Verification

The **Validation report** study now runs **35 checks**: the 22 original ones plus 13 new ones against closed-form references.
- Capacity expansion reproduces the screening-curve mix and total cost (to within 1e-4).
- The merit-order price equals the part-loaded unit's SRMC.
- The outage sampler reproduces the FOR, and the probability of two units being out reproduces FOR².
- LODF predicts the re-solved DC flows (to within 1e-12 MW).
- PTDF agrees with an AC power-flow increment (within 0.03).
- RAW round trips are exact on IEEE 39-bus, New Zealand and CIGRE MV.
- The three-winding star equivalent is correct.

All pass.

## Hardware connection and network control: worked cases

PowerScope can be operated from real or simulated hardware. LEDs follow the breakers, push-buttons switch lines, a knob sets the load and a meter shows a bus voltage. Open it with the **Hardware** button in the top bar. Every command below was tested on this build: the IEEE 9-bus results quoted are what PowerScope sent back.

**Three ways to connect** (choose one under *Device* in the Hardware window):

| Device | What you need | Address |
|---|---|---|
| Simulated panel | nothing: on-screen breakers, load knob, fault and reset buttons | – |
| Arduino (USB) | Arduino Uno/Nano/Mega, Chrome or Edge, `index.html` opened from disk | pick the serial port |
| Raspberry Pi / bridge | `pi_bridge.py` from **Download HIL kit (.zip)** on a Pi or PC, or your own program (see Case 4) | `ws://raspberrypi.local:8765` or `ws://localhost:8765` |

**Commands the device can send** (one per line, plain text or JSON such as `{"cmd":"TOGGLE","point":2}`):

| Command | Effect on the network |
|---|---|
| `OPEN n` / `CLOSE n` / `TOGGLE n` | operate panel point n. By default point n is branch n; change it in the **Mapping** tab |
| `TRIP Gn` / `RESTORE Gn` | take generator n out of service or back in |
| `LOAD pct` | set system load, 30–200 % (the knob sends 50–150 %) |
| `FAULT bus` | apply a fault at that bus (opens the fault study) |
| `CLEAR` / `RESET` | clear the fault / return to the default case |
| `SYNC` | power-plant view only: close the generator breaker through the sync check |
| `PING` | PowerScope answers `PONG` |
| `NAME=value` | shown as a measurement in the Hardware window, e.g. `A0=512` |

PowerScope streams telemetry back at 1–20 Hz:
`T t=0.000 f=60.000 V=1.040,1.025,… B=1,0,1,… G=1,1,1 L=100 P=1,0,1,1 M=0.70`.
This gives V per bus (pu), B breaker state per branch, G generator state, L load %, P panel points and M meter deflection. Events come as `EV OPEN 2`, `EV TRIP G2` and so on.

IEEE 9-bus panel points: 1 = transformer 1–4, 2 = line 4–5, 3 = line 5–6, 4 = transformer 3–6, 5 = line 6–7, 6 = line 7–8, 7 = transformer 8–2, 8 = line 8–9 (line 9–4 is branch 9, reachable after remapping). Generators: G1 hydro at bus 1, G2 thermal at bus 2, G3 thermal at bus 3.

### Case 1: no hardware, simulated panel (IEEE 9-bus)
1. Pick **IEEE 9-bus** and **AC power flow**. Open **Hardware → Simulated panel → Connect**.
2. Click breaker **2**: line 4–5 opens on the diagram. Bus 5 drops from 1.013 to **0.942 pu**.
3. Move the load knob to 120 %: bus 5 falls to **0.896 pu** (below 0.95, shown red). Click breaker 2 again: it recovers to **0.996 pu**.
4. Press **Fault button**: a fault is applied at bus 7 and the fault study opens. **Reset** returns to the default case.

### Case 2: Arduino panel over USB
1. In the Hardware window press **Download HIL kit (.zip)**. Upload `arduino/powerscope_hil/powerscope_hil.ino` with the Arduino IDE 2.
2. Wire the panel:
   - LEDs on D2–D5 (each with a 330 Ω resistor to GND)
   - push-buttons on D6–D8 and D12 to GND
   - a 10 kΩ potentiometer on A0
   - an optional meter or LED on D9
3. Open `index.html` **from disk** in Chrome or Edge. Choose **Hardware → Arduino (USB) → Connect**, pick the port, then press **Test**: the LEDs blink three times and the meter sweeps.
4. Use the panel. The LEDs show points 1–4 (lit = closed). Buttons D6–D8 toggle points 1–3. The knob sets load 50–150 %, and the meter shows |V| at bus 1. Pressing D12 faults bus 7; holding it for 1.5 s resets.
5. Try it on IEEE 9-bus: press the D7 button (point 2, line 4–5) and turn the knob up. Watch the LED go out and bus 5's voltage sag on screen.

### Case 3: Raspberry Pi panel over the network
1. Copy the kit's `raspberrypi` folder to the Pi and run `./install.sh`.
2. Start the bridge with `.venv/bin/python pi_bridge.py --gpio`:
   - LEDs on BCM 17, 27, 22 and 23
   - buttons on 5, 6 and 13
   - fault button on 19
3. Alternatively, use `--serial /dev/ttyACM0` to relay to an Arduino plugged into the Pi, and add `--log run.csv` to record telemetry.
4. In PowerScope choose **Hardware → Raspberry Pi / bridge**, enter `ws://raspberrypi.local:8765`, press **Connect**, then **Test**.

### Case 4: control the network from a Python script (automated test sequences)
`hil_example.py` (in this folder) acts as the bridge and plays a switching sequence:
- trip line 4–5
- raise load to 120 %
- restore the line
- trip and restore G2
- fault bus 7
- reset

It saves every telemetry frame to `hil_run.csv`.
```
pip install websockets
python3 hil_example.py
```
Then in PowerScope (opened from disk): **Hardware → Raspberry Pi / bridge → `ws://localhost:8765` → Connect**. Results on IEEE 9-bus:

| After command | Load | V at bus 5 (pu) | Breakers | Generators |
|---|---|---|---|---|
| start | 100 % | 1.013 | all closed | 1,1,1 |
| `OPEN 2` | 100 % | 0.942 | line 4–5 open | 1,1,1 |
| `LOAD 120` | 120 % | 0.896 | line 4–5 open | 1,1,1 |
| `CLOSE 2` | 120 % | 0.996 | all closed | 1,1,1 |
| `TRIP G2` | 120 % | 0.986 | all closed | 1,0,1 |
| `RESTORE G2` | 120 % | 0.996 | all closed | 1,1,1 |
| `RESET` | 100 % | 1.013 | all closed | 1,1,1 |

Edit `SEQUENCE` in the script to run your own scenarios, for example N-1 sweeps with a reading after every switching step.

### Case 5: hardware with the new studies
The hardware edits the live network, and the open study re-runs after every command:
- **Transfer capability**: on IEEE 9-bus at 80 % load, ATC is 54 MW with all lines in service. If a panel button opens point 1 (transformer 1–4), bus 1 is islanded. The study then says distribution factors need one AC island; closing the point brings the result back.
- **Production cost, PASA and market** re-run in under a second, so a `TRIP Gn` shows its effect on annual cost, LOLE or prices almost at once.
- **Capacity expansion** takes about 5 s per run, so it is not suited to live panel use. Change the network first, then run it.

### Case 6: power-plant view
Open **Power plant**: the same panel then operates the generating unit.
- Point 1 is the generator breaker 52G; closing it is supervised by sync check 25.
- Point 2 is the field breaker 41, point 3 the turbine latch/trip, point 4 the line breaker.
- The knob sets the MW set-point, `SYNC` closes 52G through the sync check, and the meter shows MW.

**Safety.** The kit is for low-voltage teaching hardware only. Never connect PowerScope outputs to real protection or switchgear control circuits.

## Modelling notes and limits

- Costs come from the existing PowerScope fleet data (`PSRenew.ensureFleet`). Each thermal unit's fuel price is backed out so that its marginal cost equals the case cost. Fuel type comes from the unit name and cost rank. Heat rates, emission factors, FOR, MTTR, minimum up time and maintenance weeks are typical values for each fuel.
- Planning studies are copper-plate (one price zone); the production-cost study screens line flows but does not enforce them. Network-constrained nodal dispatch with LMPs stays in **Optimal dispatch · UC · SCOPF** (24 h).
- Unit commitment in the 8760 h model is a priority-list heuristic, not a MIP. The expansion LP is linear (no integer builds) and myopic between investment years.
- The New Zealand model has two AC islands, so PTDF-based studies explain that the HVDC link sets the inter-island transfer.
- PSS®E RAW import does not model DC lines, FACTS devices or induction machines. Each of these is reported and skipped. Dynamic data export is GENCLS only.
- PSS®E is a registered trademark of Siemens; PLEXOS of Energy Exemplar. This build reads and writes the published RAW format; it is not affiliated with either.

## Files

> Seeing only 59 studies? Make sure you opened this folder's `index.html`, not an older copy or the old GitHub Pages site, then hard-refresh (Ctrl+F5). The PDF user guide describes the original 59 studies; this README covers the 8 new ones.

Everything sits in one folder:

| File | Contents |
|---|---|
| `index.html` | the app: open it in a browser |
| `plan_engine.js` | `PSPlan`: profiles, fleet model, 8760 h dispatch, outage sampling, maintenance, representative days, expansion LP, adequacy Monte Carlo |
| `psse_engine.js` | `PSPSSE`: sensitivities, FCITC, AC transfer, RAW v33 writer, RAW v29–v35 reader, layout |
| `plan_studies.js` | the six Planning & markets studies |
| `psse_studies.js` | transfer capability, RAW import/export, the extra validation checks |
| `build.py` | after editing a `.js` file, rebuilds `index.html` in place (replaces the previously injected code) |
| `hil_example.py` | example controller: drives PowerScope over the hardware link and logs telemetry (Case 4) |
| `PowerScope_v1.2.1_README.pdf`, `LICENSE` | the original user guide and licence |

`index.html` is the only app file and already contains everything (67 studies, with a **Planning & markets** category). The `.js` files are only needed to edit and rebuild:

```
python3 build.py
```

The engines reuse PowerScope's own LP solver (`PSLP`), power flow (`PSPowerFlow`), DC sensitivities (`PSDispatch.sensitivities`) and chart and diagram components, so results, figures (PNG/TIFF at 150–600 DPI) and CSV export behave exactly like the built-in studies.
