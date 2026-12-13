# Ship + camera refresh — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a V-tail + white/blue palette cue to the default player hull, pull the camera back to `baseDistance = 60`, and fix any bug the audit uncovers. Verification via aim-check 9/9, playtest 0 errors, single HTML ~717 KB.

**Architecture:** Three small changes (geometry, palette, camera) sequenced by file. Each is its own task with a tight verification step. The bug audit is a separate read-only task that produces a findings list in the spec; a follow-up fix task applies each finding.

**Tech Stack:** Three.js r160 (project pins `^0.160.1`), Vite 5, TypeScript 5.6, no new dependencies.

---

## Global Constraints

These apply to every task unless a task explicitly overrides one. Copied verbatim from the spec `docs/superpowers/specs/2026-10-06-ship-camera-refresh-design.md`.

- `CAMERA_DISTANCE = 60` (was 46); `CAMERA_FOV = 42` (unchanged).
- `PLAYER_TINT.arwing = { hull: [235, 235, 245], accent: [60, 130, 240], trim: [40, 40, 80] }`.
- The `'arwing'` case ends with **4 quad engine glows** total; the inboard pair moves into the V-tail roots.
- The `'vulcan'`, `'lance'`, `'wraith'`, `'titan'` chassis and all four bosses are **not touched**.
- No new dependencies, no refactors, no GLB/glTF, no FX changes, no HUD changes, no audio changes.
- Aim-check must report 9/9 after every task that touches `Hulls.ts`, `settings.ts`, or `CameraRig.ts`.
- The project has no git repo — `commit` steps become `echo "task N complete, $(date -Iseconds)" >> docs/superpowers/progress.log` instead.

---

## File Structure

| File | Modified by | Responsibility |
|---|---|---|
| `src/render/geometry/Hulls.ts` | Tasks 1, 2 | The default player hull: V-tail + palette. |
| `src/core/settings.ts` | Task 3 | `CAMERA_DISTANCE` constant. |
| `src/render/CameraRig.ts` | Task 4 (no change expected — read-only audit) | Camera follow, lookAt, framing. |
| `src/sim/World.ts` | Task 4, possibly 5 | Clamp, hitboxes, damage. |
| `src/core/Game.ts` | Task 4, possibly 5 | Debug hooks, FPS smoothing, dt. |
| `src/fx/Emitters.ts` | Task 4, possibly 5 | The recently-touched FX layer. |
| `src/fx/ParticleSystem.ts` | Task 4, possibly 5 | The recently-touched FX layer. |
| `src/render/materials/ToonMaterial.ts` | Task 4 | Cel shading, recently-touched (relief feature). |
| `src/render/materials/OutlineMaterial.ts` | Task 4 | Inverted-hull outline. |
| `src/core/Input.ts` | Task 4 | Pointer projection (recently fixed). |
| `docs/superpowers/specs/2026-10-06-ship-camera-refresh-design.md` | Tasks 4, 5 | Bug findings are appended to §10. |

---

### Task 1: V-tail geometry — integrated inboard engines

**Files:**
- Modify: `src/render/geometry/Hulls.ts:131-156` (the `'arwing'` case, current 4-engine quad block).

**Interfaces:**
- Consumes: `extrude`, `cyl`, `torus`, `mirrorX`, `paint`, `shadeRgb` — all already imported in the file.
- Produces: updated `engines` array with 4 entries: outboard pair at the current `( ±1.10, -0.95, -0.08 )` plus the **new** inboard pair at the V-tail roots (specifics below).

**Geometry of each V-tail fin** — a thin extruded polygon mirroring the wing construction, but smaller:

```
const fin: V2[] = [
  [0.00,  0.30],  // root leading (joined to fuselage at the rear)
  [0.55, -0.40],  // mid leading, sweeping out and back
  [0.70, -1.05],  // tip
  [0.05, -0.95],  // root trailing
];
const vDepth = 0.06;          // matches the wing plate thickness
```

Each fin is placed at `pos: [-0.30, -1.05, -0.02]` (left) and `mirrorX`'d at `pos: [+0.30, -1.05, -0.02]` (right), then rotated ±35° about Z around its own centre so the two fins open into a V.

**Engine placement — inboard pair moves into the V-tail roots:**

The current inboard pair at `( ±0.40, -0.80, -0.08 )` is removed. The new inboard pair lives at the root of each V-tail fin:

```
const inboardEnginePositions: [number, number, number][] = [
  [-0.40, -1.10, -0.08],
  [ 0.40, -1.10, -0.08],
];
```

