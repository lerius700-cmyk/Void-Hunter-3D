# Fix wave final — revisión de rama

Contexto común: `brief-00-common.md`. Ledger: `progress.md` (mismo directorio).
Plan: `docs/superpowers/plans/2026-10-24-ost-loop-volumes-crosshair.md`.
Revisión final: `final-review-brief.md` + el informe del revisor (está en el ledger).

Estos son los hallazgos que la revisión final de rama dejó **pendientes**. Son todos
mecánicos y están escritos con el código literal. Aplicá **los 12**, en orden, y
re-verificá todo.

**Archivos a tocar:**
`src/audio/TrackPlayer.ts`, `src/audio/Synth.ts`, `src/core/Game.ts`, `src/core/Input.ts`,
`src/render/FieldRenderer.ts`, `src/sim/World.ts`, `tools/aim-check.mjs`, `README.md`,
`.gitignore`, `tools/` (limpieza). **Nada más.**

**No toques:** `src/core/settings.ts`, `src/render/Crosshair.ts`, `src/ui/hud.css`,
`src/render/geometry/`, `src/fx/`, `OST/`, `package.json`.

---

# FW1 — El `GainNode` huérfano en el `catch` de `startIfReady()`  (IMPORTANTE)

**Archivo:** `src/audio/TrackPlayer.ts`.

El `GainNode` se crea como variable local **dentro** del `try` y sólo se asigna a
`this.gain` después de las llamadas que pueden lanzar. Si una de esas lanza, el
`catch` lee `this.gain`, que sigue siendo `null` → el gain real, ya conectado al bus,
**nunca se desconecta**: queda huérfano y silencioso en cada arranque fallido.

**Reemplazá el método `startIfReady()` entero por:**

```ts
  private startIfReady(): void {
    if (!this.wanted || this.source || !this.ctx || !this.dest) return;
    const buffer = this.requestedSource === 'loop' ? this.loopBuffer : this.buffer;
    if (!buffer) return;
    // The gain is kept in a local so the catch below can disconnect the real
    // node even when the failure happens between creating the gain and
    // publishing it to `this.gain`.
    let gain: GainNode | null = null;
    try {
      const g = this.ctx.createGain();
      gain = g;
      // Fade in: the track takes over from the synth patterns that were
      // covering for the decode, and a hard start would punch a hole in the
      // mix.
      const now = this.ctx.currentTime;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(TRACK_GAIN, now + TRACK_FADE_IN_S);
      g.connect(this.dest);

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = buffer.duration;
      src.connect(g);
      src.start(0);

      this.gain = g;
      this.source = src;
      this.sourceKind = this.requestedSource;
      this.onStart();
    } catch {
      // A track that cannot start must not leave the game silent: hand the
      // BGM back to the synth patterns.
      this.failed = true;
      this.source = null;
      this.sourceKind = null;
      this.gain = null;
      if (gain) {
        try {
          gain.disconnect();
        } catch {
          /* already detached */
        }
      }
      this.onFailure();
    }
  }
```

---

# FW2 — El synth tapa a la pista mientras decodifica  (IMPORTANTE)

Este es el hallazgo D1b: `switchBgmSource(true)` apagaba el patrón sintetizado **antes**
de que la pista existiera, dejando el juego sin música durante los 300 ms - 1,5 s que
tarda el decode. Ahora el synth queda **debajo** de la pista hasta que la pista arranca.

## FW2a — `src/audio/TrackPlayer.ts`

Agregá la constante junto a `SOURCE_FADE_S`:

```ts
/** Fade applied when the track starts, so it eases in over the synth. */
const TRACK_FADE_IN_S = 0.25;
```

Cambiá el constructor para recibir un segundo callback:

```ts
  /**
   * @param onFailure Called once if the track cannot be decoded — a browser
   *   without Opus support, for instance — so the caller can fall back.
   * @param onStart Called when a source actually starts playing, so the
   *   caller can hand the BGM over from whatever was covering for it.
   */
  constructor(
    private readonly onFailure: () => void = () => {},
    private readonly onStart: () => void = () => {},
  ) {}
```

## FW2b — `src/audio/Synth.ts`

