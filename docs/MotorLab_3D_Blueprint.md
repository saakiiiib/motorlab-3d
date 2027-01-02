# MotorLab 3D: Engineering Blueprint v1.3

This file replaces the v1.1 PDF. Where older text disagrees, this file wins.

## 1. Goal

A first-time visitor on a phone sees the rotor turn, taps **Stall demo**, and watches the windings overheat and trip, all within 30 seconds.

MotorLab 3D is an interactive 3D brushless DC (BLDC) motor lab for learning electromechanics and thermal failure. It runs in the browser as a static site on GitHub Pages.

### Honest scope (keep in the README and UI)

- Averaged, reduced-order model: a DC-equivalent (q-axis) ODE with derived sinusoidal phase currents. No PWM switching and no FEA.
- Ideal two-way drive with no current limit. A real controller would limit the 235 A stall current.
- Braking current flows back into the supply, which is assumed to absorb it.
- Two-node lumped thermal model with one fitted number (`kh`).
- The 155 °C trip is this lab's protection feature. The datasheet gives 155 °C as the maximum winding temperature.
- The 6-coil cutaway is a schematic teaching model, not Maxon's internal construction.
- Field arrows show stator field direction, not a flux density map.
- No "first" or "best" claims.

## 2. Rules for AI agents

1. One phase per request. Pass its gate, update `docs/PROGRESS.md`, commit as `phase-N: <summary>`, stop.
2. `src/physics/` is pure, deterministic TypeScript with no Three.js, uPlot or DOM imports.
3. No faked visuals. Every animation reads from `MotorOutputs`. Slow motion and fast forward change how fast simulated time runs, never the values.
4. Vite, TypeScript, Three.js, uPlot and Vitest only. No UI framework. Exactly one hand-made 3D model is allowed: `public/models/motor.glb`, generated from `assets-src/blender/build_motor.py`, with all motion driven by physics state.
5. Never loosen a test tolerance or change a constant to make a test pass. Stop and ask.
6. Use the file paths in section 7.

## 3. Physics (SI units)

| Kind | Names |
|---|---|
| State | `i`, `omega`, `theta`, `tWinding`, `tHousing`, `tripped` |
| Inputs | `vSupply` (0 to 36 V), `duty` (0 to 1), `loadTorque` (0 to 0.5 N·m), `lockedRotor` |
| Action | `resetTrip()` |

`theta` is not wrapped. Double precision is enough, and it keeps interpolation simple.

### 3.1 Equations

```text
R(Tw)        = R0 · (1 + α·(Tw − Tamb))
Veff         = duty · vSupply
L  · di/dt   = Veff − R(Tw)·i − K·ω
J  · dω/dt   = K·i − B·ω − τfriction
     dθ/dt   = ω
Cw · dTw/dt  = i²·R(Tw) − (Tw − Th)/Rwh
Ch · dTh/dt  = (Tw − Th)/Rwh + kh·B·ω² − (Th − Tamb)/Rha
```

`Tw` is the winding temperature and `Th` the housing temperature.

### 3.2 Load torque opposes motion

The load can slow or hold the rotor but never drive it. Choose the direction `d` once per step, before RK4:

| Condition | Result |
|---|---|
| `ω ≠ 0` | `d = sign(ω)` |
| `ω = 0` and `abs(K·i) > τL` | `d = sign(K·i)` |
| `ω = 0`, `abs(K·i) ≤ τL` and `τL > 0` | rotor held: `d = 0`, `dω/dt = 0` |
| `ω = 0`, `K·i = 0` and `τL = 0` | `d = 0`, rotor free |

Hold `τfriction = d·τL` constant through all four RK4 stages. After the step, if `τL > 0` and `ω·d < 0`, set `ω = 0`.

### 3.3 Locked rotor

`lockedRotor = true` forces `ω = 0` and holds `θ`.

### 3.4 Thermal trip

