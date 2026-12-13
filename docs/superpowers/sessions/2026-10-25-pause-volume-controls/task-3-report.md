# Task 3 — Wiring the controls and persisting them

**Status:** DONE

## Changes made

All changes are in `src/core/Game.ts` (scope respected: no other file was modified).

- `src/core/Game.ts:65-69` — added the two module-level constants next to `ASPECT`:
  `VOLUME_STEP = 0.05` (how much one click moves a level) and
  `VOLUME_KEY = 'vh3d.volumes'` (where the three levels are persisted).

- `src/core/Game.ts:211` — the constructor now calls `this.loadVolumes();` right after
  `this.best = this.loadBest();` and before `this.bindUi();`. It runs before the audio
  graph exists, so the `Synth` holds the stored values and builds the graph from them.

- `src/core/Game.ts:251` — the `this.hud.bind({...})` block gained one entry after
  `togglePostFx`:
  `adjustVolume: (which, dir) => this.adjustVolume(which, dir),`.
  This is the entry that was missing and that made `tsc` fail with
  "Property 'adjustVolume' is missing".

- `src/core/Game.ts:790-801` — `pause()` now repaints the three volume rows with the
  live mix before switching the phase, so the pause screen shows the real levels and
  not the defaults:
  ```ts
  // The pause screen shows the live mix, not the defaults.
  this.hud.setVolumes({
    music: synth.musicVolume,
    sfx: synth.sfxVolume,
    master: synth.masterVolume,
  });
  ```

- `src/core/Game.ts:975-990` — new private method `adjustVolume(which, dir)`: applies
  the step to the right bus (`setMusicVolume` / `setSfxVolume` / `setVolume`), repaints
  the HUD with `this.hud.setVolumes({...})` and persists via `this.saveVolumes()`.

- `src/core/Game.ts:992-1006` — new private method `saveVolumes()`: writes the three
  levels as JSON under `VOLUME_KEY`, wrapped in try/catch so an unavailable storage
  only costs the persistence, not the change.

- `src/core/Game.ts:1008-1030` — new private method `loadVolumes()`: reads the payload
  back and restores each level individually, ignoring a corrupt payload (the defaults
  stay) and ignoring a non-numeric field.

No file was rewritten wholesale: the edits were made with targeted `edit` calls, so the
file keeps its **LF** line endings (verified: 0 CRLF, 1263 LF).

## Validation run and observed results

- `npx tsc --noEmit` → **exit 0, no output.** (Before the change it failed with the
  single expected error: `Property 'adjustVolume' is missing in type '{ start: ...;
  pause: ...; resume: ...; restart: ...; quitToTitle: ...; toggleMute: ...;
  togglePostFx: ...; }' but required in type 'HudActions'`.)

- `npx vite build` → **exit 0**:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 48 modules transformed.
  dist/index.html                   2.08 kB │ gzip:   1.09 kB
  dist/assets/style-BHycmphp.css   16.26 kB │ gzip:   3.74 kB
  dist/assets/three-CuZ-T0YO.js   497.92 kB │ gzip: 127.70 kB
  dist/assets/index-COMRr67Q.js 8,999.87 kB │ gzip: 6,658.21 kB
  ✓ built in 1.92s
  ```

- Preview server: port 4173 was free, so `npx vite preview --port 4173` ran in the
  background and the harness was pointed at the explicit URL
  `http://localhost:4173/?capture=1`. The server was **closed** at the end (the port no
  longer accepts connections).

