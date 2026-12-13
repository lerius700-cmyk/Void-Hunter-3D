# Task 2 — The pause screen's volume rows

**Status:** DONE_WITH_CONCERNS

## Changes made

### `src/ui/hudTypes.ts`
- **L134-137** — added the `VolumeKey` type above `HudActions`:
  ```ts
  /** Which bus a volume control drives. */
  export type VolumeKey = 'music' | 'sfx' | 'master';
  ```
- **L144-145** — added the required `HudActions` member after `togglePostFx(): void;`:
  ```ts
  /** A volume control was clicked. `dir` is +1 (louder) or -1 (quieter). */
  adjustVolume(which: VolumeKey, dir: 1 | -1): void;
  ```

### `src/ui/Hud.ts`
- **L25** — widened the type import:
  `import type { HudActions, HudPopup, HudState } from './hudTypes';` →
  `import type { HudActions, HudPopup, HudState, VolumeKey } from './hudTypes';`
- **L258-259** — added the field next to `private actions: HudActions | null = null;`:
  ```ts
  /** The percentage readouts of the pause screen's volume rows. */
  private readonly volValues = new Map<VolumeKey, HTMLElement>();
  ```
- **L493-499** — added the public setter right after `setScreenInfo`:
  ```ts
  /** Paint the three volume percentages of the pause screen. */
  setVolumes(v: { music: number; sfx: number; master: number }): void {
    for (const [key, el] of this.volValues) {
      el.textContent = `${Math.round(v[key] * 100)}%`;
    }
  }
  ```
- **L624-634** — `mkPause` now calls `this.mkVolumeRows(s);` between the lede and the hints row.
- **L636-669** — added `mkVolumeRows(parent: HTMLElement): void` right after `mkPause`. It builds
  `.vh-hud__vols` > three `.vh-hud__vol[data-vol]` rows, each holding a
  `.vh-hud__vol-label`, a `−` button (`data-dir="-1"`), a `.vh-hud__vol-val` and a `+` button
  (`data-dir="1"`); the buttons carry `aria-label` (`Bajar <LABEL>` / `Subir <LABEL>`) and call
  `this.actions?.adjustVolume(key, ±1)` on click. The percentage nodes are stored in
  `this.volValues` so `setVolumes` can repaint them.

### `src/ui/hud.css`
- **L635-697** — appended the `pause volumes` block with the styles from the brief:
  `.vh-hud__vols` (flex column, `width: 66%`), `.vh-hud__vol` (grid `1fr auto 4.2cqw auto`),
  `.vh-hud__vol-label`, `.vh-hud__vol-btn` (+ `:hover` / `:active`), `.vh-hud__vol-val`.
- **L650** — **one line added to `.vh-hud__vol-btn` that the brief's CSS did not have:**
  ```css
  pointer-events: auto;
  ```
  Reason: `.vh-hud` (the overlay root) sets `pointer-events: none` (`hud.css:45`), so every
  interactive element has to opt back in explicitly — the title-screen toggles do exactly that
  (`.vh-hud__toggles` at `hud.css:546` and `.vh-hud__toggle` at `hud.css:559`). Without this
  line the three volume buttons rendered but were unclickable: Playwright's `page.click` timed
  out with *"`<canvas id="vh-canvas">` … intercepts pointer events"*, and the canvas swallowed the
  event. With it, the click reaches the handler. See "Blockers / remaining risks".

## Validation run and observed results

- `npx tsc --noEmit` → **exit 2, exactly one error** — the expected Task 1 + Task 2 state:
  ```
  src/core/Game.ts(220,19): error TS2345: Argument of type '{ start: () => void; pause: () => void; resume: () => void; restart: () => void; quitToTitle: () => void; toggleMute: () => void; togglePostFx: () => void; }' is not assignable to parameter of type 'HudActions'.
    Property 'adjustVolume' is missing in type '{ start: () => void; pause: () => void; resume: () => void; restart: () => void; quitToTitle: () => void; toggleMute: () => void; togglePostFx: () => void; }' but required in type 'HudActions'.
  ```
  No other type error is reported. Per the brief, **no stub was added** to make it compile.

- `npx vite build` → **exit 0**:
  ```
  vite v5.4.21 building for production...
  ✓ 48 modules transformed.
  dist/index.html                 2.08 kB │ gzip:   1.09 kB
  dist/assets/style-BHycmphp.css 16.26 kB │ gzip:   3.74 kB
  dist/assets/three-CuZ-T0YO.js  497.92 kB │ gzip: 127.70 kB
  dist/assets/index-wRf8VirC.js 8,999.07 kB │ gzip: 6,657.99 kB
  ✓ built in 1.94s
  ```

- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-task2b` → **12/12 rows `ok: true`**, `errors: []`:
  ```
  camera at CAMERA_DISTANCE = 60                       ok  camZ=60.00 fov=42
  whole 30-unit playfield is inside the frame          ok  visible height=46.1 units
  enemies face DOWN the screen                         ok  3 live, mean nose-Y=-1.00, 100% down
  nose tracks the pointer                              ok  worst error 3.0° across 7 targets
  ship settles on the cursor                          ok  gap=3.23u after 0.6s
  laser beam is drawn along the aim                    ok  beam=-45.9° aim=-45.9° (Δ0.00°)
  shot heading never changes                           ok  drift 0.000° while the aim moved 157.5°
  shot heading matches aim at rest                     ok  error 0.000° with a still cursor
  crosshair tracks the mouse                           ok  play: 1.00 px; title: 0.62 px
  audio mix and the OST track                         ok  sfx=0.85 laser=0.765 effective=0.6500
  playfield is not black                               ok  {"litRatio":0.222,"info":"35 fps · frame 449 · post off"}
  no page errors                                      ok  ""
  ```

- DOM / visual check on the live pause screen (Playwright via `tools/browser.mjs`, temporary
  script moved to `.superpowers/trash/_trash_tmp-pause-vol-check.mjs`):
  - `.vh-hud__screen[data-screen="pause"]` is visible (`display: flex`).
  - `.vh-hud__vols` present (`display: flex`, `width: 466.28px`).
  - `.vh-hud__vol` computed `display: grid`, `grid-template-columns: 330.906px 25.109px 32.9688px 25.109px`,
    `border: 1px rgba(80,200,255,0.22)`, `background: rgba(0,0,0,0.28)`.
  - `.vh-hud__vol-btn` computed `cursor: pointer`, `25.109px × 25.109px`.
  - `.vh-hud__vol-val` computed `color: rgb(255,200,80)` (the `--gold` token).
  - Row contents: `music`/`MÚSICA`/`90%`/`["-1","1"]`/`["−","+"]`/`["Bajar MÚSICA","Subir MÚSICA"]`,
    `sfx`/`EFECTOS`/`85%`, `master`/`MASTER`/`80%`.
  - Clicking the `+` of the music row now reaches the handler and throws the expected
    `TypeError: this.actions?.adjustVolume is not a function` (Game does not implement it yet —
    Task 3). The displayed values correctly stay at `90% / 85% / 80%`, because `Game` never
    calls `setVolumes` yet.
  - Screenshot of the pause screen confirms the three rows render between "SIMULATION SUSPENDED"
    and the hints row, with the percentages aligned in a column.

- `docs/superpowers/progress.log` → appended:
  `task 2 pause volume rows (hud + css) complete, 2026-10-25T21:13:42`

- Cleanup: the `vite preview` server on port 4173 was stopped (port verified closed, no leftover
  `node` processes). Temporary scripts and harness output were moved to
  `.superpowers/trash/` with the `_trash_` prefix; nothing was deleted.

## Assumptions

- The brief's CSS block is the source of truth for every property, with the single documented
  exception of `pointer-events: auto` on `.vh-hud__vol-btn` (see above). Without it the feature
  is inert: the buttons render but the canvas swallows the pointer events.
- The three rows are added to the pause screen only (`mkPause`), as the brief's Step 4 specifies;
  they are not shown on the title screen.
- `setVolumes` writes the raw number multiplied by 100 and rounded, i.e. it expects normalized
  0..1 values, exactly as written in the brief. Task 3 must pass normalized values.
- The default percentages painted at build time (90 / 85 / 80) are the brief's placeholders;
  `Game` overwrites them via `setVolumes` as soon as it owns the volumes.

## Blockers / remaining risks

- **`Game.ts` does not implement `adjustVolume` yet** (Task 3). Until then the typecheck fails
  with the single expected error quoted above, and clicking a volume button in the running game
  logs `TypeError: this.actions?.adjustVolume is not a function`. This is the intended
  Task 1 + Task 2 state — no stub was added, per the brief.
- **`pointer-events: auto` was added on top of the brief's CSS.** It is required for the buttons
  to be clickable, but it is a deviation from the brief's literal CSS. If the plan's CSS is
  meant to be reproduced byte-for-byte elsewhere, this line needs to be acknowledged there too.
  Flagging it rather than shipping a silently non-interactive control.
- **`setVolumes` is currently never called** (Task 3 wires it). The pause screen therefore shows
  the static 90 / 85 / 80 placeholders until then. If Task 3 forgets to call `setVolumes` on
  entering the pause screen, the displayed percentages will silently lie about the real mix.
- The volume rows sit between the lede and the hints row on a 9:16 playfield. They were
  verified at a 720×1100 viewport; very short viewports (the `max-height: 420px` media query
  hides the lede but not the volume block) were not exercised.
- No bug was found outside the scope of this task; `src/core/Game.ts` and `src/audio/Synth.ts`
  were not touched.
