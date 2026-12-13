# Task 6 brief — Final verification + single HTML

> **Context.** You are implementing **Task 6 of 6** in the plan `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`. Tasks 1–5 are done. Task 6 is the final wrap: regenerate the single-file HTML, verify the standalone build, run the full aim-check + playtest, and clean up.

> **Project root:** `F:\AI\MM\void-hunter-3d`
> **No git repo** — the plan's commit steps are replaced with `echo "task N ... complete" >> docs/superpowers/progress.log`.

## Goal

Produce the final deliverable: a working `void-hunter-3d.html` single-file artifact that bundles everything we built, plus the final verification report.

## Procedure

1. **Stop any running preview server** (you can find it via `Get-Process node` or similar). The build needs the port. After Task 5 there is likely one running on 4173.

2. **Build the single-file artifact:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npm run single
   ```
   Expected output ends with a line like `single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html` followed by size and `0 external references`. Record the final byte count.

3. **Verify the single file:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npm run verify
   ```
   Expected: `OK — autocontenido`. The file should be 1 script, 0 externals, ~717 KB (±5%). If the size is more than 760 KB, investigate before declaring success.

4. **Aim-check against the standalone HTML on `file://`:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-final
   ```
   Expected: `9/9 checks passed`. The single-file HTML loaded from `file://` proves the canvas-based atlas works without a web server.

5. **Full playtest against the preview:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx vite preview --port 4173 &
   sleep 4
   # If 4173 was busy, kill that process and try --port 4174.
   ```
   Then:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   node tools/playtest.mjs http://localhost:4173/?capture=1 playtest-final
   ```
   Expected: `errors: 0`, `warnings: 0`. The `info` field in `report.json` should show a stable fps (30+ under SwiftShader software rendering, the cap of 120 on real GPU). No specific number required.

6. **Capture a comparison still of the new state.** Open or take ONE fresh capture that shows: (a) the V-tail spread visible at the rear, (b) the brighter-white hull with the deeper-blue accent, (c) the cyan border roughly mid-canvas (the camera pulled back). The existing `aimcheck-final/*.png` will work — pick `03-combat.png` or any non-empty frame and read the path. No new capture needed if the existing ones show all three.

7. **Record progress:**
   ```bash
   echo "task 6 final verification complete (HTML <bytes> bytes), $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
   ```
   Substitute `<bytes>` with the actual byte count from step 2.

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-6-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Deliverable**: the path to `void-hunter-3d.html`, the byte count, and the aim-check result.
- **Final verification evidence**: a one-line summary of `npm run single`, `npm run verify`, `aimcheck-final`, and `playtest-final` results.
- **Concerns**: anything that did not match expectations.

Return to your parent session with only:
- The status line.
- The deliverable path and byte count.
- The final verification evidence summary.
- The concerns (or "none").

The parent (me) will present the final delivery to the user with screenshots.