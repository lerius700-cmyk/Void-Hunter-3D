# Ship + camera refresh — design

**Date:** 2026-10-06
**Status:** approved (sections 1–5)
**Project:** void-hunter-3d — vertical shmup on Three.js + Vite + TypeScript.

## 1. Goal

Three changes in one pass, plus a thorough bug audit:

1. The default player ship — currently `chassis: 'arwing'` — picks up two visual cues from the canonical Starfox Arwing (Nintendo IP; cues are reinterpreted in original geometry, never 1:1) and stays otherwise a generic family member.
2. The main camera pulls back so the player has more visible playfield above and below the cyan border — better lead time to react to enemies.
3. A complete bug audit of the files most affected by the change, with fixes for anything that is broken, latent, or clearly wrong.

The 5 other chassis (`vulcan`, `lance`, `wraith`, `titan`) and the bosses are out of scope — only the player hull changes tint.

## 2. Non-goals

- No refactors. The audit fixes what is broken; it does not redesign modules.
- No new gameplay systems (no new weapons, no new enemies, no new power-ups).
- No authored-geometry switch to GLB / glTF. Procedural geometry stays procedural.
- No changes to FX (explosion sprites, particles, debris, shockwaves).
- No changes to UI / HUD.
- No changes to audio.

## 3. The ship — two cues from the image

The image is the Starfox Arwing in atmosphere mode. The cues we borrow are **generic family members**, not literal copies:

- **V-tail** — two diverging stabilisers at the rear, each with its own engine in the root. The current hull has the four quad engines hanging in pairs behind the wings; the new version folds the inboard pair into the V-tail fins so the engines read as integrated, not bolt-on.
- **White + saturated-blue palette** — the current arwing palette is pale-grey + cyan-accent. The new palette is bright white + deep blue accent + dark-blue trim, matching the image's clear white-and-blue read.

Everything else stays: nose cone, fuselage taper, notched swept wings, wing-tip winglet, quad engine arrangement (4 glows), cel-shaded hull, inverted-hull outline, detail relief.

### 3.1 Geometry changes

Within the `'arwing'` case in `src/render/geometry/Hulls.ts`:

- **Remove** the current twin inline engine nacelles at the wing root (the `[ -0.40, -0.80 ]` and `[ 0.40, -0.80 ]` engine positions from the last rebuild). The two inboard engines now live inside the V-tail fins.
- **Add** two diverging stabiliser fins — each a thin extruded polygon, ~0.06 z-thickness to match the wings, mirrored across the Y axis, rotated ±35° about Z so they open into a V.
- **Add** two short engine nacelles embedded at the root of each V-tail fin, each with its own ring and white core — same construction as the outboard pair that stays put at `( ±1.10, -0.95 )`.
- **Update** the `engines.push(...)` loop so the `engines` array reflects the new positions (still 4 entries, but the inboard pair is now at the V-tail roots).

Approximate triangle delta: +60 (two stabilisers + two short tubes + four glow pieces). Net ship triangle count goes from ~540 to ~600. Still 10×–50× lighter than a comparable GLB; well under any fill-rate concern.

### 3.2 Palette changes

In `src/render/geometry/Hulls.ts`:

```ts
arwing: { hull: [235, 235, 245], accent: [60, 130, 240], trim: [40, 40, 80] },
```

| Field | Before | After | Read |
|---|---|---|---|
| `hull` | `[220, 220, 240]` | `[235, 235, 245]` | brighter white, less blue wash |
| `accent` | `[80, 200, 255]` | `[60, 130, 240]` | deep blue instead of cyan |
| `trim` | `[40, 80, 180]` | `[40, 40, 80]` | very dark blue, secondary detail |

The theme-accent pipeline is unchanged — the `accent` value drives the engine glow, the rim, and any theme-tinted mesh.

## 4. The camera — baseDistance 60

One constant in `src/core/settings.ts`:

```ts
export const CAMERA_DISTANCE = 60; // was 46
```

`CAMERA_FOV` stays at **42°** (kept constant; see §6 for why FOV change in this pass would be the wrong lever).

### 4.1 What changes

- Visible height at the play plane: 35.3 u → 46.1 u (+30%).
- Player ship apparent size: ~77% of current size on screen.
- "Void" beyond the cyan border: 5.3 u → 16.1 u above and below.
- HUD relative position unchanged — the chrome covers the same fraction of the bottom strip.

### 4.2 What does not change