The outboard pair stays where it is at `( ±1.10, -0.95, -0.08 )`.

- [ ] **Step 1: Add the V-tail fins before the engine loop**

In the `'arwing'` case, between the current `body.push(canopy(...))` line and the current `// Quad engines:` comment, add:

```ts
      // V-tail: two thin diverging stabilisers, each with an integrated engine.
      // Geometry matches the wing's plate-thin construction (0.06 extrude) so
      // the silhouette stays consistent end-to-end.
      const vFin: V2[] = [
        [0.00,  0.30],
        [0.55, -0.40],
        [0.70, -1.05],
        [0.05, -0.95],
      ];
      const vDepth = 0.06;
      const vFinL = extrude(vFin, vDepth);
      xform(vFinL, { pos: [-0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad( 35)] });
      const vFinR = extrude(vFin, vDepth);
      xform(vFinR, { pos: [+0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad(-35)] });
      body.push(paint(vFinL, paint3), paint(vFinR, paint3));
```

(The `THREE` reference is already imported at the top of the file.)

- [ ] **Step 2: Replace the engine positions table**

Replace the existing:

```ts
      const enginePositions: [number, number, number][] = [
        [-0.40, -0.80, -0.08],
        [ 0.40, -0.80, -0.08],
        [-1.10, -0.95, -0.08],
        [ 1.10, -0.95, -0.08],
      ];
```

with:

```ts
      // Inboard pair lives inside the V-tail fins, outboard pair stays where
      // it is. Same 4 glows, same quad read, but the engines are integrated
      // into the tail fins instead of hanging in pairs behind the wings.
      const enginePositions: [number, number, number][] = [
        [-0.40, -1.10, -0.08],
        [ 0.40, -1.10, -0.08],
        [-1.10, -0.95, -0.08],
        [ 1.10, -0.95, -0.08],
      ];
```

- [ ] **Step 3: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors, build succeeds.

- [ ] **Step 4: Aim-check against the preview**

Start a preview server on port 4173 (or 4174 if 4173 is taken):

```bash
cd F:\AI\MM\void-hunter-3d
npx vite preview --port 4173
```

(If 4173 is taken, use `--port 4174` and pass that URL to the next command.)

Run the aim-check:

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-vtail
```

Expected: `9/9 checks passed`. If anything regresses, fix it before committing.

- [ ] **Step 5: Visual capture of the new hull**

Take a 4× zoom capture of the player ship and confirm the V-tail is visible. Sample script (save as `tools/tmp-vtail.mjs`, delete after use):

```js
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = 'vtail-out';
const PORT = process.env.PORT ?? '4173';
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await mkdir(OUT, { recursive: true });
await page.goto(`http://localhost:${PORT}/?capture=1`, { waitUntil: 'load' });
await page.waitForSelector('canvas');
await page.keyboard.press('Enter');
await sleep(3500);
const box = await page.locator('canvas').boundingBox();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.85, { steps: 10 });
await sleep(1800);
const buf = await page.screenshot({
  clip: { x: box.x + box.width * 0.5 - 95, y: box.y + box.height * 0.85 - 95, width: 190, height: 190 },
});
const view = await browser.newPage({ viewport: { width: 760, height: 760 } });
await view.setContent(`<body style="margin:0;background:#000"><img src="data:image/png;base64,${buf.toString('base64')}" style="width:760px;height:760px;image-rendering:pixelated;display:block"></body>`);
await view.waitForSelector('img');
await view.screenshot({ path: `${OUT}/vtail-zoom.png` });
await view.close();
await browser.close();
```

Run it (with `PORT` matching the preview port). Look at `vtail-out/vtail-zoom.png`: confirm two diverging fins are visible at the rear of the ship, each with a glowing engine.

- [ ] **Step 6: Record progress**

```bash
echo "task 1 v-tail geometry complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 2: Palette retint — white + saturated blue

**Files:**
- Modify: `src/render/geometry/Hulls.ts:60` (the single `arwing` line in `PLAYER_TINT`).

**Interfaces:**
- Consumes: nothing new.
- Produces: the three RGB triples used by `paint`, `accent`, and the engine glow material. Existing consumers (`Hulls.ts`, `FieldRenderer.ts`, the theme pipeline) read this map; no API change.

- [ ] **Step 1: Change the three triples**

In `src/render/geometry/Hulls.ts`, replace the existing `arwing` line in `PLAYER_TINT`:

