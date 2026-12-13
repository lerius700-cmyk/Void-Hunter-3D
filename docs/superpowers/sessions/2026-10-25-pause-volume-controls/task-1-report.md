# Task 1 — The three volume levels in `Synth`

**Status:** DONE

## Changes made

### `src/audio/Synth.ts`

- **`:46-53`** — Replaced the `DEFAULT_VOLUME = 0.8` / `SFX_BUS_GAIN = 0.85` pair with three named defaults:
  ```ts
  const DEFAULT_MUSIC_VOLUME = 0.9;
  const DEFAULT_SFX_VOLUME = 0.85;
  const DEFAULT_MASTER_VOLUME = 0.8;
  ```
  with the brief's doc comment ("the mix as designed … the pause screen's volume controls start here").

- **`:55-65`** — `LASER_GAIN_SCALE` is now `0.65 / DEFAULT_SFX_VOLUME` (value unchanged: `0.7647058823529412`). Its doc comment was rewritten to the brief's text: it names `DEFAULT_SFX_VOLUME` instead of `SFX_BUS_GAIN`, and it states explicitly that the scale is **frozen against the DEFAULT**, never against the live effects level — if it followed the slider the laser would be attenuated twice (voice + bus).

- **`:62`** (removed) — the `const BGM_BUS_GAIN = 0.9;` line was deleted entirely.

