# Task 3 brief — Camera distance 60

> **Context.** You are implementing **Task 3 of 6** in the plan `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-06-ship-camera-refresh.md`. Tasks 1 (V-tail) and 2 (palette) are already done. Tasks 4–6 follow. Your job here is ONLY the single-constant camera change described below.

> **Project root:** `F:\AI\MM\void-hunter-3d`
> **No git repo** — the plan's commit steps are replaced with `echo "task N ... complete, $(date -Iseconds)" >> docs/superpowers/progress.log`.

## Goal

Change `CAMERA_DISTANCE` from 46 to 60 in `src/core/settings.ts` so the main camera is further back, giving the player more visible playfield above and below the cyan border.

## Binding

- `CAMERA_FOV` stays at **42°** — do not change it.
- Aim-check must report 9/9 after the change.
- `BACKDROP_COVERAGE` is derived from `CAMERA_DISTANCE` and updates automatically — do not touch it.
- The follow ratio (`followY = t.y * 0.25 - 1.6`), the lookAt `0.92` bias, the boss framing — all out of scope.
- The `void-hunter-3d.html` single-file is regenerated in Task 6, **not** here. Do not run `npm run single`.

## Files

- Modify: `src/core/settings.ts:202` (the `CAMERA_DISTANCE` constant).
- Modify: `src/core/settings.ts:197–201` (the comment block above the constant — update the framing math).

## Exact changes

### Change 1 — Update the constant

Replace:

```ts
export const CAMERA_DISTANCE = 46;
```

with:

```ts
export const CAMERA_DISTANCE = 60;
```

### Change 2 — Update the framing math comment

The lines immediately above `CAMERA_DISTANCE` (around 197–201 in the current file) contain a comment block that documents the visible-height math. After the change, those numbers are stale. Read the current text, then replace it so it reads as follows:

```ts
 * The visible height at the play plane is `2 * CAMERA_DISTANCE * tan(FOV/2)`,
 * so 60 @ 42° frames ~46 units: the whole 30-unit playfield plus ~8 units of
 * void above and below for lead time on enemy formations.
 *
 * Smaller numbers frame tighter (more "in the action"), larger ones frame
 * wider at the cost of a tinier player. Original games were authored from a
 * default of 34 — that is the divisor BACKDROP_AUTHORED_AT uses for its
 * coverage scale below, so it does NOT need to change when this changes.
 */
```

Keep any existing comment lines that the brief did not mention (e.g. import context). Only replace the math phrase and the lines that hard-code the old `46` or `35` or `~35` numbers.

## Procedure

1. **Read `src/core/settings.ts:193–215`** to see the current comment block, the `CAMERA_DISTANCE` line, and the `BACKDROP_COVERAGE` block. Confirm the constants and comments match what the brief expects. If anything is materially different (line moved, comment restructured, a new constant added), **stop and report NEEDS_CONTEXT** — do not edit.

2. **Apply Change 1 and Change 2** with the `edit` tool. Two separate edits.

3. **Typecheck and build:**
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx tsc --noEmit
   npx vite build
   ```
   Expected: 0 errors. Watch for any TypeScript-level complaints about `BACKDROP_COVERAGE` (it's derived from `CAMERA_DISTANCE`).

4. **Aim-check** — preview server may still be running from Task 2. If not:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   npx vite preview --port 4173 &
   sleep 4
   # If 4173 was busy, kill and try 4174
   ```
   Then:
   ```bash
   cd F:\AI\MM\void-hunter-3d
   node tools/aim-check.mjs "http://localhost:${PORT}/?capture=1" aimcheck-camera60
   ```
   Expected: `9/9 checks passed`. The nose-tracks, ship-settles, laser-beam, and other checks should all still pass at the new distance. If they regress, fix before proceeding.

5. **Visual confirmation** — open `aimcheck-camera60/04-ship-on-cursor.png` and compare it to `aimcheck-palette/04-ship-on-cursor.png` from Task 2. The ship should appear **smaller** in the frame; there should be **more void** above and below the cyan border; the cyan border should sit roughly mid-canvas instead of near the bottom.

6. **Record progress:**
   ```bash
   echo "task 3 camera distance 60 complete, $(date -Iseconds)" >> F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log
   ```

## Report

Write a brief report to `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-06-ship-camera-refresh\task-3-report.md` with:

- **Status**: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, or `BLOCKED`.
- **Diff summary**: one paragraph describing the two-line change.
- **Verification evidence**: the literal output of `tsc --noEmit`, `vite build`, `aim-check.mjs` (the 9/9 summary line), and the visual change summary.
- **Concerns**: any doubts.

Return to your parent session with only:
- The status line.
- The verification evidence summary.
- The concerns (or "none").