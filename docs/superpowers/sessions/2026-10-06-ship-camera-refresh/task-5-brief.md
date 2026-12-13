# Task 5 brief — Fix audit findings

> **Context.** You are implementing **Task 5 of 6** in the plan `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`. Tasks 1–4 are done (Task 4 produced an audit with 8 findings — 4 `fix`, 4 `defer`). Task 6 is the final verification. Your job is ONLY to apply the four `fix` items in the audit table. Do NOT modify any other file. Do NOT address the four `defer` items — they are deferred for cosmetic/latent reasons.

> **Project root:** `F:\AI\MM\void-hunter-3d`
> **No git repo** — the plan's commit steps are replaced with `echo "task N ... complete" >> docs/superpowers/progress.log`.

## Goal

Fix four ship-blocking bugs the audit surfaced. Each fix below has the exact "before" and "after" code; copy the "after" verbatim.

## Binding

From the plan and the audit:
- **Aim-check must report 9/9 after the fixes.** (Currently 8/9 — the stale camZ literal is being fixed by item 4.)
- The four `defer` items (5–8 in the audit table) are NOT in scope. Do not touch them.
- No geometry, no camera changes — the only changes are mechanical fixes and the harness update.

## Files

- Modify: `src/sim/World.ts:887` (item 1).
- Modify: `src/sim/World.ts:1154` (item 2).
- Modify: `src/render/geometry/Hulls.ts:142,145` (item 3).
- Modify: `tools/aim-check.mjs:111-113` (item 4).

## Exact fixes

### Fix 1 — `World.ts:887` respawn invuln ×120 → /120

In `src/sim/World.ts` line 887, find:

```ts
        p.invuln = PLAYER_RESPAWN_INVULN_S * 120;
```

Replace with:

```ts
        p.invuln = PLAYER_RESPAWN_INVULN_S;
```

The intent: `p.invuln` is decremented by `dt` (seconds) every frame, so the value is in seconds, not frames. The `* 120` was converting seconds→frames (the inverse direction), which turned the 1 s respawn window into 120 s — effectively making the player immortal after death. The `/120` would have been correct only if `p.invuln` were decremented by 1 per frame at 120 fps; the actual code uses `dt` decay. The fix removes the erroneous conversion.

### Fix 2 — `World.ts:1154` mine-asteroid fan math

In `src/sim/World.ts` line 1154, find the fan emit call:

```ts
          this.spawnEnemyBullet(e.x, e.y, ((base + off * Math.PI) / 180) * 1, 2.2, 1, e.color);
```

Replace with:

```ts
          this.spawnEnemyBullet(e.x, e.y, base + THREE.MathUtils.degToRad(off), 2.2, 1, e.color);
```

