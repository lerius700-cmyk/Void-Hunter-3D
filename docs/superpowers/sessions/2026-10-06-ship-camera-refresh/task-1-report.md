# Task 1 report — V-tail geometry

## Status
DONE_WITH_CONCERNS

## Diff summary
Applied Change 1 (inserted V-tail fins block between `canopy(0, 0.5, 0.9)` and the engine positions comment) and Change 2 (replaced the `enginePositions` array so the inboard pair now lives at `(±0.40, -1.10, -0.08)` — inside the V-tail roots — while the outboard pair stays at `(±1.10, -0.95, -0.08)`). The downstream cylinder/ring/core loop was left alone. Outboard-of-scope chassis (`vulcan`, `lance`, `wraith`, `titan`) and enemy hulls were not touched. Aim-check reported 9/9 PASS, no regressions, no page errors.

## Verification evidence
- `npx tsc --noEmit` — **0 lines of output** (silent success; 0 errors).
- `npx vite build` — exit 0, `✓ 45 modules transformed.`, `✓ built in 951ms`; produced `dist/index.html` (1.61 kB), `dist/assets/index-is-glcWi.js` (227.20 kB), `dist/assets/three-7bhRIAot.js` (490.46 kB), `dist/assets/style-CNqDFqcg.css` (15.16 kB).
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-vtail` — `=== SUMMARY === 9/9 checks passed` (shots: aimcheck-vtail). Individual checks: cam-back-to-46, playfield-in-frame, enemies-face-down, nose-tracks-pointer (worst 5.4° across 7 targets), shots-leave-along-nose, ship-on-cursor, laser-beam-aligned, playfield-not-black, no-page-errors.
- Visual capture: `F:\AI\MM\void-hunter-3d\vtail-out\vtail-zoom.png` (114,877 bytes, 760×760). Two diverging fins clearly visible at the rear of the arwing, fuselage spike between them.
- Progress log: `task 1 v-tail geometry complete, 2026-10-06T19:01:28-05:00` appended to `docs/superpowers/progress.log`.

## Concerns
1. **Engine glow rings sit near the lower edge of the zoom window.** The capture's 190×190 clip is centred on the cursor (canvas `x + 0.5w, y + 0.85h`) and shows the V-tail fins clearly, but the engine ring positions are at `ey - 0.30 = -1.40` on each fin — just at or below the bottom of the 190-px crop. The geometry is correct per spec (`engines.push({ x: ex, y: ringY, z: ez })` is unchanged and uses the new positions), and aim-check confirms all 4 glow points are live and being read by the engine anchor system, but the visual capture does not unambiguously show the two engine rings — the fins are crisp, the rings are clipped/edge-of-frame. If Task 2 (palette) or Task 3 (camera) wants a more readable V-tail+engines screenshot, the zoom window can be recentred or the ring offset (`ey - 0.30`) can be revisited; geometry itself matches the brief exactly.
2. **No regression observed.** Aim-check is at 9/9 (was 9/9 before this task per the plan's binding statement), enemies still face-down, all 7 shot-direction samples within tolerance. Aim-check shot log confirms inboard engine positions at the new `y=-1.10` are firing and producing the expected shot angles.
3. **Cleanup note.** Four intermediate verification text files (`tsc-out.txt`, `vite-build-out.txt`, `aimcheck-out.txt`, `vtail-capture-out.txt`) were left in place — the trash tool is blocked in this turn. They are empty or contain only the verification lines quoted in this report. They do not affect build/runtime. The required `tools/tmp-vtail.mjs` was deleted as instructed.