- After each step, if `Tw ≥ 155`, set `tripped = true` and `i = 0`.
- While tripped, the stator is open circuit: `i = 0`, `di/dt = 0`, all phase currents and torque are zero. Never trip by setting `Veff = 0`, because that brakes the motor.
- The rotor coasts and the motor cools.
- Only `resetTrip()` clears the latch. If `Tw` is still 155 °C or more, it trips again on the next step.
- The inductive energy `½Li²` is discarded at the trip instant.

### 3.5 Phase currents and stator field

```text
θe = p·θ          αe = θe + π/2
ia = (2/√3)·i·cos(αe)
ib = (2/√3)·i·cos(αe − 2π/3)
ic = (2/√3)·i·cos(αe − 4π/3)
```

Six coils sit at `φk = k·60°`, counterclockwise, with phases A, B, C, A, B, C. Opposite coils carry the same current.

```text
F2       = Σ ik · e^(j·2·φk)  =  2√3 · i · e^(j·αe)
mmfAngle = arg(F2) / 2
```

This gives `θ + π/4` for positive current and `θ + 3π/4` for negative (braking) current. **Compute `mmfAngle` from `ia`, `ib`, `ic`, not from `θ`.** Return `null` when `abs(i) < 0.05 A` and hide the arrows.

This is a 4-pole field, so draw four arrows: outward at `mmfAngle` and `mmfAngle + 180°`, inward at `+90°` and `+270°`. Rotor N poles are pulled toward the outward arrows.

With `Rs = R/2`, the copper loss `Rs·(ia² + ib² + ic²)` equals `i²·R` exactly.

**View convention:** +Z points at the viewer and positive rotation is counterclockwise. At `θ = 0`, rotor N poles are at 0° and 180°, S poles at 90° and 270°.

## 4. Motor preset: Maxon EC-4pole 30, 200 W, 24 V (#305013)

