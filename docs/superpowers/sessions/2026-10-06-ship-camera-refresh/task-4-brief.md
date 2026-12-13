# Task 4 brief — Bug audit

> **Context.** You are implementing **Task 4 of 6** in the plan `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`. Tasks 1–3 (V-tail, palette, camera) are done. Tasks 5–6 follow. This task is **read-only**. Do NOT modify any source file. Your deliverable is a single markdown append: the `## Bugs found` section in the spec at `F:\AI\MM\void-hunter-3d\docs\superpowers\specs\2026-10-06-ship-camera-refresh-design.md`. Task 5 will apply the fixes.

> **Project root:** `F:\AI\MM\void-hunter-3d`

## Goal

Read every file the change touched (and the test harness), classify anomalies by category, and append a findings table to the spec. The change affected: `src/render/geometry/Hulls.ts` (V-tail + palette), `src/core/settings.ts` (camera distance). Files most affected — and most likely to surface bugs — are listed below.

## Binding

From the plan, the audit scope is the **files most affected by the change**, not the whole project. Read these:

- `src/render/geometry/Hulls.ts` — most affected (geometry + palette).
- `src/render/CameraRig.ts` — most affected (camera distance change).
- `src/render/FieldRenderer.ts` — consumes both.
- `src/render/materials/ToonMaterial.ts` — recently touched (detail relief).
- `src/render/materials/OutlineMaterial.ts` — outline shader.
- `src/sim/World.ts` — clamp, hitboxes, damage.
- `src/core/Game.ts` — debug hooks, FPS smoothing, dt.
- `src/fx/Emitters.ts`, `src/fx/ParticleSystem.ts` — recently-touched FX layer.
- `src/core/Input.ts` — pointer projection.
- `tools/aim-check.mjs`, `tools/playtest.mjs`, `tools/single-file.mjs`, `tools/verify-single.mjs` — verification harnesses (especially `aim-check.mjs` — see known-issue hint below).

You are not expected to audit:
- `node_modules/`, `dist/`, `.superpowers/`, `aimcheck-*/`, `playtest-*/`, `vtail-out/`, `thin-out/`, `bump-out/`, `boom-out/` (output dirs).
- Generated files.
- `docs/superpowers/plans/` or `docs/superpowers/specs/` (the docs themselves).

## Known issue to confirm (route to Task 5)

The previous subagent found and reported this. Confirm it exists, decide whether to classify it as `fix` or `defer`, and include it in the table.

> **`tools/aim-check.mjs:111-113`** asserts `Math.abs(cam.camZ - 46) < 0.5`. With `CAMERA_DISTANCE = 60` (set in Task 3), this assertion fails by construction and the aim-check drops to 8/9. The game itself is at the requested distance — `report.json` confirms `camZ: 60`. **Recommend `fix`** — parameterise the harness to read `CAMERA_DISTANCE` from the page (e.g. via `import('./dist/index-...js')` is not viable; read it from the served HTML's bundled JS, or simply update the literal to 60 and add a comment that the harness is hardcoded to the current constant and must be updated whenever the camera distance changes).

## Categories

For each finding, classify it:

- `compile` — TypeScript errors, missing symbols, things that prevent booting.
- `runtime` — errors logged at runtime (race conditions, swallowed exceptions).
- `mechanical` — gameplay-affecting: hitboxes, damage, spawn, scoring, respawn.
- `visual` — render glitches: NaN writes to uniforms, depth issues, normals, materials.
- `latent` — code that should be cleaned up: dead exports, unused params, swallowed errors with no comment, hardcoded magic numbers, leftover `tmp-*` files.

## Procedure

1. **Read each file in the audit scope end-to-end** (use the `read` tool with offset/limit for the big ones). Do not skip files — every one of them is in scope.

2. **For each anomaly you find, decide:**
   - **Category**: one of the five above.
   - **Severity**: `fix` (definitely should be fixed) or `defer` (real, but out of scope or low-value; explain why).
   - **Description**: one sentence.
   - **Fix**: one sentence (or "n/a" for `defer`).

3. **If you find NO anomalies** beyond the known aim-check issue, write exactly:

   ```markdown
   ## Bugs found (Task 4 audit, 2026-10-06)

   No additional bugs found beyond the T3-obs-1 stale harness assertion already noted in the SDD ledger.

   (T3-obs-1 is already in the ledger under the Task 3 entry; the audit confirms it.)
   ```

4. **Otherwise, write** the `## Bugs found` section as a markdown table. Use this template exactly:

   ```markdown
   ## Bugs found (Task 4 audit, 2026-10-06)

   | # | Category | File:line | Description | Fix | Decision |
   |---|---|---|---|---|---|
   | 1 | visual | src/.../src/foo.ts:42 | One-sentence description. | One-sentence fix. | fix |
   | 2 | latent | src/.../src/foo.ts:99 | One-sentence description. | n/a | defer: out of scope |
   | 3 | runtime | tools/aim-check.mjs:111 | Stale hardcoded camera-distance assertion fails after CAMERA_DISTANCE changed to 60. | Read the current constant from `dist/` (e.g. via a small regex on the served HTML, or read `src/core/settings.ts` directly) and compare against `cam.camZ`. | fix |
   ```

   Number rows starting from the highest-numbered observation already in the ledger if you want to dedupe — but simplest is to renumber starting at 1 in the audit's own table.

5. **Append the section** to `F:\AI\MM\void-hunter-3d\docs\superpowers\specs\2026-10-06-ship-camera-refresh-design.md`. Use the `edit` tool. Append after the existing content; do NOT modify the existing spec text.

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-4-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Findings summary**: total count, breakdown by category, breakdown by decision (fix vs defer).
- **Notable anomalies**: one paragraph on the most interesting findings (if any).
- **Audit scope note**: if any file in the audit scope you could not read or that was empty/missing, name it.

Return to your parent session with only:
- The status line.
- The findings summary (count + breakdown).
- The notable anomalies paragraph (or "no notable anomalies").
- Any audit-scope note.

Do NOT fix any code. Do NOT modify any file outside `docs/superpowers/specs/2026-10-06-ship-camera-refresh-design.md` (the spec append).