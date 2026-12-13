# Task 4 report — Bug audit

- **Status**: DONE_WITH_CONCERNS

## Findings summary

- Total findings: **8** (4 `fix`, 4 `defer`).
- By category:
  - `mechanical`: 2 (both `fix`)
  - `visual`: 1 (`fix`)
  - `runtime`: 1 (`fix`, the T3-obs-1 stale harness assertion)
  - `latent`: 4 (all `defer`)
- By decision:
  - `fix`: 4 (World.ts:887 respawn invuln ×120; World.ts:1154 mine-fan `/ 180` collapse; Hulls.ts:142,145 V-tail mirror missing; tools/aim-check.mjs:111-113 stale camZ literal — known as T3-obs-1).
  - `defer`: 4 (Emitters.ambientDust `Math.random()`; Input.ts:64 falsy check on `shiftDownAt`; CameraRig.ts:130 mis-indented `followY`; verify-single.mjs Spanish strings).
- No `compile` findings (TypeScript and the GLSL preludes in the material shaders look coherent across the audited scope).

## Notable anomalies

Three independently ship-blocking bugs surfaced outside the known aim-check issue. (1) `World.ts:887` sets `p.invuln = PLAYER_RESPAWN_INVULN_S * 120`, which — because `p.invuln` is decremented by `dt` in seconds — turns the 1 s respawn window into 120 s. Every other invuln site uses the opposite `/ 120` conversion (frames → seconds). (2) `World.ts:1154` collapses the mine-asteroid fan to nearly zero angles: `((base + off * Math.PI) / 180) * 1` divides radians by 180 and applies the off-to-rad factor (`off * Math.PI`) without the `/ 180` it needed; the fan was meant to fire ±15° around the player-aim line but instead fires ~1° from +X. (3) `Hulls.ts:142,145` builds the arwing V-tail from the same unmirrored `vFin` polygon on both sides and translates it to `±0.30`; after the compose-order rotate-then-translate, the LEFT fin's outer tip lands at world x ≈ +0.876 (right of the centreline) and the RIGHT fin's outer tip at x ≈ +0.270 — both fins end up on the starboard side, so the V reads as a tangled fin instead of the mirrored V the spec (§3.1) calls for.

The audit also confirms T3-obs-1 in the ledger. The four deferred items are all cosmetic or latent: `ambientDust` bypassing the seeded RNG breaks playback determinism but produces no visible drift; `Input.ts:64` uses `!this.shiftDownAt` where `< 0` would be correct but is effectively unreachable; `CameraRig.ts:130` has a mis-indented `const followY` line; `verify-single.mjs` is written in Spanish while the rest of the project is English.

## Audit scope note

All 14 files listed in the task brief were read end-to-end:

- `src/render/geometry/Hulls.ts` (1012 lines)
- `src/render/CameraRig.ts` (194 lines)
- `src/render/FieldRenderer.ts` (647 lines)
- `src/render/materials/ToonMaterial.ts` (491 lines)
- `src/render/materials/OutlineMaterial.ts` (257 lines)
- `src/sim/World.ts` (1907 lines)
- `src/core/Game.ts` (1100 lines)
- `src/fx/Emitters.ts` (433 lines)
- `src/fx/ParticleSystem.ts` (536 lines)
- `src/core/Input.ts` (239 lines)
- `tools/aim-check.mjs`
- `tools/playtest.mjs`
- `tools/single-file.mjs`
- `tools/verify-single.mjs`

None were missing or empty. `tools/tmp-bottom.mjs` was not in scope and was not audited.

The `## Bugs found` section has been appended to `docs/superpowers/specs/2026-10-06-ship-camera-refresh-design.md` using the template from the brief. No source file was modified.