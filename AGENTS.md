# MotorLab 3D Rules for AI Coding Agents

1. **Session Startup:** Read `AGENTS.md`, `docs/PROGRESS.md`, `docs/MotorLab_3D_Blueprint.pdf` (v1.1), and `git log --oneline -n 10` before editing. Cross-reference `docs/PROGRESS.md` and git log to see what is done and what comes next.
2. **Scope:** Execute ONLY the explicitly requested phase. Stop after committing and wait for user go-ahead.
3. **Stack & Separation:** Vite + TypeScript + Three.js + uPlot + Vitest only. No React, Vue, Redux, or external 3D model files. Physics in `src/physics/` is pure TypeScript with ZERO Three.js/uPlot/DOM imports. No faked visuals — every animation reads directly from exported physics state.
4. **Physics Invariants:** SI units, Maxon EC-4pole 30 (#305013, 24 V, polePairs=2, Kt=Ke=0.01370), RK4 dt=5e-5 s, frame clamp 50 ms. CCW +Z rotation, coils at k*60° (A: 0°/180°, B: 60°/240°, C: 120°/300°). Mechanical MMF angle = theta + pi/4. Thermal trip at 155°C latches open-circuit (i=0, ia=ib=ic=0, tau=0), manual reset only.
5. **Exit Gate:** `npm test && npm run build` exits 0 -> check off phase in `docs/PROGRESS.md` -> commit as `phase-N: <short summary>` -> STOP.