**El constructor del TrackPlayer:**

```diff
-  private readonly track = new TrackPlayer(() => this.onTrackFailed());
+  private readonly track = new TrackPlayer(
+    () => this.onTrackFailed(),
+    () => this.onTrackStarted(),
+  );
```

**El método nuevo** (junto a `onTrackFailed`):

```ts
  /**
   * The recorded track just started playing: hand the BGM over from the synth
   * patterns that were covering for the decode.
   */
  private onTrackStarted(): void {
    if (!this.running) return;
    this.running = false;
    this.haltScheduler();
  }

  /**
   * Start the synth patterns as an underlay for a track that is still
   * decoding. Six minutes of Opus takes a few hundred milliseconds to decode,
   * and a silent menu is worse than a synthesized pattern for that long.
   * `onTrackStarted` halts them when the track takes over.
   */
  private startSynthUnderlay(): void {
    const ctx = this.ctx;
    if (!ctx || this.running) return;
    this.running = true;
    this.step = 0;
    this.jingleBar = 0;
    this.nextStepTime = ctx.currentTime + 0.05;
    this.startScheduler();
  }
```

**`switchBgmSource`**: en la rama `if (useTrack)`, reemplazá

```ts
    if (useTrack) {
      this.running = false;
      this.haltScheduler();
      this.track.play(ctx, bus, this.trackSource);
```

por

```ts
    if (useTrack) {
      this.track.play(ctx, bus, this.trackSource);
      // The track may still be decoding. Keep the synth patterns running
      // underneath so the menu is never silent; `onTrackStarted` hands the BGM
      // over when the track actually starts.
      if (this.track.playing) {
        this.running = false;
        this.haltScheduler();
      } else {
        this.startSynthUnderlay();
      }
```

**`startBgm`**: en la rama de la pista, después de `this.track.play(ctx, bus, this.trackSource);`, agregá

```ts
      // The track may still be decoding: keep the synth patterns going as an
      // underlay until it takes over.
      if (!this.track.playing) this.startSynthUnderlay();
```

---

# FW3 — El título arranca la música pase lo que pase  (IMPORTANTE)

**Archivo:** `src/core/Game.ts`, el `unlock` (alrededor de la línea 820).

Hoy:

```ts
    const unlock = () => {
      void synth.unlock().then(() => {
        if (this.phase === 'TITLE') synth.startBgm();
      });
    };
```

El problema: con **Enter** (el gesto más común) el handler de teclas de `Game` ya
arrancó la partida, así que la fase ya no es `TITLE` → `startBgm()` nunca se llama → el
bus queda en 0 y el título queda mudo.

Reemplazá por:

```ts
    const unlock = () => {
      void synth.unlock().then(() => {
        // Start the BGM whatever phase we are in: `setBgmMode` already chose
        // the source, and the menus need their music even when the first
        // gesture is the one that starts the run.
        synth.startBgm();
      });
    };
```

---

# FW4 — La pausa nunca pausa  (IMPORTANTE)

**Archivo:** `src/core/Game.ts`.

Los dos handlers de teclado (el de `Game` y el del HUD) ven la **misma** tecla, y el del
HUD lee la fase de **un frame atrás**. Con `p`: `Game` pausa → el HUD todavía cree que
está en `PLAYING` → llama `a.pause()` → `togglePause()` → **reanuda**. Net: nunca pausa.

La solución: que las acciones sean **idempotentes** (setters), no toggles.

**a) `Game.ts`, reemplazá `togglePause()` por tres métodos:**

```ts
  /**
   * Pause the game. Idempotent on purpose: the HUD's key handler and this
   * class's own handler both see the same key event, and a toggle would undo
   * itself.
   */
  pause(): void {
    if (this.phase !== 'PLAYING' && this.phase !== 'BOSS_FIGHT') return;
    this.world.phase = this.phase;
    this.setPhase('PAUSED');
    synth.setLowpass(true);
    synth.stopBgm();
  }

  /** Resume the game. Idempotent, for the same reason as `pause`. */
  resume(): void {
    if (this.phase !== 'PAUSED') return;
    this.setPhase(this.world.boss.active ? 'BOSS_FIGHT' : 'PLAYING');
    synth.setLowpass(false);
    synth.startBgm();
  }

  private togglePause(): void {
    if (this.phase === 'PAUSED') this.resume();
    else this.pause();
  }
```