```ts
  arwing: { hull: [220, 220, 240], accent: [80, 200, 255], trim: [40, 80, 180] },
```

with:

```ts
  arwing: { hull: [235, 235, 245], accent: [60, 130, 240], trim: [40, 40, 80] },
```

- [ ] **Step 2: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors.

- [ ] **Step 3: Aim-check + visual**

Same as Task 1 Step 4, against the same preview server (still running). Use the URL the preview is on. Run `node tools/aim-check.mjs http://localhost:4173/?capture=1 aimcheck-palette`. Expected: 9/9. The aim-check engine check verifies the beam reads in cyan-blue (still works because the accent just changed to a different blue). The nose tracks, the laser reads, the ship settles. None of those should regress.

Visual confirmation: in any of the `aimcheck-palette/*.png` files, the ship hull reads as brighter white with a deeper blue accent on the engine rings and trim. Compare to `aimcheck-vtail/*.png` from Task 1 — the hull and engines should be visibly different in tone.

- [ ] **Step 4: Record progress**

```bash
echo "task 2 palette retint complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 3: Camera distance — `CAMERA_DISTANCE = 60`

**Files:**
- Modify: `src/core/settings.ts:202`.

**Interfaces:**
- Consumes: nothing.
- Produces: `CAMERA_DISTANCE` is consumed by `CameraRig.ts` (`baseDistance`), by `Backdrop.ts` (`uPixelRatio`-bound coverage math), and by the standalone HTML render math. No API change, just a constant.

- [ ] **Step 1: Change the constant**

In `src/core/settings.ts`, replace:

```ts
export const CAMERA_DISTANCE = 46;
```

with:

```ts
export const CAMERA_DISTANCE = 60;
```

Update the comment on line 198 to read `so 60 @ 42° frames ~46 units: the whole 30-unit playfield plus ~8 units of void above and below for lead time.` (The number `46` and the framing math update together — see line 197–201.)

- [ ] **Step 2: Typecheck and build**

```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
npx vite build
```

Expected: 0 errors. **Watch for any TypeScript-level complaints** about `BACKDROP_COVERAGE` — it's `CAMERA_DISTANCE / BACKDROP_AUTHORED_AT` and should re-compute cleanly.

- [ ] **Step 3: Aim-check**

Same flow as Task 1 Step 4:

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-camera60
```

Expected: 9/9. The nose-tracks and ship-settles checks depend on the camera; the relative screen position of the ship should be similar to the 46-unit case (the follow ratio and lookAt bias are unchanged), but the ship will appear smaller and there will be more void above and below the cyan border. The new `~46.1 unit` visible height means the cyan border of the playfield now sits at roughly 50% from the bottom of the visible portion, not 65% as before. The aim-check's `ship settles` tolerance (`gap < 2.5u`) and the laser-beam visual regression check (`Δ0.00°`) both still hold.

- [ ] **Step 4: Confirm the new visible window visually**

In any of the `aimcheck-camera60/*.png` files, confirm there is more void above and below the cyan border than in the previous aim-check outputs. The ship should be smaller than before.

- [ ] **Step 5: Record progress**

```bash
echo "task 3 camera distance 60 complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 4: Bug audit — read every affected file

This task is **read-only**. It produces a finding list appended to `§10` of the spec. The fix task (Task 5) then applies each finding.

**Files:**
- Modify: `docs/superpowers/specs/2026-10-06-ship-camera-refresh-design.md` — append a `## Bugs found` section listing each finding.
- Read (no modifications): `src/render/geometry/Hulls.ts`, `src/render/CameraRig.ts`, `src/render/FieldRenderer.ts`, `src/render/materials/ToonMaterial.ts`, `src/render/materials/OutlineMaterial.ts`, `src/sim/World.ts`, `src/core/Game.ts`, `src/fx/Emitters.ts`, `src/fx/ParticleSystem.ts`, `src/core/Input.ts`.

**Interfaces:**
- Produces: the `## Bugs found` section, with one row per finding using this format:

```markdown
| # | Category | File:line | Description | Fix | Decision |
|---|---|---|---|---|---|
| 1 | visual | src/sim/World.ts:672 | ... | ... | fix / defer |
| 2 | latent | src/core/Game.ts:557 | ... | ... | defer: <reason> |
```

Categories: `compile`, `mechanical`, `visual`, `latent`. Decisions: `fix` (will be fixed in Task 5), `defer` (with reason — usually "out of scope" or "needs separate design").