[Maxon product page](https://www.maxongroup.co.uk/maxon/view/product/motor/ecmotor/ec4pole/305013)

| Symbol | Value | Source |
|---|---|---|
| `R0` | 0.102 Ω | datasheet, phase to phase, 25 °C |
| `L` | 1.63e-5 H | datasheet, phase to phase |
| `K` (= Kt = Ke) | 0.01370 N·m/A | datasheet: 13.7 mNm/A, 697 rpm/V |
| `p` | 2 pole pairs | datasheet |
| `J` | 3.33e-6 kg·m² | datasheet: 33.3 g·cm² |
| `B` | K·I0/ω0 ≈ 5.664e-6 N·m·s/rad | derived: I0 = 723 mA at 16,700 rpm |
| `α` | 0.00393 /°C | copper |
| `Tamb` | 25 °C | chosen |
| `Rwh` | 0.209 K/W | datasheet, winding to housing |
| `Rha` | 7.4 K/W | datasheet, housing to ambient |
| `Cw` | 2.11 s / Rwh ≈ 10.10 J/K | derived from winding time constant |
| `Ch` | 1180 s / Rha ≈ 159.5 J/K | derived from motor time constant |
| `kh` | 0.5 | **fitted, not from the datasheet** |
| `Ttrip` | 155 °C | datasheet maximum winding temperature |

**Why `kh` exists.** `B·ω²` is friction plus iron loss, and the model assumes only part of it heats the housing. The datasheet lists 7.61 A as the maximum continuous current. With `kh = 0.5`, the model settles at about 152 °C at 7.61 A and 16,100 rpm. With copper loss alone it would settle at only 80 °C.

### Datasheet comparison (goes in the README)

| Quantity at 24 V, 25 °C | Model | Datasheet | Difference |
|---|---|---|---|
| No-load speed | 16,677 rpm | 16,700 rpm | −0.14% |
| Stall current | 235.3 A | 236 A | −0.30% |
| Stall torque | 3.22 N·m | 3.24 N·m | −0.5% |
| Shaft torque at 7.61 A, 16,100 rpm | 94.7 mNm | 95.6 mNm | −0.9% |

The continuous temperature is not listed here because `kh` was fitted to it.

## 5. Time, rendering and plots

### Integrator

- RK4 with fixed `dt = 50 µs`.
- Each frame: clamp the real frame time to 50 ms, multiply by `timeScale`, add to an accumulator, run whole steps, keep the remainder.
- Render `θ` interpolated between the last two states.
- Allocate no objects or arrays per step.

### Speed presets

| Preset | `timeScale` | What the user sees |
|---|---|---|
| Slow-mo (default) | 1/500 | spin-up and rotation, about 0.56 rev/s at no load |
| Stall | 1/10 | locked rotor trips in about 3 s |
| Real | 1 | after a trip, winding drops below 60 °C in about 3 s |
| Fast | 50 | 0.5 N·m load trips in about 2 s, 36 V no load in about 1 min |

At 50x a 60 FPS frame runs about 17,000 steps. Test this on a real phone.

**Stall demo button:** reset to a cold motor, set 24 V, duty 1, load 0, lock the rotor, select Stall. When it trips, switch to Real.

**Aliasing:** if the rotor turns more than 30° between rendered frames, show "Too fast to see, use slow-mo".

### Plots and visuals

- Ring buffer of 300 samples: 10 s of screen time at 30 Hz.
- Panels: RPM, current, torque, back-EMF, winding and housing temperature.
- Label the x axis as screen time. Show the active speed preset and a simulated-time readout.
- Coil color: red for positive current, blue for negative, full color at 30 A.
- Copper glow scales with `tWinding` from 25 to 155 °C.
- Layout works at 380 px width with touch orbit.

## 6. Tests (`tests/physics.test.ts`)

"α = 0" means resistance stays at `R0`.

| # | Test | Setup | Pass criterion |
|---|---|---|---|
| 0 | Smoke (`tests/smoke.test.ts`) | Phase 1 | `npm test` exits 0 |
| 1 | Ideal no-load | B = 0, α = 0, 24 V, 0.1 s | `ω` within 0.1% of `V/K` |
| 2 | Damped no-load | α = 0, 24 V, 0.1 s | `ω` within 0.1% of `K·V/(K² + R0·B)` |
| 3 | Locked stall | α = 0, locked, 24 V, 5 ms | `i = V/R0` and `τ = K·V/R0` within 0.1%, `ω === 0` |
| 4 | Energy balance | 24 V, load 0.05, 0 to 0.15 s, trapezoidal sum | `∫V·i dt = Δ(½Li²) + Δ(½Jω²) + ∫(i²R + Bω² + τL·abs(ω)) dt` within 0.1% |
| 5 | Field and copper loss | sweep θ with i = +10 A and −10 A | `F2` matches section 3.5 (phase `αe` or `αe + π`); `mmfAngle` is `θ + π/4` or `θ + 3π/4` (mod π); opposite coils equal; copper loss equals `i²R` within 1e-9 |
| 6 | Load never reverses | load 0.05: spin 0.1 s, then (a) duty 0 for 1 s, or (b) tripped for 1 s; (c) from rest at duty 0.001 | (a), (b): `ω ≥ 0` every step, ends at exactly 0. (c): `ω === 0` always |
| 7 | Trip and cool | cold, locked, 24 V; after trip unlock and run 10 s | trips between 0.25 and 0.40 s; `i === 0`, `τ === 0`; `Tw` falls every step and is under 45 °C at 10 s; stays tripped until `resetTrip()` |
| 8 | Thermal energy | same run as test 7 | `∫(i²R + kh·Bω²) dt = Cw·ΔTw + Ch·ΔTh + ∫(Th − Tamb)/Rha dt` within 0.1% |
| 9 | Continuous rating (calibration) | solve steady state at 7.61 A, 16,100 rpm | `Tw` between 150 and 155 °C; both temperature derivatives under 1e-9 |
| 10 | Frame clamp | advance with frame time 5 s, `timeScale` 1 | simulated time at most 50 ms + `dt` |

## 7. Repository structure

```text
motorlab-3d/
├── .github/workflows/deploy.yml   build and deploy dist/ to GitHub Pages
├── assets-src/blender/
│   └── build_motor.py             reproducible Blender script -> public/models/motor.glb
├── public/models/
│   └── motor.glb                  hand-made schematic Maxon EC-4pole 30 GLB
├── docs/
│   ├── MotorLab_3D_Blueprint.md   this spec
│   └── PROGRESS.md
├── src/
│   ├── main.ts                    frame loop, time scale, wiring
│   ├── styles.css
│   ├── physics/                   types, presets, model, integrator, index (.ts)
│   ├── scene/                     setup, motorMesh, fieldVisuals (.ts)
│   ├── plots/                     ringBuffer, plots (.ts)
│   └── ui/controls.ts
├── tests/                         smoke.test.ts, physics.test.ts
├── AGENTS.md  README.md  LICENSE  index.html  .gitignore
├── package.json                   "test": "vitest run", "build": "tsc --noEmit && vite build"
├── tsconfig.json
└── vite.config.ts                 base: './'
```

## 8. Roadmap

Before Phase 1, the repo owner sets GitHub **Settings → Pages → Source** to **GitHub Actions**.

| Phase | Deliverables | Gate |
|---|---|---|
| 1. Scaffold and deploy | Vite + TS + Vitest, placeholder 3D scene, README with scope, MIT license, Pages workflow | tests and build pass; live URL loads with no 404s |
| 2. Physics | `src/physics/`, tests 1 to 10 | all pass; no rendering imports |
| 3. Playable slice | simple rotor disc with 4 magnets, current plot, temperature readout, speed presets, lock, reset, Stall demo | on a phone, rotation is visible in slow-mo and the demo trips in about 3 s; tag `v0.1` and show one person |
| 4. Cutaway | `motorMesh.ts`, schematic 6-coil stator, removable casing | cutaway toggle works; counterclockwise for positive `ω` |
| 5. Field visuals | coil colors, four field arrows, torque arrow, glow | arrows follow the currents, including braking |
| 6. Full UI and plots | voltage, duty and load sliders, all plots, phone layout | 60 FPS on a laptop; flat memory over 5 minutes |
| 7. Ship | comparison table, demo recording, tag `v1.0.0` | a first-time visitor meets the goal in section 1 |

## 9. Changes from v1.1

| v1.1 problem | v1.2 fix |
|---|---|
| Constant load torque could spin the motor backwards | load opposes motion (3.2) |
| Scaled heat capacity gave a 67 minute cooling time constant | two-node model from datasheet values (3.1, 4) |
| 7.61 A predicted 80 °C, though it is the rated maximum | `kh` fit (4) |
| Motion was too fast to see | speed presets (5) |
| Field arrow was wrong for negative current | computed from phase currents (3.5) |
| Coasting test started with a rotor already at rest | separate tests 6 and 7 |
| Deployment came last | deploy in Phase 1, playable slice in Phase 3 |

## 10. Changes from v1.2 to v1.3

- Allowed a single hand-made 3D model (`public/models/motor.glb`), generated reproducibly from `assets-src/blender/build_motor.py`, replacing purely procedural Three.js motor primitives for realistic PBR materials and wound-coil geometry while keeping all motion and thermal visuals strictly driven by exported physics state.

---

## v1.4 Additions (Phase 5)

- **Color separation:** Rotor magnets use muted neutral nickel-plated metal with small N/S medallions; coil current uses warm amber (+I) and cyan/teal (−I) with crimson-red thermal glow so magnet polarity and coil current never clash.
- **Start-up demo & Torque–Speed explainer:** Dedicated Start-up demo (cold 0 → 16,700 rpm at 24 V) paired with a live torque–speed line and moving operating-point dot showing why starting torque peaks at ω = 0 (no back-EMF ⇒ i = V/R).
- **Back-EMF explainers:** Live voltage-budget bar (V = i·R + K·ω + L·di/dt) and per-phase back-EMF trace driven by a calibrated slotless 2D nonlinear FEA (`public/data/fea.json`, scripts in `fea/`). The runtime ODE keeps linear K, which the slotless FEA confirmed up to stall (3.24 vs 3.22 N·m).