**b) `Game.ts`, las acciones del HUD** (dentro de `this.hud.bind({...})`):

```diff
-      start: () => this.startRun(),
-      pause: () => this.togglePause(),
-      resume: () => this.setPhase('PLAYING'),
-      restart: () => this.startRun(),
+      // The Enter key reaches both this class's key handler and the HUD's, so
+      // every screen action has to be idempotent: the second one must not
+      // start a second run or undo the first.
+      start: () => {
+        if (this.phase === 'TITLE') this.startRun();
+      },
+      pause: () => this.pause(),
+      resume: () => this.resume(),
+      restart: () => {
+        // A run is already starting (the Enter key): do not start a second.
+        if (this.phase === 'BRIEFING') return;
+        this.startRun();
+      },
```

**c) `Game.ts`, el handler de teclas**: la tecla `f` (post-FX) y `Ctrl+M` (mute) las
manejan **los dos** handlers, así que se cancelan entre sí. Que el de `Game` consuma el
evento:

```diff
       if (k === 'm' && (e.ctrlKey || e.metaKey)) synth.toggleMute();
-      if (k === 'f') {
+      if (k === 'f') {
         this.postfxEnabled = !this.postfxEnabled;
         this.postfx.setEnabled(this.postfxEnabled);
+        // The HUD toggles the post-FX on the same key: let only one of them
+        // act, or the two toggles cancel out.
+        e.stopImmediatePropagation();
       }
```

Y para el mute, agregá `e.stopImmediatePropagation();` **dentro** de la rama del
`Ctrl+M`:

```ts
      if (k === 'm' && (e.ctrlKey || e.metaKey)) {
        synth.toggleMute();
        // The HUD toggles the mute on the same key.
        e.stopImmediatePropagation();
      }
```

> Ojo: `stopImmediatePropagation` corta los listeners **de la misma ventana**, así que
> el `Input` (que escucha `keydown` en `window` para el movimiento) tampoco va a ver esa
> tecla. No le importa: no usa `f` ni `m`.

---

# FW5 — El NDC se sale de [-1, 1] con el mouse en el letterbox  (IMPORTANTE)

**Archivo:** `src/core/Input.ts`, el handler `updatePointer`.

El listener de `pointermove` está en `window`, así que mover el mouse fuera del canvas
(la franja lateral de la ventana) deja el NDC en ±2,5 → el punto proyectado cae fuera
del frustum → **la mira desaparece, el cursor del SO también, y la nariz se clava hacia
un punto fuera del campo** (antes el aim interpolaba y no se nota tanto).

Reemplazá las dos asignaciones:

```ts
      // The listener is on `window`, so moving into the letterbox would push
      // the NDC outside [-1, 1] and the aim would point off the playfield.
      // Clamping keeps the pointer on the edge of the canvas.
      this.pointer.ndcX = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      this.pointer.ndcY = Math.max(-1, Math.min(1, -(((e.clientY - r.top) / r.height) * 2 - 1)));
```

---

# FW6 — El −35% del laser era −32%  (IMPORTANTE)

**Archivo:** `src/audio/Synth.ts`.

`0.85 × 0.8 = 0.68` es **−32%**, no −35%. Como el pedido es "−35% total", la escala de
la voz tiene que dejar el total en 0.65.

Reemplazá:

```ts
/**
 * The laser voice gets an EXTRA attenuation on top of the bus reduction, so
 * its TOTAL gain lands exactly 35% below the original: `SFX_BUS_GAIN *
 * LASER_GAIN_SCALE` = 0.85 * 0.7647 = 0.65. The scale lives on the voice, not
 * on the bus, because the bus already applies its own reduction.
 */
const LASER_GAIN_SCALE = 0.65 / SFX_BUS_GAIN;
```

(va justo debajo de `const SFX_BUS_GAIN = 0.85;`)

El resto de los usos de `LASER_GAIN_SCALE` **no cambian**.

---

