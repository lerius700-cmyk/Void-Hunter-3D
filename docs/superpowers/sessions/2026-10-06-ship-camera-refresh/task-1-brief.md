# Task 1 brief — V-tail geometry

> **Context.** You are implementing **Task 1 of 6** in the plan `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`. Tasks 2–6 follow; they each get a fresh brief. Your job here is ONLY the geometry change described below. Do not touch the palette, the camera, the bug audit, or any other file.

> **Project root:** `F:\AI\MM\void-hunter-3d`
> **No git repo** — the project's commit log is empty. The plan's "commit" steps are replaced with `echo "task N ... complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log` (you can use the plan's wording).

## Goal

Modify the `'arwing'` case in `src/render/geometry/Hulls.ts` so that the rear of the ship has a **V-tail** (two diverging stabiliser fins) and the inboard pair of quad engines is mounted at the V-tail roots instead of hanging behind the wings.

## Binding

These come from the plan's **Global Constraints** section and bind this task:

- **Aim-check must report 9/9** after the change. Run it via `node tools/aim-check.mjs http://localhost:<PORT>/?capture=1 aimcheck-vtail` (use the port your preview is on). If anything regresses, fix it before recording progress.
- The arwing case ends with **4 engine glows total**. After your change: inboard pair at `(±0.40, -1.10, -0.08)` (new) + outboard pair at `(±1.10, -0.95, -0.08)` (unchanged). Verify the engines array still has 4 entries.
- The geometry change is geometry-only. **No palette change** (that is Task 2). **No `CAMERA_DISTANCE` change** (Task 3). Do not modify `'vulcan'`, `'lance'`, `'wraith'`, `'titan'` or any boss.
- The project ships as a single `void-hunter-3d.html` — `BACKDROP_COVERAGE = CAMERA_DISTANCE / 34` already updates automatically when `CAMERA_DISTANCE` changes in Task 3. You are not touching `CAMERA_DISTANCE`.
- No new dependencies. No refactors.

## Files

- Modify: `src/render/geometry/Hulls.ts` — only the `'arwing'` case (currently lines 82–156). The rest of the file is out of scope.

## Exact changes

### Change 1 — Add the V-tail fins

In the `'arwing'` case, **between** the current line `body.push(canopy(0, 0.5, 0.9));` (which adds the canopy) and the current `// Quad engines:` comment, **insert** the following block:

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

The `THREE` import is already present at the top of the file. The `extrude`, `xform`, and `paint` helpers are in scope inside `playerHull`.

### Change 2 — Move the inboard engines into the V-tail roots

In the same `'arwing'` case, find the existing:

```ts
      const enginePositions: [number, number, number][] = [
        [-0.40, -0.80, -0.08],
        [ 0.40, -0.80, -0.08],
        [-1.10, -0.95, -0.08],
        [ 1.10, -0.95, -0.08],
      ];
```

Replace it with:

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

The downstream loop that builds the cylinders, rings, cores, and pushes to `engines` is **unchanged** — it just iterates over the new positions.

## Procedure

1. **Read `src/render/geometry/Hulls.ts` end-to-end** so you understand the `extrude`, `xform`, `paint`, `mirrorX`, and `engines` array conventions before editing. (You don't need to re-read the whole plan; this brief contains everything for your task.)

2. **Apply Change 1** (insert the V-tail block) and **Change 2** (replace the enginePositions array) using the `edit` tool.

3. **Typecheck and build:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx tsc --noEmit
   npx vite build
   ```
   Expected: 0 errors.

4. **Aim-check** (the preview server from earlier turns has timed out; you'll need to start one):
   ```bash
   cd F:\AI\MM\void-hunter-3d
   # Try 4173, else 4174
   npx vite preview --port 4173 &
   PORT=$!
   sleep 4
   # If the port was in use, kill $PORT and try 4174:
   npx vite preview --port 4174 &
   PORT=$!
   sleep 4
   ```
   Pick whichever port bound. Then:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   node tools/aim-check.mjs "http://localhost:${PORT}/?capture=1" aimcheck-vtail
   ```
   Expected: `9/9 checks passed`. If it fails, fix the regression before moving on.

5. **Visual capture** — run the script below to confirm the V-tail is visible at the rear of the ship. Save it as `tools/tmp-vtail.mjs`, run it, then delete the script (the project's policy is to leave `tools/` clean):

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
   With `PORT` set to your preview port. Look at `vtail-out/vtail-zoom.png`: confirm two diverging fins are visible at the rear of the ship, each with a glowing engine.

6. **Record progress** (no git, so echo to the project log):
   ```bash
   echo "task 1 v-tail geometry complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
   ```

7. **Clean up the temp script:**
   ```bash
   rm F:\AI\MM\void-hunter-3d\tools\tmp-vtail.mjs
   ```

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-1-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Diff summary**: one paragraph describing what changed in `Hulls.ts` and what the aim-check returned.
- **Verification evidence**: the literal output of `tsc --noEmit`, `vite build`, `aim-check.mjs` (the 9/9 summary line), and the path to the V-tail zoom PNG.
- **Concerns**: any doubts about the geometry, the engine placement, or anything else.

After writing the report, return to your parent session with only:
- The status line.
- The verification evidence summary.
- The list of concerns (or "none").

Do NOT return the full report content. The parent reads it from the file.