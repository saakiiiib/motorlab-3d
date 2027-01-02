# Maxon EC-4pole 30 (#305013): slotless 2D nonlinear magnetostatic FEA

The owner chose a slotless rerun. This folder now holds the **slotless (air-gap winding)** model, which matches the real EC-4pole 30. The earlier slotted 4-pole/6-tooth model is preserved unchanged in `slotted/` (scripts, `export/fea.json`, and `shots/`).

## Tooling

- Gmsh 4.13.1 + GetDP 3.5.0, 2D Az nonlinear magnetostatics, Newton-Raphson, M270-35A B-H curve.
- FEMM 4.2 was preferred but its installer download from femm.info returned HTTP 409, so the native Linux stack is used.
- Python 3.13 with numpy, scipy, matplotlib. About 135 s for the full run on 8 cores.

## Geometry (assumed; Maxon does not publish internal dimensions)

| Item | Value |
|---|---|
| Housing OD / length / shaft | 30.0 mm / 64.0 mm / 5.0 mm |
| Rotor back-iron OD | 10.0 mm (R 5.0 mm) |
| NdFeB N42H magnets | R 5.0 to 9.0 mm (4.0 mm thick), 80 deg arc, Br 1.26 T, mur 1.05 |
| Mechanical clearance | 0.25 mm |
| Air-gap winding | R 9.25 to 10.75 mm (1.5 mm thick), 12 bands of 30 deg |
| Smooth stator back-iron ring | R 10.75 to 14.4 mm (3.65 mm), no teeth |
| Turns | 12 per coil, 2 coils per phase in series (24 per phase), calibrated |
| Active stack length | 47.28 mm, calibrated (housing 64 mm) |

Winding layout matches the app: coil sides of phases A (0/180 deg), B (60/240 deg), C (120/300 deg), with the blueprint section 3.5 current convention. Each phase coil spans 60 deg, with + and - sides in adjacent 30 deg bands, the same connection as the slotted model.

## Calibration

- Target K = 0.01370 N·m/A.
- FEA K at 10 A = 0.01378 N·m/A (**+0.62%**). The flux-linkage cross-check gives the same value.
- Line-to-line inductance: FEA **27.6 µH** vs datasheet **16.3 µH** (+69%). The 2D model omits end effects and the real winding layout is unknown, so this is reported, not fitted.

## Results

- Back-EMF at 10,000 rpm: phase waveforms carry a 25.0% third harmonic (phase THD 25.0%); the line-to-line voltage is nearly sinusoidal, THD **1.10%**.
- Cogging: **4.31 mN·m peak-to-peak** (slotted model: 48.98). Physically a slotless stator has zero cogging; the residual is numerical noise from remeshing at each rotor angle.
- Torque at 10 A: average 137.84 mN·m, ripple 6.59 mN·m peak-to-peak (**4.8%**).
- Stall at 235.3 A: average **3.241 N·m** vs linear 3.22 N·m (+0.7%); K drops only 0.1%, so saturation is negligible. Peak |B| stays near 2.0 T in the rotor back-iron.

## Export

`export/fea.json` (84 KB) uses the same schema as the slotted export, plus `"model": "slotless"`. Geometry keys now list winding radii instead of tooth dimensions.

## Rerun

```bash
cd /workspace/motorlab-fea
python3 run_all.py
python3 make_plots.py
```