# FW7 — `hideAll()` no oculta el crosshair

**Archivo:** `src/render/FieldRenderer.ts`, método `hideAll()`.

Agregá al final del método:

```ts
    this.laser.mesh.visible = false;
    // The crosshair is UI, not scenery, but "hide everything" has to mean
    // everything.
    this.crosshair.setVisible(false);
  }
```

---

# FW8 — El comentario de `Bullet.style` no dice de quién es el misil

**Archivo:** `src/sim/World.ts`, campo `style` de `Bullet` (alrededor de la línea 130).

```ts
  /**
   * 0 = bolt, 1 = orb, 2 = heavy, 3 = spiral, 4 = homing missile.
   * Style 4 is the PLAYER's missile (the `M` key): it homes on purpose, so it
   * is the one bullet that keeps re-aiming itself.
   */
  style: number;
```

---

# FW9 — `dispose()` deja el flag `cursorHidden` en `true`

**Archivo:** `src/core/Game.ts`, método `dispose()`.

```diff
     document.body.classList.remove('vh-cursor-hidden');
+    this.cursorHidden = false;
```

---

# FW10 — El harness no verificaba el OST  (IMPORTANTE)

**Archivo:** `tools/aim-check.mjs`.

El check `audio mix gains` miraba las constantes del mix pero **nunca** miraba si la
pista estaba sonando ni cuál era el source: el contrato #1 estaba sin cobertura.

**a) En el bloque del título** (el que mide el crosshair en la pantalla de título),
después de leer `titleCross`, agregá el desbloqueo del audio y la espera del decode:

```js
  // Unlock the audio with a click and wait for the recorded track to decode:
  // the menus must play the 24 s loop of the recording, not the synth
  // patterns.
  await page.mouse.click(box.x + titleMouseX, box.y + titleMouseY);
  let titleAudio = null;
  for (let i = 0; i < 40; i++) {
    titleAudio = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
    if (titleAudio?.track?.playing) break;
    await sleep(250);
  }
```

**b) Reemplazá el check `audio mix gains` por este** (mismo lugar, mismo nombre con dos
palabras de diferencia):

```js
  // ---- The mix, AND the recorded track that is supposed to be playing.
  const mix = await page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const effective = mix ? mix.sfxBusGain * mix.laserGainScale : NaN;
  const titleTrack = titleAudio?.track;
  const playTrack = mix?.track;
  check(
    'audio mix and the OST track',
    !!mix &&
      mix.ctx === 'running' &&
      Math.abs(mix.sfxBusGain - 0.85) < 1e-6 &&
      Math.abs(effective - 0.65) < 1e-6 &&
      !!titleTrack &&
      titleTrack.playing &&
      !titleTrack.broken &&
      titleTrack.source === 'loop' &&
      !!playTrack &&
      playTrack.playing &&
      !playTrack.broken &&
      playTrack.source === 'full',
    `sfx=${mix?.sfxBusGain} laser=${mix?.laserGainScale} effective=${effective.toFixed(4)}; ` +
      `title: ${titleTrack ? `${titleTrack.source} playing=${titleTrack.playing}` : 'n/a'}; ` +
      `play: ${playTrack ? `${playTrack.source} playing=${playTrack.playing}` : 'n/a'}`,
  );
```

**c) El nombre del check cambió**: `audio mix gains` → `audio mix and the OST track`.
Actualizá el README (FW11) y el docstring de la cabecera del harness si la menciona.

**d) Exponé `bgmPlaying` en el probe** (`src/core/Game.ts`, la entrada `audio:` del objeto
`debug`): agregá una línea más

```ts
        bgmPlaying: synth.bgmPlaying,
```

---

# FW11 — README: el nombre de la fila y el −35%

**Archivo:** `README.md`.

**a)** La tabla de checks de la sección "Verificación": la primera fila dice
`| `camera dollied back` |` → el nombre real es dinámico. Reemplazá por:

```
| `camera at CAMERA_DISTANCE = 60` | `camZ` = `CAMERA_DISTANCE` y el playfield entero entra en cuadro |
```

**b)** La fila del check de audio:

