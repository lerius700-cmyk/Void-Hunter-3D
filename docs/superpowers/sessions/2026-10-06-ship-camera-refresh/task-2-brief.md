# Task 2 brief — Palette retint

> **Context.** You are implementing **Task 2 of 6** in the plan `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`. Task 1 (V-tail geometry) is already done. Tasks 3–6 follow. Your job here is ONLY the palette change described below — a single-line edit.

> **Project root:** `F:\AI\MM\void-hunter-3d`
> **No git repo** — the plan's commit steps are replaced with `echo "task N ... complete, $(date -Iseconds)" >> docs/superpowers/progress.log` (use the plan's wording).

## Goal

Update `PLAYER_TINT.arwing` in `src/render/geometry/Hulls.ts` so the player hull reads as **brighter white with deep-blue accents** instead of pale grey/cyan, matching the Arwing family palette.

## Binding

From the plan:

- **Aim-check must report 9/9** after the change. Run `node tools/aim-check.mjs http://localhost:<PORT>/?capture=1 aimcheck-palette` against the preview server.
- **Out of scope:** `'vulcan'`, `'lance'`, `'wraith'`, `'titan'` chassis and the four bosses. Do not touch them. Do not touch the geometry, the camera, or any other file.
- No new dependencies.

## Files

- Modify: `src/render/geometry/Hulls.ts:60` (a single line in the `PLAYER_TINT` record).

## Exact change

In `src/render/geometry/Hulls.ts`, locate the existing:

```ts
  arwing: { hull: [220, 220, 240], accent: [80, 200, 255], trim: [40, 80, 180] },
```

(Line 60; it is the first entry in the `PLAYER_TINT` record.)

Replace that one line with:

```ts
  arwing: { hull: [235, 235, 245], accent: [60, 130, 240], trim: [40, 40, 80] },
```

That is the entire change. Do not touch any other line in `PLAYER_TINT`.

## Procedure

1. **Read lines 55–65 of `src/render/geometry/Hulls.ts`** to confirm the exact existing text matches what the brief expects. If the line is wrapped, indent, or otherwise different from the brief's "from" block, **stop and report NEEDS_CONTEXT** — do not edit.

2. **Apply the change** with the `edit` tool.

3. **Typecheck and build:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx tsc --noEmit
   npx vite build
   ```
   Expected: 0 errors.

4. **Aim-check** — preview server from Task 1 may still be running, or may have been killed. If you started it yourself:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx vite preview --port 4173 &
   sleep 4
   # If 4173 was busy, try 4174:
   npx vite preview --port 4174 &
   sleep 4
   ```
   Pick whichever port bound. Then:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   node tools/aim-check.mjs "http://localhost:${PORT}/?capture=1" aimcheck-palette
   ```
   Expected: `9/9 checks passed`. If it regresses, fix before proceeding.

5. **Visual confirmation** — open `aimcheck-palette/04-ship-on-cursor.png` (or any non-combat capture from the aim-check output) and confirm the hull reads as **brighter white** with a **deeper blue** engine glow compared to `aimcheck-vtail/04-ship-on-cursor.png` from Task 1. If the visual difference is unclear, capture a fresh 4× zoom following the same script as Task 1 (save as `tools/tmp-palette.mjs`, run it, delete it after). Do not over-engineer the capture — one comparison shot is enough.

6. **Record progress:**
   ```bash
   echo "task 2 palette retint complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
   ```

7. **Clean up any temp script:**
   ```bash
   rm F:\AI\MM\void-hunter-3d\tools\tmp-palette.mjs 2>/dev/null || true
   ```

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-2-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Diff summary**: one paragraph describing the single-line change and what the aim-check returned.
- **Verification evidence**: the literal output of `tsc --noEmit`, `vite build`, `aim-check.mjs` (the 9/9 summary line), and the path to the comparison capture.
- **Concerns**: any doubts.

Return to your parent session with only:
- The status line.
- The verification evidence summary.
- The concerns (or "none").