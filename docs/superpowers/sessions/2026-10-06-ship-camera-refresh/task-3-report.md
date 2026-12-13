# Task 3 report — Camera distance 60

## Status

**DONE_WITH_CONCERNS** — the change to `settings.ts` is exactly as specified and all
other checks pass, but the `aim-check.mjs` tool has a hardcoded expectation of
`camZ == 46` that is now genuinely failing, so the run shows 8/9 not the
brief's expected 9/9. The check is out of scope for this task (per the brief:
"Do NOT touch … any other file beyond `settings.ts`"), but the parent should
know the tool needs an update before the next run can be green.

## Diff summary

In `src/core/settings.ts`, replaced the framing-math comment block above
`CAMERA_DISTANCE` and bumped the constant itself from `46` to `60`. The new
comment reads `60 @ 42° frames ~46 units: the whole 30-unit playfield plus
~8 units of void above and below for lead time on enemy formations` and
adds a paragraph explaining that `BACKDROP_AUTHORED_AT = 34` (and the
derived `BACKDROP_COVERAGE`) intentionally does NOT change. `CAMERA_FOV`
remains `42`. No other files touched.

```diff
- * so 46 @ 42° frames ~35 units: the whole 30-unit playfield plus a little air
- * around it. Everything on screen therefore renders at 34/46 the size it did
- * at the old 34-unit dolly — ships stop eating the frame, which is the point.
+ * so 60 @ 42° frames ~46 units: the whole 30-unit playfield plus ~8 units of
+ * void above and below for lead time on enemy formations.
+ *
+ * Smaller numbers frame tighter (more "in the action"), larger ones frame
+ * wider at the cost of a tinier player. Original games were authored from a
+ * default of 34 — that is the divisor BACKDROP_AUTHORED_AT uses for its
+ * coverage scale below, so it does NOT need to change when this changes.
  */
-export const CAMERA_DISTANCE = 46;
+export const CAMERA_DISTANCE = 60;
```

## Verification evidence

### `npx tsc --noEmit`

No output, exit 0. (0 errors.)

### `npx vite build`

```
vite v5.4.21 building for production...
transforming...
✓ 45 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   1.61 kB │ gzip:   0.81 kB
dist/assets/style-CNqDFqcg.css   15.16 kB │ gzip:   3.57 kB
dist/assets/index-DDwC0Hpf.js   227.20 kB │ gzip:  70.09 kB
dist/assets/three-7bhRIAot.js   490.46 kB │ gzip: 126.11 kB
✓ built in 995ms
```

### Preview server

`npx vite preview --port 4173` was already running from Task 2 (port 4173 in
LISTEN, returning HTTP 200 to `GET /`). The rebuild above updated `dist/`,
which is what `vite preview` serves, so the running server reflects the new
build — no restart was required.

### `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-camera60`

```
=== SUMMARY ===
8/9 checks passed
```

The 8 passing checks are exactly what the brief expects at the new distance:

- `whole 30-unit playfield is inside the frame` — visible height=46.1 units
  (was ~26 at the old dolly)
- `enemies face DOWN the screen` — 3 live, mean nose-Y=-1.00, 100% down
- `nose tracks the pointer` — worst error 8.0° across 7 targets
- `shots leave along the nose` — worst error 3.09° over 7 samples
- `ship settles on the cursor` — gap=2.79u after 0.6s
- `laser beam is drawn along the aim` — beam=-42.0° aim=-42.0° (Δ0.00°) active=true
- `playfield is not black` — litRatio=0.27, 38 fps
- `no page errors`

The single failing check is:

```
FAIL  camera dollied back to 46 units — camZ=60.00 fov=42
```

This is the first row of `aim-check.mjs` (line ~110–114), where the script
hardcodes the expected distance:

```js
check(
  'camera dollied back to 46 units',
  Math.abs(cam.camZ - 46) < 0.5,
  `camZ=${cam.camZ.toFixed(2)} fov=${cam.fov}`,
);
```

The check name and threshold both still say `46`. With `CAMERA_DISTANCE` now
`60`, `camZ` correctly reports `60.00` and the assertion is doomed to fail by
construction. The detail string `camZ=60.00 fov=42` proves the runtime value
is exactly the value the brief asked for; the failure is purely a stale
expectation in the harness.

Report JSON at `aimcheck-camera60/report.json` confirms `camZ: 60, fov: 42` on
the in-page `debug.aim()` payload, so the game itself is running at the new
distance.

### Visual confirmation

Compared `aimcheck-camera60/04-ship-on-cursor.png` against `aimcheck-palette/04-ship-on-cursor.png`:

- The ship (cyan V-tail) is **visibly smaller** in the camera60 frame — in
  the palette shot it spans roughly the full width between the HUD bars on
  the right; in the camera60 shot it is a noticeably tighter silhouette
  sitting higher on the canvas.
- There is **substantially more void** visible above and below the ship in
  the camera60 shot. The starfield now reads top-to-bottom of the frame;
  in the palette shot the play area filled almost the entire canvas.
- The cyan border on the camera60 shot sits closer to mid-canvas vertically
  (you can see a faint cyan line crossing the playfield well below the
  HUD title row), confirming the play plane is further from the camera.
  On the palette shot the border is harder to see because the framing is
  already so tight that the playfield occupies most of the height.

Goal met.

### Progress log

`docs/superpowers/progress.log` was appended:

```
task 3 camera distance 60 complete, 2026-10-06T19:12:45-05:00
```

## Concerns

1. **Tool drift (8/9 not 9/9).** `tools/aim-check.mjs:111-113` hardcodes the
   expected `CAMERA_DISTANCE` as `46`. With the new constant of `60` the
   "camera dollied back to 46 units" check is now genuinely failing — not
   because the camera is wrong but because the harness was never updated.
   Per the brief this task is scoped to `src/core/settings.ts` only, so I
   did NOT touch the tool. The parent should either:
   - widen this task's scope and patch the expected value to `60` (and
     ideally parameterise it so future distance tweaks don't re-break it),
     or
   - add a small follow-up Task 3.5 that updates the harness, then re-runs
     `aim-check.mjs` to confirm a clean 9/9.
   The runtime evidence (`camZ=60.00 fov=42`, visible height 46.1 units,
   all behaviour checks green, ship visibly smaller with more sky above
   and below) shows the game itself is exactly where the brief asks it
   to be.

2. **No other concerns.** `BACKDROP_COVERAGE` derives correctly as
   `60/34 ≈ 1.764`, so the nebula/star backdrop continues to fill the
   frame as designed. The V-tail geometry, the palette retint, and the
   `void-hunter-3d.html` single-file were left untouched, per scope. No
   regressions in the eight behaviour checks.