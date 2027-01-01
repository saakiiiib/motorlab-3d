# MotorLab 3D

An interactive 3D brushless DC (BLDC) motor lab for learning electromechanics
and thermal failure. It runs in the browser as a static site on GitHub Pages:
https://saakiiiib.github.io/motorlab-3d/

The goal: a first-time visitor on a phone sees the rotor turn, taps
**Stall demo**, and watches the windings overheat and trip, all within
30 seconds. The reference motor is the Maxon EC-4pole 30, 200 W, 24 V
(#305013).

Full spec: [`docs/MotorLab_3D_Blueprint.md`](docs/MotorLab_3D_Blueprint.md)
(v1.3). Progress: [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Honest scope

- Averaged, reduced-order model: a DC-equivalent (q-axis) ODE with derived
  sinusoidal phase currents. No PWM switching and no FEA.
- Ideal two-way drive with no current limit. A real controller would limit
  the 235 A stall current.
- Braking current flows back into the supply, which is assumed to absorb it.
- Two-node lumped thermal model with one fitted number (`kh = 0.5`, fitted,
  not from the datasheet).
- The 155 °C trip is this lab's protection feature. The datasheet gives
  155 °C as the maximum winding temperature.
- The 6-coil cutaway is a schematic teaching model, not Maxon's internal
  construction.
- Field arrows show stator field direction, not a flux density map.
- No "first" or "best" claims.

## Develop

```bash
npm install
npm run dev
npm test
npm run build
```

### Regenerating the 3D motor model

The 3D motor asset (`public/models/motor.glb`) is generated reproducibly with
Blender 4.2 LTS from `assets-src/blender/build_motor.py`:

```bash
blender -b -P assets-src/blender/build_motor.py
```

Stack: Vite + TypeScript + Three.js + uPlot + Vitest. No UI framework; single
reproducible Blender-generated `public/models/motor.glb` model.

## License

MIT — see [LICENSE](LICENSE).
