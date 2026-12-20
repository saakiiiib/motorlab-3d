# MotorLab 3D — Progress

Living phase checklist (updated every phase). Blueprint: `docs/MotorLab_3D_Blueprint.pdf` (v1.1).

- [ ] Phase 1 — Setup: Vite + TS + Vitest scaffold, `vite.config.ts` (base: './'), starter README, `src/scene/setup.ts`, `tests/smoke.test.ts`. Gate: `npm test` + `npm run build` exit 0, placeholder 3D scene renders.
- [ ] Phase 2 — Physics: complete `src/physics/` (Maxon preset, RK4 dt=5e-5 s, 3-phase/MMF, thermal trip) + `tests/physics.test.ts` (Tests 1–6). Gate: all 6 tests pass, zero non-physics imports in `src/physics/`.
- [ ] Phase 3 — 3D Motor: `src/scene/motorMesh.ts` procedural 6-slot / 4-pole cutaway (CCW A-B-C coils at k·60°, 4 magnets, shaft, removable casing). Gate: cutaway toggle works, rotor spins CCW for positive ω from physics state.
- [ ] Phase 4 — Visuals: `src/scene/fieldVisuals.ts` mechanical MMF arrow (θ + π/4), torque arrow, coil colors from (ia, ib, ic). Gate: MMF arrow locked 45° ahead of rotor N-pole, opposite coils identical color.
- [ ] Phase 5 — UI & Plots: `src/ui/controls.ts` (V, PWM, load, lock, cutaway) + `src/plots/` ring buffer + uPlot telemetry. Gate: 60 FPS, flat memory, smooth live plots.
- [ ] Phase 6 — Failures: stall & overdrive, emissive copper glow scaled by T, latched 155°C open-circuit trip + coast-down, manual reset UI. Gate: 24 V stall trips in ~15 s, current drops to 0, cools until manual reset.
- [ ] Phase 7 — Ship: GitHub Actions Pages workflow, README with honest scope + Maxon datasheet comparison table, 30 s demo recording. Gate: live GitHub Pages URL loads with zero 404s, tagged v1.0.0.
