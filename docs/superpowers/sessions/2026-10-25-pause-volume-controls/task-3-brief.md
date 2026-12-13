# Task 3

Wiring the controls and persisting them

**Files:**
- Modify: `src/core/Game.ts` (the `HudActions` wiring, the localStorage load/save)

**Interfaces:**
- Consumes: Task 1's `synth.setMusicVolume / setSfxVolume / setVolume` and the getters;
  Task 2's `HudActions.adjustVolume(which, dir)` and `hud.setVolumes({...})`.
- Produces: the feature works end to end — a click changes the volume, the HUD repaints,
  and the value survives a reload.

- [ ] **Step 1: The constant and the helper methods**

In `src/core/Game.ts`, near the other module-level constants, add:

```ts
/** How much one click on a volume control moves the level. */
const VOLUME_STEP = 0.05;

/** Where the three volume levels are persisted. */
const VOLUME_KEY = 'vh3d.volumes';
```

Add these methods to the `Game` class (next to `saveBest`):

```ts
  /**
   * Apply a volume change coming from the pause screen, repaint the HUD and
   * persist the new mix.
   */
  private adjustVolume(which: 'music' | 'sfx' | 'master', dir: 1 | -1): void {
    const step = VOLUME_STEP * dir;
    if (which === 'music') synth.setMusicVolume(synth.musicVolume + step);
    else if (which === 'sfx') synth.setSfxVolume(synth.sfxVolume + step);
    else synth.setVolume(synth.masterVolume + step);
    this.hud.setVolumes({
      music: synth.musicVolume,
      sfx: synth.sfxVolume,
      master: synth.masterVolume,
    });
    this.saveVolumes();
  }

  /** Persist the three volume levels. */
  private saveVolumes(): void {
    try {
      localStorage.setItem(
        VOLUME_KEY,
        JSON.stringify({
          music: synth.musicVolume,
          sfx: synth.sfxVolume,
          master: synth.masterVolume,
        }),
      );
    } catch {
      /* storage unavailable — the levels are session-only */
    }
  }

  /**
   * Restore the volume levels. Called before the audio graph exists: the
   * `Synth` stores the values even with no context, and the graph is built
   * from them.
   */
  private loadVolumes(): void {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(VOLUME_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<Record<'music' | 'sfx' | 'master', number>>;
      if (typeof parsed.music === 'number') synth.setMusicVolume(parsed.music);
      if (typeof parsed.sfx === 'number') synth.setSfxVolume(parsed.sfx);
      if (typeof parsed.master === 'number') synth.setVolume(parsed.master);
    } catch {
      /* corrupt payload — keep the defaults */
    }
  }
```

- [ ] **Step 2: Hook the action into the HUD**

In `src/core/Game.ts`, the `this.hud.bind({...})` block gains one entry, after
`togglePostFx`:

```diff
       togglePostFx: () => {
         this.postFxEnabled = !this.postFxEnabled;
         this.postfx.setEnabled(this.postFxEnabled);
         this.hud.setScreenInfo({ muted: synth.muted, postFx: this.postFxEnabled });
       },
+      adjustVolume: (which, dir) => this.adjustVolume(which, dir),
     });
```

- [ ] **Step 3: Load the stored levels at boot**

In `src/core/Game.ts`, the constructor calls `this.loadBest();` right before
`this.bindUi();`. Add `this.loadVolumes();` next to it:

```diff
     this.best = this.loadBest();
+    this.loadVolumes();
     this.bindUi();
```

> `loadVolumes()` must run **before** the audio graph is built (the graph reads
> `this.sfxVolume`), and the constructor is before that ✓.

- [ ] **Step 4: Repaint the rows when the game pauses**

In `src/core/Game.ts`, `pause()` reads:

```ts
  pause(): void {
    if (this.phase !== 'PLAYING' && this.phase !== 'BOSS_FIGHT') return;
    this.world.phase = this.phase;
    this.setPhase('PAUSED');
    synth.setLowpass(true);
    synth.stopBgm();
  }
```

Change it to:

```ts
  pause(): void {
    if (this.phase !== 'PLAYING' && this.phase !== 'BOSS_FIGHT') return;
    // The pause screen shows the live mix, not the defaults.
    this.hud.setVolumes({
      music: synth.musicVolume,
      sfx: synth.sfxVolume,
      master: synth.masterVolume,
    });
    this.world.phase = this.phase;
    this.setPhase('PAUSED');
    synth.setLowpass(true);
    synth.stopBgm();
  }
```

- [ ] **Step 5: Typecheck and build**

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Expected: 0 errors, no output from tsc. (This task is what makes Task 2's missing
`adjustVolume` compile again.)

- [ ] **Step 6: Verify the whole chain with a script**

1. Check the port, start `npx vite preview --port <PUERTO>` in the background.
2. Run a Playwright script that:
   - loads `http://localhost:<PUERTO>/?capture=1`;
   - waits for the canvas and presses `Enter` to start;
   - waits 4 s;
   - presses `p` to pause and waits 500 ms;
   - reads the three readouts from the DOM
     (`.vh-hud__vol[data-vol="music"] .vh-hud__vol-val`, and the same for `sfx` and
     `master`);
   - clicks `.vh-hud__vol[data-vol="music"] .vh-hud__vol-btn[data-dir="1"]`;
   - waits 300 ms and re-reads the music readout;
   - reads `window.voidHunter.debug.audio()` and
     `JSON.parse(localStorage.getItem('vh3d.volumes'))`;
   - reloads the page, waits, and reads `debug.audio()` again to prove the value
     persisted;
   - prints all of it and closes.

**Expected:**

| Momento | MÚSICA (DOM) | `debug.audio().musicVolume` | localStorage |
|---|---|---|---|
| Al pausar | `90%` | `0.9` | `null` (nada escrito todavía) |
| Después del click en **+** | `95%` | `0.95` | `{"music":0.95,…}` |
| Después del reload | `90%` (el HUD vuelve al default) | `0.95` | `{"music":0.95,…}` |

> The DOM shows `90%` right after the reload because the rows are painted from the
> defaults when the screen is built; the first `pause()` repaints them with the stored
> value. The **probe** is the source of truth for the restored value ✓.

3. Run the harness:

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-volumes-wired
```

Expected: **12/12**.

Close the preview server when done.

- [ ] **Step 7: Record progress**

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 3 volume wiring + persistence complete, $(Get-Date -Format s)"
```

---