- **`:293-297`** — the state field became the three user-facing levels:
  ```ts
  private musicLevel = DEFAULT_MUSIC_VOLUME;
  private sfxLevel = DEFAULT_SFX_VOLUME;
  private volume = DEFAULT_MASTER_VOLUME;
  ```
  **Naming note (deviation from the brief's literal code, forced by TypeScript):** the brief names the private fields `musicVolume` / `sfxVolume` *and* asks for public getters with the same names returning `this.musicVolume` / `this.sfxVolume`. That is a duplicate identifier in the same class — `tsc` rejects it with `TS2300: Duplicate identifier`. The private backing fields are therefore named `musicLevel` / `sfxLevel`, and the public surface is exactly the one the brief's "Produces" block specifies (`get musicVolume()`, `get sfxVolume()`, `setMusicVolume()`, `setSfxVolume()`). The `volume` field keeps its original name and remains the master level.

- **`:449-451`** — the `sfxBusGain` getter now falls back to the live level instead of the old constant:
  ```ts
  get sfxBusGain(): number {
    return this.sfxBus?.gain.value ?? this.sfxLevel;
  }
  ```

- **`:459-497`** — added the public accessors next to the existing `get masterVolume()`:
  - `get musicVolume(): number` → `this.musicLevel`
  - `get sfxVolume(): number` → `this.sfxLevel`
  - `setMusicVolume(v: number): void` — clamps to 0..1, stores the value, and ramps the BGM bus over 50 ms **only when the music is audible** (`this.bgmAudible`); otherwise the bus is left alone and the next fade picks the new value up.
  - `setSfxVolume(v: number): void` — clamps to 0..1, stores the value, ramps the SFX bus over 50 ms.

- **`:404`** — `buildGraph` now seeds the SFX bus from the live level:
  ```ts
  sfxBus.gain.value = this.sfxLevel;
  ```

- **`:805, :817, :893, :907`** — the **four** BGM fade targets changed from `BGM_BUS_GAIN` to `this.musicLevel`:
  ```ts
  bus.gain.linearRampToValueAtTime(this.musicLevel, now + 0.15);
  ```
  (two in `startBgm()`, one in `switchBgmSource()`'s track branch, one in its shared tail).

### `src/core/Game.ts`

- **`:1045-1049`** — the `debug.audio()` probe gained the three volume fields (everything pre-existing was kept):
  ```ts
  volume: synth.masterVolume,
  musicVolume: synth.musicVolume,
  sfxVolume: synth.sfxVolume,
  masterVolume: synth.masterVolume,
  sfxBusGain: synth.sfxBusGain,
  ```

### Verification hygiene

- Line endings preserved: both files still contain **0 CRLF** bytes (LF), as the brief requires.
- `Select-String -Path 'src/audio/Synth.ts' -Pattern 'BGM_BUS_GAIN|SFX_BUS_GAIN|DEFAULT_VOLUME'` → **no match** (as expected by Step 4).
- Temporary probe script `tools/tmp-volume-probe.mjs` was moved to `.superpowers/trash/_trash_tmp-volume-probe.mjs` (deletion is blocked in this environment).

## Validation run and observed results

- `npx tsc --noEmit` → **exit 0, no output**.
  (First run failed with 6 errors — the `TS2300` duplicate-identifier collision described above — which is what drove the `musicLevel` / `sfxLevel` rename. After the rename: clean.)

- `npx vite build` → **exit 0**:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 48 modules transformed.
  rendering chunks...
  dist/index.html                 2.08 kB │ gzip:   1.09 kB
  dist/assets/style-DzhldWQY.css  15.28 kB │ gzip:   3.60 kB
  dist/assets/three-CuZ-T0YO.js   497.92 kB │ gzip: 127.70 kB
  dist/assets/index-BokIA4sZ.js 8,998.21 kB │ gzip: 6,657.71 kB
  ✓ built in 2.01s
  ```

- Preview server: port **4173** was free, started with `npx vite preview --port 4173 --strictPort` in the background; harness URL passed explicitly as `http://localhost:4173/?capture=1`. Server stopped at the end (4173 verified closed).

- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-volumes` → **12/12 checks passed**, `"errors": []`. All 12 rows in `aimcheck-volumes/report.json` have `ok: true`. The audio row is the load-bearing one for this task:
  ```json
  {
    "name": "audio mix and the OST track",
    "ok": true,
    "detail": "sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true"
  }
  ```
  → the mix is bit-identical to before the change (sfx 0.85, laser scale 0.7647, effective 0.65).

- Short Playwright probe (`tools/tmp-volume-probe.mjs`, using `tools/browser.mjs` → `launchChromium` with the swiftshader flags) → exit 0:
  ```json
  {
    "ctx": "running",
    "mode": "title",
    "track": { "ready": true, "playing": true, "decoding": false, "broken": false, "active": true, "source": "loop" },
    "muted": false,
    "volume": 0.8,
    "musicVolume": 0.9,
    "sfxVolume": 0.85,
    "masterVolume": 0.8,
    "sfxBusGain": 0.8500000238418579,
    "laserGainScale": 0.7647058823529412,
    "laserEffectiveGain": 0.650000018232009,
    "bgmPlaying": true
  }
  ```
  → `musicVolume` 0.9, `sfxVolume` 0.85, `masterVolume` 0.8, `sfxBusGain` 0.85, `laserEffectiveGain` 0.65, `ctx` "running". All expected values hit.

- Progress recorded in `docs/superpowers/progress.log`:
  ```
  task 1 synth volume levels complete, 2026-10-25T20:58:56
  ```

## Assumptions

- **The private field names deviate from the brief's literal snippet** (`musicLevel` / `sfxLevel` instead of `musicVolume` / `sfxVolume`), because the brief's own getter code is a duplicate identifier in TypeScript and cannot compile. The public API matches the brief's "Produces" contract exactly, so no downstream task (the pause screen sliders) is affected.
- `setMusicVolume` deliberately does not touch the BGM bus while `bgmAudible` is false — this is the brief's stated intent (never fade to an audible bus mid-pause). The consequence is that a music-level change made while the music is silent only takes effect on the next BGM fade, not instantly.
- `setSfxVolume` ramps unconditionally when the SFX bus exists, even while the game is paused — the brief's snippet does this and SFX deliberately bypass the pause lowpass, so the UI still audibly reflects the change.
- The `laserEffectiveGain` probe comment in `Game.ts` still reads `0.85 * 0.7647 = 0.65`; it was left as-is because it is still accurate (the default SFX level is still 0.85).

## Blockers / remaining risks

- **None blocking.**
- Risk carried into Task 2 (the pause screen): `setMusicVolume` while the BGM is paused stores the value but does not move the bus, so the slider will appear to have no effect until the music resumes. This matches the brief, but Task 2 should be aware that the *readback* (`get musicVolume()`) updates instantly while the *audible* bus does not.
- The `laserEffectiveGain` value in the probe is a float32 product (`0.650000018232009`), not exactly 0.65 — that is pre-existing float behaviour of `GainNode.value`, not a regression.
- No bugs were found outside the scope of this task.