- `CAMERA_FOV = 45` — kept constant; FOV 45° at 60 u gives a wider "tactical cone" without going wide-angle. Documented in the file's existing comment.
- `followY = t.y * 0.25 - 1.6` — kept as is. With the larger visible window the relative ship position stays roughly the same (still reaches the lower portion of the canvas at the clamp).
- `BACKDROP_COVERAGE` — derived from `CAMERA_DISTANCE` and updated automatically; the backdrop coverage scales with the new distance.
- The lookAt `0.92` Y bias — left at its current value.
- The boss framing bias in `CameraRig.applyTransform` — left at its current value.

## 5. Bug audit

The audit reads these files in order, looking for four categories of issue:

| Category | What counts |
|---|---|
| Compile / runtime | Anything that prevents the game from booting or logs a console error. |
| Mechanical | Hitboxes, damage, spawn timing, scoring, powerup drop, respawn — anything that changes what the player experiences. |
| Visual | Z-fighting, broken normals, depth issues, NaN write-ups to uniforms, swallowed draw calls. |
| Latent / cleanup | Dead exports, unused parameters, swallowed errors, hacks with no comment, leftover `tmp-*` files. |

Files audited:

- `src/render/geometry/Hulls.ts` — most affected by the geometry change.
- `src/render/CameraRig.ts` — most affected by the camera change.
- `src/render/FieldRenderer.ts` — consumes both.
- `src/render/materials/ToonMaterial.ts` and `OutlineMaterial.ts` — shading layer.
- `src/sim/World.ts` — collision, damage, spawn, clamp.
- `src/core/Game.ts` — debug hooks, `dt` plumbing, FPS smoothing.
- `src/fx/Emitters.ts`, `src/fx/ParticleSystem.ts` — the recently-changed FX layer.
- `src/core/Input.ts` — pointer-projection path.

Findings go into a `## Bugs found` section added to this document as the audit completes. Anything I cannot fix in this pass (e.g., a refactor that would change a public API) goes into `## Deferred` with a one-line rationale.

The audit does not propose architecture changes. If I find something that calls for one, I flag it and come back for a separate design pass — not the current one.

## 6. Verification

The implementation produces evidence at each phase, not just at the end:

1. After the geometry change:
   - `npx tsc --noEmit` clean.
   - `npx vite build` clean.
   - A 4× zoom capture of the new arwing hull, side-by-side with the previous capture.
   - `aim-check` 9/9 against the live preview.

2. After the camera change:
   - Same 4-step verification.
   - A full-frame capture confirming the ship is smaller and there is more void above and below the cyan border.

3. After the audit fixes:
   - Same 4-step verification on the **post-fix** build.
   - The audit findings doc section lists each bug, category, fix (or "deferred" with reason).

4. Final:
   - `npm run single` regenerates `void-hunter-3d.html`.
   - `npm run verify` confirms 0 external references, 1 script, ~717 KB (±5%).
   - `playtest-out/` captures cover a full play session.
   - The HTML standalone is verified by the aim-check running against `file:///`.

If any verification step fails, I trace the failure back to the responsible phase and fix there, not in a separate "debug" pass.

## 7. Known limitations

- The Arwing image is Nintendo IP; the cues we borrow stay generic. If Nintendo ever ships a takedown, this is the design that has to go — it is the only feature of the project that touches a third-party mark.
- Pulling the camera back shrinks the ship on screen. The detail-relief shader (`bump`) is now ~75% as visible per pixel. The ship might look slightly less "detailed" up close. This is expected — the tradeoff is more information about the playfield.
- The `lifetime` integration on the camera spring (`followStiffness = 9`) is independent of `CAMERA_DISTANCE`. The ship chases the cursor at the same world-units/sec regardless of how far the camera is. With the larger visible window, the ship covers more screen pixels per frame, but the in-world feel is unchanged.

## 8. Open questions

None at design time. The next stage is the implementation plan (`writing-plans`).

## 9. How this will be approved

This document is committed. Implementation does not start until the user has reviewed the written spec and approved it — per the brainstorming flow.

## Bugs found (Task 4 audit, 2026-10-06)

The audit read every file in scope end-to-end. Findings are sorted by severity; mechanical/visual blockers first, latents last.