- [ ] **Step 1: Read each file and note anomalies. Use the read tool, full file content.**

For each file in the read list, read it end-to-end. Look for:

- **Compile/runtime**: TypeScript errors, console warnings, swallowed exceptions, undefined symbols, race conditions.
- **Mechanical**: Hitboxes that don't match visual bounds, damage that doesn't apply, spawn timing that breaks, scoring that double-counts, respawn that drops state.
- **Visual**: NaN in uniform writes, depth-test / depth-write bugs, normals that don't match the painted surface, materials that don't compile, `transparent: true` + `depthWrite: true` combos.
- **Latent**: Dead exports, unused parameters, swallowed errors with no `// FIXME`, leftover `tmp-*` files, hard-coded magic numbers that should be constants, comments that disagree with code, `console.log` left in shipped paths.

You do **not** need to read `node_modules`, generated `dist/`, or any of the `tools/*.mjs` test scripts — those are verification harnesses, not the project.

- [ ] **Step 2: Compile the findings into a table**

Append a `## Bugs found` section to the spec. Use this exact template (replace the placeholder row):

```markdown
## Bugs found (Task 4 audit, 2026-10-06)

| # | Category | File:line | Description | Fix | Decision |
|---|---|---|---|---|---|
| 1 | <cat> | <file>:<line> | <one-sentence description> | <one-sentence fix> | fix |
| 2 | <cat> | <file>:<line> | <description> | <fix> | defer: <reason> |
```

If a category has no findings, omit it from the table. If the audit produced no findings at all, write `## Bugs found\n\nNo bugs found.` and stop — Task 5 becomes a no-op.

- [ ] **Step 3: Commit the audit document**

```bash
echo "task 4 audit complete (N findings, K to fix), $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 5: Fix audit findings

This task branches on Task 4's output. If Task 4 produced no `fix` decisions, this task is a no-op — record progress and skip to Task 6.

If Task 4 produced fix decisions, **expand this task with one sub-task per finding** before executing. The expansion pattern:

```markdown
- [ ] **Step N: Fix finding #K — <one-sentence description>**

File: `<file>:<line>`.
Current code:
```ts
<the exact current lines>
```
Replace with:
```ts
<the fix>
```

Then:
```bash
cd F:\AI\MM\void-hunter-3d
npx tsc --noEmit
```

Expected: 0 errors.

Commit:
```bash
echo "fix #K: <one-sentence description>, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```
```

The plan's "find the actual fix code" part is intentionally deferred to execution time — the audit results drive it. The pattern above is the template; each fix follows it.

- [ ] **Step 1: Expand the task list**

For each row in `§10` of the spec with `Decision: fix`, add one sub-step using the template above. The one-sentence description comes from the row's "Description" cell. The code snippets come from reading the actual file at the listed line.

- [ ] **Step 2: Execute each fix in order**

For each expanded sub-step, in the order they appear in the spec:

1. Open the file, locate the line.
2. Apply the edit.
3. Run `npx tsc --noEmit`. Expected: 0 errors.
4. After every 2–3 fixes, also run `npx vite build` to catch any shader/import regressions. Expected: 0 errors.
5. Append to the progress log.

- [ ] **Step 3: Aim-check after all fixes**

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-afterfix
```

Expected: 9/9. If anything regresses, the regression source is in this task's fixes — diff against the previous aim-check.

- [ ] **Step 4: Record progress**

```bash
echo "task 5 audit fixes complete (K fixes applied), $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

---

### Task 6: Final verification — single HTML, file://, full playtest

**Files:**
- Regenerate: `dist/`, `void-hunter-3d.html`.
- Read-only: `playtest-final/`, `aimcheck-final/`.

- [ ] **Step 1: Stop the preview server**

If the preview from Task 2/3 is still running, stop it (the timeout will eventually fire, but killing it now frees the port for the build).

- [ ] **Step 2: Build the single-file artifact**

```bash
cd F:\AI\MM\void-hunter-3d
npm run single
```

Expected output includes a line like `single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html` and a size line `~717 KB · 0 external references`. Record the final size.

- [ ] **Step 3: Verify the single file**

```bash
cd F:\AI\MM\void-hunter-3d
npm run verify
```

Expected: `OK — autocontenido`. The file should be 1 script, 0 externals, ~717 KB (±5%). If the size is more than 730 KB, investigate before declaring success.

- [ ] **Step 4: Aim-check against the standalone HTML on `file://`**

