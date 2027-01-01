# MotorLab 3D Rules for AI Coding Agents

1. **Session startup:** Read `AGENTS.md`, `docs/PROGRESS.md`, `docs/MotorLab_3D_Blueprint.md` (v1.3) and `git log --oneline -n 10` before editing.
2. **Scope:** Execute only the requested phase. Stop after committing and wait for the go-ahead.
3. **Stack and separation:** Vite, TypeScript, Three.js, uPlot and Vitest only. No React, Vue, or Redux. Exactly one hand-made 3D model is allowed: `public/models/motor.glb`, generated reproducibly from the committed Blender script `assets-src/blender/build_motor.py`. `src/physics/` is pure TypeScript with no Three.js, uPlot or DOM imports. No faked visuals: every animation reads from exported physics state.
4. **Physics invariants** (the blueprint has the full model):
   - SI units. Maxon EC-4pole 30 #305013, 24 V, 2 pole pairs, Kt = Ke = 0.01370.
   - RK4 with `dt = 5e-5 s`. Clamp real frame time to 50 ms, then apply `timeScale`.
   - Counterclockwise about +Z. Coils at k·60° (A: 0°/180°, B: 60°/240°, C: 120°/300°).
   - Two-node thermal model (winding and housing).
   - Load torque opposes motion and never drives the rotor.
   - Field angle is computed from `ia`, `ib`, `ic`.
   - Trip at 155 °C latches open circuit (current and torque zero). Manual reset only.
5. **Do not bend the checks:** Never loosen a test tolerance or change a constant to make a test pass. Stop and ask.
6. **Exit gate:** `npm test && npm run build` exit 0, then meet the phase gate in the blueprint, check off the phase in `docs/PROGRESS.md`, commit as `phase-N: <short summary>`, and stop.