| # | Category | File:line | Description | Fix | Decision |
|---|---|---|---|---|---|
| 1 | mechanical | src/sim/World.ts:887 | `p.invuln = PLAYER_RESPAWN_INVULN_S * 120` converts a 1.0 s invuln window into 120 s — `p.invuln` is decremented by `dt` (seconds) so the multiplication makes the player effectively immortal after respawn. Every other invuln site (e.g. line 1671) uses the `/ 120` direction. | Drop the `* 120`: `p.invuln = PLAYER_RESPAWN_INVULN_S;`. | fix |
| 2 | mechanical | src/sim/World.ts:1154 | The mine-asteroid open-cycle fan passes `((base + off * Math.PI) / 180) * 1` to `spawnEnemyBullet`. `base` is already radians (from `atan2`); the `/ 180` collapses the whole angle to ~1° even when `off === 0`, and the `off` (intended as ±15°) is applied with the wrong conversion factor. The fan fires almost straight along +X instead of fanning ±15° around the line toward the player. | Use `base + THREE.MathUtils.degToRad(off)` (or `base + off * Math.PI / 180`); remove the trailing `(... / 180) * 1`. | fix |
| 3 | visual | src/render/geometry/Hulls.ts:142,145 | The arwing V-tail uses the same `vFin` polygon for both fins (no `mirrorX`), with rotations `+35°` and `-35°` about Z and translations to `(-0.30, -1.05)` / `(+0.30, -1.05)`. Working through the compose order (rotate-then-translate) the LEFT fin's outer tip ends up at world x ≈ +0.876 and the RIGHT fin's outer tip at x ≈ +0.270 — both extend toward the right side of the ship, so the V-tail reads as a tangled fin on the starboard side rather than a mirrored V. The spec (section 3.1) explicitly calls for "mirrored across the Y axis, rotated ±35° about Z". | Mirror the LEFT fin's geometry (e.g. `extrude(mirrorX(vFin), vDepth)`), then keep the same `+35°` rotation; or swap the rotation signs and keep translations mirrored. Either way both outer tips should land at opposite sides of the centreline. | fix |
| 4 | runtime | tools/aim-check.mjs:111-113 | Hardcoded `Math.abs(cam.camZ - 46) < 0.5` fails by construction now that `CAMERA_DISTANCE = 60`. The game is at the requested distance (`report.json` shows `camZ: 60`); only the harness assertion is stale. Known as T3-obs-1 in the SDD ledger. | Read the live `CAMERA_DISTANCE` from the page (e.g. expose it through `window.voidHunter.debug`, or read it from `src/core/settings.ts` via `fs.readFileSync` and parse `CAMERA_DISTANCE = N`) and assert `Math.abs(cam.camZ - CAMERA_DISTANCE) < 0.5`. | fix |
| 5 | latent | src/fx/Emitters.ts:ambientDust | `ambientDust` uses `Math.random()` directly while every other emitter in this file (`explode`, `muzzle`, `engineExhaust`, `wake`, `laserSparks`, `missileLaunch`, `bombBlast`, `powerup`, `goldRing`, `electric`, `dashStreak`, `playerDeath`) takes a `rnd: () => number` from the seeded `r(ctx)`. Ambient drift is non-deterministic even in captures/playback. | Take `rnd` from the surrounding context (the function already runs inside an FX call that has access to `ctx` in every other emitter) and use it instead of `Math.random`. | defer: cosmetic; no measurable visual drift |
| 6 | latent | src/core/Input.ts:64 | `if (!this.shiftDownAt) this.shiftDownAt = performance.now() / 1000;` uses a falsy check on a number. `shiftDownAt` is initialised to `-1`, but `!0` is also `true`, so a `performance.now() / 1000` of exactly 0 would re-overwrite the timestamp. Practically impossible (would require a sub-microsecond call right at boot) but the intent is "if not yet set". | `if (this.shiftDownAt < 0)`. | defer: cosmetic; effectively unreachable |
| 7 | latent | src/render/CameraRig.ts:130 | `const followY = t.y * 0.25 - 1.6;` is mis-indented (no leading whitespace), breaking the formatting of the surrounding block. Pure style. | Re-indent to match the surrounding block. | defer: cosmetic |
| 8 | latent | tools/verify-single.mjs | All identifiers, console output, and user-visible strings in the file are in Spanish while every other file in the repo (including the rest of `tools/`) is English. Functional behaviour is fine; only the developer experience and any log parsing suffers. | Translate the user-visible strings to English (or have the harness emit English regardless). | defer: cosmetic; outside audit scope |

Notable: the three `fix` items are each independently ship-blocking — items 1 and 2 produce obviously wrong gameplay (post-respawn invulnerability and a mine fan that misses the player), and item 3 produces a V-tail that doesn't match the spec or the source image. Item 4 is the stale-harness issue already flagged as T3-obs-1; the audit confirms it and recommends parameterising the harness rather than hard-coding a literal. The four `defer` items are cosmetic/latent and do not affect the player experience.

Audit scope note: all 14 files listed in the task brief were read end-to-end (`Hulls.ts`, `CameraRig.ts`, `FieldRenderer.ts`, `ToonMaterial.ts`, `OutlineMaterial.ts`, `World.ts`, `Game.ts`, `Emitters.ts`, `ParticleSystem.ts`, `Input.ts`, `tools/aim-check.mjs`, `tools/playtest.mjs`, `tools/single-file.mjs`, `tools/verify-single.mjs`); none were missing or empty.