```
| `audio mix gains` | bus de SFX en 0.85 y escala del laser en 0.8 (efectivo 0.68) |
```

por

```
| `audio mix and the OST track` | bus de SFX en 0.85, laser con un total de 0.65 (−35%), y la pista grabada sonando: loop de 24 s en el título, pista completa en juego |
```

**c)** La nota de implementación del laser dice "un 35% más bajo que antes" — con FW6 eso
ahora es cierto, pero la fórmula que escribe es `0.85 × 0.8 = 0.68`. Corregí la frase
para que diga la escala real:

```
El laser (click derecho) lleva además `LASER_GAIN_SCALE`, o sea un 23,5% más
sólo sobre su voz: el total es `0.85 × 0.7647 = 0.65`, un 35% más bajo que antes. El
scale va en la **ganancia de la voz**, no en el bus, porque el bus ya lo aplica: si
fuera al revés, el laser bajaría dos veces.
```

**d)** Agregá una nota corta sobre el *underlay* del synth, al final de la sección "Notas
de implementación":

```
**Por qué el synth sigue sonando un instante después de pedir la pista.** Decodificar
6:02 de Opus tarda de 300 ms a 1,5 s. Durante esa ventana el patrón sintetizado sigue
debajo de la pista y la pista entra con un fade de 250 ms cuando el decode aterriza
(`onTrackStarted` corta el scheduler). Un menú en silencio durante medio segundo se
siente como un error; una transición de medio segundo no.
```

---

# FW12 — Limpieza: seis scripts de scratch en `tools/`

**Archivos:** `tools/` (6 archivos) y `.gitignore`.

En `tools/` quedaron seis scripts de depuración de sesiones anteriores, que ya no
sirven: `tmp-audio-check.mjs`, `tmp-bigger-laser.mjs`, `tmp-bottom.mjs`, `tmp-final.mjs`,
`tmp-homing.mjs`, `tmp-hull.mjs`. No los referencia nada y `.gitignore` no los cubre.

**El borrado está bloqueado**, así que hay que **moverlos**:

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
New-Item -ItemType Directory -Force -Path '.\.superpowers\trash' | Out-Null
foreach ($f in @('tmp-audio-check.mjs','tmp-bigger-laser.mjs','tmp-bottom.mjs','tmp-final.mjs','tmp-homing.mjs','tmp-hull.mjs')) {
  Move-Item -Path ".\tools\$f" -Destination ".\.superpowers\trash\_trash_$f" -Force
}
```

Y agregá al final de `.gitignore`:

```
# Scratch scripts written by the harnesses during a session.
tools/tmp-*.mjs
```

**No muevas** `tools/browser.mjs`, `aim-check.mjs`, `playtest.mjs`, `single-file.mjs`,
`verify-single.mjs` ni `encode-ost.mjs`.

---

# Verificación (obligatoria, en este orden)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Levantá el preview (4173 si está libre, si no 4174) y corré el harness:

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-final-wave
```

**Criterio: 12/12 checks passed**, y el detalle de la fila del OST tiene que decir:

- `title: loop playing=true`
- `play: full playing=true`
- `effective=0.6500`

Después:

```powershell
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-final-wave-single
```

**Criterio: 12/12** también contra `file://`, `npm run verify` OK, y anotá el **tamaño
exacto en bytes** del HTML nuevo.

Y el playtest:

```powershell
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-final-wave
```

**Criterio: 0 errores, 0 warnings.**

Cerrá el servidor `vite preview` cuando termines.

**Si algún check falla, NO lo declaresdone:** diagnosticá y reportá con los valores
medidos. En particular, si la fila del OST falla porque el decode no llega a tiempo,
subí el presupuesto del poll (no las tolerancias) y volvé a correr.

---

# Reporte

Escribí el reporte en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\final-fix-report.md`
con:
- los 12 cambios (archivo:línea),
- la salida de `npx tsc --noEmit`, `npx vite build`,
- las 12 filas del aim-check (http y file://),
- la salida del playtest,
- `npm run verify` y el tamaño en bytes del HTML,
- qué cambiaste de las **citas de línea de los reportes** anteriores (no hace falta: las
  dejás como están, son navegación).

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
