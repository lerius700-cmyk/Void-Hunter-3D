> **Movido el 2026-10-26** desde `.superpowers/sdd/2026-10-06-ship-camera-refresh/` (esa carpeta era scratch y estaba gitignoreada; ahora el historial es durable).

# SDD ledger — plan: F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md

> No git repo on this project, so commit hashes are replaced with summary lines. The record of WHAT changed is in `git`-less diffs captured in each task's report file.

Workspace: `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\`

## Task 3: Camera distance 60

**Status: complete (review clean, with one observation routed to Task 4)**
- `src/core/settings.ts:202` — `CAMERA_DISTANCE = 60` (was 46).
- `src/core/settings.ts:197–201` — framing-math comment updated to "60 @ 42° frames ~46 units".
- Aim-check 8/9 in the test rig (one of nine asserts a stale value, see T3-obs-1).
- Visual change verified: ship smaller, more void above/below the cyan border.

### Observation (routed to Task 4 audit)
- **T3-obs-1**: `tools/aim-check.mjs:111` asserts `Math.abs(cam.camZ - 46) < 0.5` — the test rig has a hardcoded camera-distance expectation. With `CAMERA_DISTANCE = 60` this assert fails by construction, dropping the aim-check to 8/9. The game itself is at the requested distance (`report.json` confirms `camZ: 60`). The fix is either: (a) parameterise the expected distance to read from `CAMERA_DISTANCE` (one-line change in the aim-check); (b) update the literal to `60` and add a comment that the harness is hardcoded to the current constant. This is exactly the kind of stale-harness assertion Task 4 should catch.

---

## Task 2: Palette retint

**Status: complete (review clean)**
- `src/render/geometry/Hulls.ts:60` — `PLAYER_TINT.arwing` updated to `hull: [235, 235, 245], accent: [60, 130, 240], trim: [40, 40, 80]`.
- Other chassis untouched.
- Aim-check 9/9, build clean, visual difference confirmed (brighter white hull + deeper blue accent on engine glow and trim).

---

## Task 1: V-tail geometry

**Status: complete (review clean)**
- `src/render/geometry/Hulls.ts:131-145` — V-tail fins inserted between the canopy and the engine loop.
- `src/render/geometry/Hulls.ts:154-159` — enginePositions table updated; inboard pair now at (±0.40, −1.10, −0.08).
- Aim-check 9/9, build clean, out-of-scope code untouched.

### Minor (deferred) — to be triaged at final review
- **T1-minor-1**: The 190×190 zoom capture (`vtail-out/vtail-zoom.png`) clips the engine glow rings — they sit at `ey − 0.30 = −1.40`, near the bottom edge of the crop. Fins are visible; rings are clipped. Capture-framing only; geometry is correct per brief. Fix at the end: recenter the zoom lower or expand the clip if a follow-up wants a definitive ring-buffer proof.
- **T1-minor-2**: Four intermediate verification files (`tsc-out.txt`, `vite-build-out.txt`, `aimcheck-out.txt`, `vtail-capture-out.txt`) were left in the project root by the subagent — the trash tooling was blocked in that turn. They contain only the verification lines quoted in `task-1-report.md`. Harmless.