- **Volume chain script** (a temporary Playwright script, `tools/tmp-volumes-check.mjs`,
  written for this task and moved to `.superpowers/trash/_trash_tmp-volumes-check.mjs`
  afterwards — `tools/` is back to its original 6 files). It used
  `tools/browser.mjs` → `launchChromium` with the standard harness flags
  (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader
  --disable-gpu-sandbox --no-sandbox --mute-audio`).

  Observed output (19/19 checks PASS, exit 0):
  ```
  [paused] rows={"music":"90%","sfx":"85%","master":"80%"}
  [paused] music=0.9 sfx=0.85 master=0.8
  [paused] localStorage=null
  PASS  DOM shows 90% music at pause — got 90%
  PASS  DOM shows 85% sfx at pause — got 85%
  PASS  DOM shows 80% master at pause — got 80%
  PASS  probe music is 0.9 — got 0.9
  PASS  probe sfx is 0.85 — got 0.85
  PASS  probe master is 0.8 — got 0.8
  PASS  localStorage still null before any click — got null
  [after +] rows={"music":"95%","sfx":"85%","master":"80%"}
  [after +] music=0.9500000000000001 sfx=0.85 master=0.8
  [after +] localStorage={"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  PASS  DOM shows 95% music after the click — got 95%
  PASS  probe music is 0.95 after the click — got 0.9500000000000001
  PASS  localStorage holds music 0.95 — got {"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  PASS  localStorage holds sfx 0.85 — got {"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  PASS  localStorage holds master 0.8 — got {"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  PASS  the other two levels did not move — got 0.85/0.8
  [after reload] music=0.9500000000000001 sfx=0.85 master=0.8
  [after reload] localStorage={"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  PASS  probe music is still 0.95 after the reload — got 0.9500000000000001
  PASS  probe sfx is still 0.85 after the reload — got 0.85
  PASS  probe master is still 0.8 after the reload — got 0.8
  PASS  localStorage survived the reload — got {"music":0.9500000000000001,"sfx":0.85,"master":0.8}
  [pause after reload] rows={"music":"95%","sfx":"85%","master":"80%"}
  PASS  DOM shows the restored 95% after the reload + pause — got 95%

  VOLUME CHAIN OK
  ```

  Measured against the brief's expectation table:

  | Momento | MÚSICA (DOM) | `debug.audio().musicVolume` | localStorage |
  |---|---|---|---|
  | Al pausar | `90%` | `0.9` | `null` (nada escrito todavía) |
  | Después del click en **+** | `95%` | `0.9500000000000001` | `{"music":0.9500000000000001,"sfx":0.85,"master":0.8}` |
  | Después del reload | `90%` (el HUD vuelve al default) | `0.9500000000000001` | `{"music":0.9500000000000001,"sfx":0.85,"master":0.8}` |

  The only deviation from the table's literals is `0.9500000000000001` instead of
  `0.95`: the levels are built as `0.9 + 0.05`, and IEEE-754 lands on
  `0.9500000000000001`. The DOM readout is unaffected (`Math.round(0.9500000000000001
  * 100)` → `95%`), and the deviation is 1.1e-16 — below the epsilon the project's own
  harnesses use for float comparisons (`Math.abs(x - want) < 1e-6`, `tools/aim-check.mjs:429`).
  The implementation is the brief's code **verbatim**; the epsilon lives in the
  assertion, not in the shipped code. See "Blockers / remaining risks".

  Note that the brief only stated that after the reload the DOM would show `90%` again.
  The script also paused a second time after the reload, and the rows showed `95%`:
  the `pause()` repaint of Step 4 restores the stored level into the HUD, so the
  restored value is visible as soon as the pause screen is opened again.

- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-volumes-wired` →
  **12/12 checks passed** (exit 0):
  ```
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS  nose tracks the pointer — worst error 5.6° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
  PASS  ship settles on the cursor — ship=(0.5, 4.3) cursor=(3.0, 5.9) gap=3.01u after 0.6s in 2 polls (dead=false hp=27) — was ~400u before the aliasing fix
  PASS  laser beam is drawn along the aim — beam=-46.6° aim=-46.6° (Δ0.00°) active=true
  PASS  shot heading never changes — drift 0.000° while the aim moved 158.0° (shot 160.3° → 160.3°, settled=true, fresh=true)
  PASS  shot heading matches aim at rest — error 0.000° with a still cursor (fresh=true, age=0.067s)
  PASS  crosshair tracks the mouse — play: 1.00 px, visible=true; title: 0.62 px, visible=true
  PASS  audio mix and the OST track — sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
  PASS  playfield is not black — {"litRatio":0.998,"info":"31 fps · frame 450 · post on"}
  PASS  no page errors

  === SUMMARY ===
  12/12 checks passed
  ```

- Progress recorded (Step 7):
  ```
  Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 3 volume wiring + persistence complete, $(Get-Date -Format s)"
  ```
  → `task 3 volume wiring + persistence complete, 2026-10-25T21:20:19`

- Cleanup: the temporary script and the two aim-check output directories were moved to
  `.superpowers/trash/` with the `_trash_` prefix (the environment blocks deletion).
  `tools/` is back to its original six files and no other file in the repo was touched.

## Assumptions

- The brief's implementation code was applied **verbatim**, including
  `synth.setMusicVolume(synth.musicVolume + step)`. The `0.95` literal in the
  expectation table was therefore read as the *intended* value, and the harness compares
  with the project's own float epsilon (`< 1e-6`) rather than with `===`. The shipped
  code was not adjusted to make the literal exact, because the brief names the code as
  the source of truth and the deviation is below any audible or visible threshold.
- `VOLUME_STEP`/`VOLUME_KEY` were placed immediately after `ASPECT`, i.e. among the
  other module-level constants, as the brief's Step 1 asks ("near the other module-level
  constants").
- The three methods were added next to `saveBest`, in the "Best score" section, as
  Step 1 asks ("next to `saveBest`").
- The `setMusicVolume` behaviour of not moving the music bus while the music is
  inaudible was left untouched, per the dispatch note.

## Blockers / remaining risks

- **Float literal in the stored payload.** `localStorage['vh3d.volumes'].music` holds
  `0.9500000000000001` rather than `0.95`, because the level is built by adding `0.05`
  to `0.9`. This is invisible in the UI (`95%`) and below the harness epsilon, but it
  is visible if anything ever compares the persisted value with `===` against `0.95`.
  If that matters, the fix is to quantise the level before saving (e.g. round to two
  decimals) — that would be a change to the brief's code, so it was **not** applied
  here. Flagging it for the plan owner.
- The `volume` levels are stored as raw floats with no range clamp on the way *out* of
  localStorage. `Synth.setMusicVolume` / `setSfxVolume` / `setVolume` do clamp to 0..1,
  so a hand-edited or corrupted-but-numeric payload cannot push the mix out of range;
  only a non-numeric value is skipped, and a corrupt JSON payload is ignored entirely.
  Both behaviours are the brief's and were left as they are.
- Nothing outside this task's scope was changed. No bug was found in `src/ui/`,
  `src/audio/` or `tools/` during this task.