`base` is already in radians (it's `Math.atan2(py, px)` from line 1151). The intended behaviour: a ±15° fan around the line from the mine toward the player. The original `((base + off * Math.PI) / 180) * 1` divides radians by 180, collapsing the fan to almost zero. `THREE.MathUtils.degToRad(off)` adds the ±15° as radians, no division.

(If `THREE.MathUtils.degToRad` is not in scope at this line, `off * Math.PI / 180` works too — three.js's `degToRad` is just that.)

### Fix 3 — `Hulls.ts:142,145` V-tail not mirrored

In `src/render/geometry/Hulls.ts`, the V-tail block (added in Task 1, lines 131–145) currently has both fins built from the same unmirrored `vFin` polygon, with rotations `+35°` and `-35°`. After the rotate-then-translate order both fins end up on the starboard side.

Find:

```ts
      const vFinL = extrude(vFin, vDepth);
      xform(vFinL, { pos: [-0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad( 35)] });
      const vFinR = extrude(vFin, vDepth);
      xform(vFinR, { pos: [+0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad(-35)] });
```

Replace with the corrected version (mirror the LEFT fin, swap signs so the tips end up on opposite sides of the centreline):

```ts
      // Mirror the left fin's geometry so the tips end up on opposite sides of
      // the centreline. With both rotations at -35° the geometry mirrors the
      // polygon's tip across the Y axis, giving a wide mirrored V at the rear.
      const vFinL = extrude(mirrorX(vFin), vDepth);
      xform(vFinL, { pos: [-0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad(-35)] });
      const vFinR = extrude(vFin, vDepth);
      xform(vFinR, { pos: [+0.30, -1.05, -0.02], rot: [0, 0, THREE.MathUtils.degToRad( 35)] });
```

Verify the math mentally: the polygon's tip is at `(0.70, -1.05)`. With the LEFT mirrored, the tip becomes `(-0.70, -1.05)`. Rotating by `-35°` (CW) gives the mirrored tip at approximately `(-1.176, -0.458)`. Translated by `(-0.30, -1.05)` → world `(-1.476, -1.508)`. The RIGHT fin's tip stays at `(0.70, -1.05)` and rotates by `+35°` (CCW) to approximately `(1.176, -0.458)`. Translated by `(+0.30, -1.05)` → world `(1.476, -1.508)`. Both tips at `±1.476 x` — a proper V.

### Fix 4 — `tools/aim-check.mjs:111-113` stale camZ literal

The aim-check asserts a hardcoded camera distance, which is now stale because `CAMERA_DISTANCE` changed to 60 in Task 3. The fix: parameterise the harness to read the current `CAMERA_DISTANCE` constant from disk.

In `tools/aim-check.mjs` around line 111, find:

```js
  // Visible height at the play plane, straight from the perspective formula.
  const visH = 2 * cam.camZ * Math.tan((cam.fov * Math.PI) / 360);
  check(
    'camera dollied back to 46 units',
    Math.abs(cam.camZ - 46) < 0.5,
    `camZ=${cam.camZ.toFixed(2)} fov=${cam.fov}`,
  );
```

Replace with:

```js
  // Visible height at the play plane, straight from the perspective formula.
  const visH = 2 * cam.camZ * Math.tan((cam.fov * Math.PI) / 360);
  // Read the live constant rather than hardcoding a literal — otherwise this
  // assertion silently breaks every time CAMERA_DISTANCE changes.
  const camDistSetting = (() => {
    try {
      const src = fs.readFileSync(path.join(process.cwd(), 'src/core/settings.ts'), 'utf8');
      const m = src.match(/CAMERA_DISTANCE\s*=\s*(\d+)/);
      return m ? Number(m[1]) : null;
    } catch {
      return null;
    }
  })();
  const camTarget = camDistSetting ?? 46;
  check(
    `camera at CAMERA_DISTANCE = ${camTarget}`,
    Math.abs(cam.camZ - camTarget) < 0.5,
    `camZ=${cam.camZ.toFixed(2)} fov=${cam.fov}`,
  );
```

Then, at the top of `tools/aim-check.mjs`, ensure `path` and `fs` are imported. The current file imports from `playwright` and `node:fs/promises` — you need to add `import path from 'node:path';` and either replace the `fs/promises` import with `fs` (and adjust any other call sites) or import both. The cleanest move is to add `import fs from 'node:fs';` and `import path from 'node:path';` at the top — they don't conflict with the existing `fs/promises` import.

If you find that `fs/promises` is currently imported as `fs` (e.g. `import { mkdir } from 'node:fs/promises';`), keep that and just add the two new imports. If `fs` is already used directly, you'll need to rename to avoid the clash.

After the patch, the assert message reads e.g. `"camera at CAMERA_DISTANCE = 60"` and the bound becomes the live constant, so the aim-check will report 9/9 again.

## Procedure

1. **Apply each fix in order** using the `edit` tool. Each fix replaces an exact code block with another exact code block. Make one edit, verify the result, move to the next. Do NOT batch them.

2. **After all four edits, typecheck and build:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx tsc --noEmit
   npx vite build
   ```
   Expected: 0 errors. The aim-check file is not in the TypeScript project (it's a plain `.mjs`), so it won't be typechecked.

3. **Aim-check** — preview server may still be running from earlier tasks. If not:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx vite preview --port 4173 &
   sleep 4
   # Fall back to 4174 if 4173 is busy.
   ```
   Then:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   node tools/aim-check.mjs "http://localhost:${PORT}/?capture=1" aimcheck-afterfix
   ```
   Expected: `9/9 checks passed`. The first check now reads "camera at CAMERA_DISTANCE = 60" with `camZ=60.00` — confirming the parameterisation. If it's not 9/9, debug before moving on.

4. **Visual confirmation of Fix 3 (V-tail).** Re-run the 4× zoom capture from Task 1 to confirm both fins now spread outward:
   ```js
   // tools/tmp-vtail-fix.mjs — same as Task 1's capture, save and delete after.
   ```
   (You can copy Task 1's script verbatim from its `task-1-brief.md`. Run with the preview port. Save the PNG to `vtail-out/vtail-fix.png` and compare to `vtail-out/vtail-zoom.png` from Task 1 — both fins should now spread outward, neither one stuck on the starboard side.)

5. **Record progress:**
   ```bash
   echo "task 5 audit fixes complete (4 of 4 fixes applied), $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
   ```

6. **Clean up:**
   ```bash
   rm F:\AI\MM\void-hunter-3d\tools\tmp-vtail-fix.mjs 2>/dev/null || true
   ```

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-5-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Fix summary**: one paragraph confirming each of the four fixes is in place.
- **Verification evidence**: `tsc`, `vite build`, and the aim-check summary. Quote the new assert message for the camera check (e.g. "camera at CAMERA_DISTANCE = 60, camZ=60.00").
- **Concerns**: anything doubts remaining.

Return to your parent session with only:
- The status line.
- The fix summary.
- The verification evidence summary.
- The concerns (or "none").