```bash
cd F:\AI\MM\void-hunter-3d
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-final
```

Expected: 9/9. The single-file HTML loaded from `file://` proves the canvas-based atlas works without a web server — confirms nothing depends on Vite's dev server.

- [ ] **Step 5: Full playtest**

```bash
cd F:\AI\MM\void-hunter-3d
npm run preview &  # or `npx vite preview --port 4173` directly
node tools/playtest.mjs http://localhost:4173/?capture=1 playtest-final
```

Expected: `errors: 0`, `warnings: 0`, fps in the 30s. No specific fps number required — under SwiftShader software rasterization the playtest result of 30–40 fps is normal; on real GPU the game runs at the framerate cap.

If the preview server cannot bind 4173 because another process holds it, use `--port 4174` and pass that URL to the playtest.

- [ ] **Step 6: Compare against previous baselines**

```bash
cd F:\AI\MM\void-hunter-3d
ls playtest-final/ aimcheck-final/ thin-out/ 2>$null | Format-Table -AutoSize
```

Open `playtest-final/03-combat.png` and `aimcheck-final/04-ship-on-cursor.png`. Confirm:

- The arwing hull shows the **V-tail** at the rear (two diverging fins with engine glows at the root).
- The hull paint reads as **brighter white** with deeper blue accents (not pale grey/cyan).
- The cyan border is at roughly **50% from the bottom of the canvas** (was ~65%) — the camera pulled back.
- The ship appears **smaller** in the frame (compared to `playtest-thin/03-combat.png` from the previous turn).

- [ ] **Step 7: Record progress**

```bash
echo "task 6 final verification complete (HTML $(stat -c '%s' F:\AI\MM\void-hunter-3d\void-hunter-3d.html) bytes), $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
```

- [ ] **Step 8: Deliver**

Send the user:

- The new `void-hunter-3d.html`.
- A screenshot showing the V-tail + new palette.
- A short summary: what changed, the new HTML size, the aim-check + playtest results, and any audit findings.

---

## Self-Review

**1. Spec coverage:**

| Spec section | Covered by |
|---|---|
| §3 V-tail geometry | Task 1 |
| §3 Palette retint | Task 2 |
| §4 Camera `baseDistance = 60` | Task 3 |
| §4 `CAMERA_FOV` unchanged | Task 3 Step 1 (comment update) |
| §4 `followY` unchanged | Out of scope — explicitly listed in spec §4.2 |
| §4 `BACKDROP_COVERAGE` | Derived from `CAMERA_DISTANCE` — re-computed automatically |
| §5 Bug audit | Task 4 |
| §5 Bug fixes | Task 5 |
| §6 Verification (per-phase + final) | Tasks 1–3 (per-phase via aim-check), Task 4 (audit doc), Task 5 (post-fix aim-check), Task 6 (full verification) |
| §6 Single HTML 717 KB ±5% | Task 6 Step 2–3 |
| §6 File:// check | Task 6 Step 4 |
| §7 Limitations | Documented in the spec; this plan does not invalidate them. |

No gaps.

**2. Placeholder scan:**

Searched for: "TBD", "TODO", "implement later", "fill in", "appropriate", "validation", "edge cases", "similar to Task N", vague step descriptions.

- Tasks 1, 2, 3, 6: every step has the exact replacement code or exact command. No placeholders.
- Task 4: every file and category is explicit. The output format (the `## Bugs found` table) is concrete.
- Task 5: by design, this task is enumerated at execution time. The template sub-step (`Fix finding #K`) is concrete. **This is the only legitimately "deferred" structure in the plan** — it is gated on Task 4's output, which is by definition an unknown until discovered. Per the skill, this is the right way to handle a discoverable phase: write the discovery as one task, write the application as a follow-up that expands once the discovery is done. It is not a "TODO" because the task structure (read findings → for each, fix → commit → verify) is concrete.

**3. Type consistency:**

- `extrude`, `cyl`, `torus`, `mirrorX`, `paint`, `shadeRgb` — all referenced in Tasks 1 and 5 already exist in `Hulls.ts`.
- `THREE.MathUtils.degToRad` — referenced in Task 1 Step 1, matches the existing import.
- `enginePositions` and `engines.push({...})` — used in Task 1 Step 2 exactly as the current code uses them.
- `aim-check.mjs` and `playtest.mjs` — invoked with the same URL pattern in every task.
- `npm run single`, `npm run verify` — used in Task 6 exactly as in prior turns.

No naming drift between tasks.

No issues. Self-review passes.