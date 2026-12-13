# gstack-review — fix wave (AUTO-FIX) + paquete de preguntas

**Repo:** `F:\AI\MM\void-hunter-3d` (sin repo git: el "diff" son los archivos de los dos
planes, reconstruido desde los ledgers).
**Alcance del candidato:** `.superpowers\sdd\gstack-review-2026-10-26\candidate.md`.
**Checklist aplicado:** `C:\Users\Lerius\gstack\review\checklist.md` (2 pasadas) + los
especialistas `testing`, `performance`, `simplification`, `security`, `maintainability`.

Este documento tiene dos partes:
- **PARTE 1 — los AUTO-FIX** (los aplica un implementador).
- **PARTE 2 — el paquete ASK** (los decide el humano; NO los apliques).

---

# PARTE 1 — AUTO-FIX (12 cambios, todos mecánicos)

## Grupo A — el harness (`tools/aim-check.mjs`): la gate no medía lo que decía

### A1 — Las ganancias y el reload, contra valores NO default

Hoy los checks de audio comparan las ganancias aplicadas contra los **defaults**
(0.85 / 0.80) — que es exactamente lo que reporta un bus **sin cablear**. Una regresión
donde el slider mueve el nivel pero nunca llega al `GainNode` es invisible.

**a)** En el bloque del check de los volúmenes, después de la ronda de botones, **dejá
sfx y master un paso arriba** (no los bajes de vuelta):

```js
  // Leave sfx and master one step up too: the applied-gain check below
  // compares the buses against player-set values, not against the defaults —
  // comparing against the defaults would pass even if the slider never
  // reached the GainNode.
  await clickVol('sfx', '1');
  await clickVol('master', '1');
```

**b)** En el check `the pause screen has three volume controls`, los valores esperados
**suben**:

- `vol1.sfx` ya no es `'85%'` sino `'90%'`, y `vol1.master` ya no es `'80%'` sino `'85%'`
  (porque la ronda de ida y vuelta ahora termina con un `+`).
- `up.sfx` pasa a `'95%'` y `up.master` a `'90%'` (suben dos pasos desde 85/80).
- `mix1.sfxVolume` → 0.9, `mix1.masterVolume` → 0.85.
- `stored1.sfx` → 0.9, `stored1.master` → 0.85.

**c)** En el check `the audio buses run at the levels the player set`, los valores
esperados pasan a ser los **no default**:

```js
      Math.abs(gainMix.bgmBusGain - 0.95) < 0.01 &&
      Math.abs(gainMix.sfxBusGain - 0.9) < 0.01 &&
      Math.abs(gainMix.masterGain - 0.85) < 0.01,
```

**d)** En el check `the volume mix survives a reload`, assertá **los tres** niveles
restaurados, no sólo el de la música:

```js
  check(
    'the volume mix survives a reload',
    !!afterReload &&
      Math.abs(afterReload.musicVolume - 0.95) < 1e-6 &&
      Math.abs(afterReload.sfxVolume - 0.9) < 1e-6 &&
      Math.abs(afterReload.masterVolume - 0.85) < 1e-6,
    afterReload
      ? `music=${afterReload.musicVolume} sfx=${afterReload.sfxVolume} master=${afterReload.masterVolume}`
      : 'no audio probe',
  );
```

### A2 — El contexto de audio real, no `synth.ready`

`synth.ready` es `ctx !== null && sfxBus !== null`: un `AudioContext` **suspendido**
(que es lo que queda si el `resume()` es rechazado) reporta `'running'` igual.

**a) En `src/audio/Synth.ts`,** agregá el getter real:

```ts
  /** The real state of the audio context, for the capture harness. */
  get ctxState(): AudioContextState {
    return this.ctx?.state ?? 'none';
  }
```

**b) En `src/core/Game.ts`,** en el probe `audio:`, agregá:

```diff
         ctx: synth.ready ? 'running' : 'none',
+        ctxState: synth.ctxState,
```

**c) En `tools/aim-check.mjs`,** en el check `audio mix and the OST track`, sumá la
condición real:

```js
      mix.ctxState === 'running' &&
```

y dejá `mix.ctx` como estaba (sigue sirviendo para distinguir "sin contexto" de
"con contexto colgado").

### A3 — Los errores de la recarga tienen que fallar el gate

El check `no page errors` corre **antes** de la recarga: cualquier excepción que
dispare el `page.reload()` o el boot posterior queda en el array y nunca se asserta.

**En `tools/aim-check.mjs`:** al final de `main()`, después del check del reload, agregá
una última aserción:

```js
  // The reload above is the most likely place for a new exception (it parses
  // the persisted mix and re-registers every listener), and the 'no page
  // errors' row ran before it.
  check('no page errors after the reload', errors.length === 0, errors.slice(0, 5).join(' | '));
```

> Eso deja el harness en **16 checks**. Actualizá el conteo en el reporte y en el README
> (la tabla de checks).

### A4 — Los `sleep()` fijos del bloque nuevo → polls con deadline

El bloque de volúmenes es el único que usa esperas fijas; el resto del harness **pola**
(`ensureAlive`, el bucle de settle, el poll del audio del título). Un `sleep(600)`
esperando que el juego procese una tecla es exactamente el tipo de temporización que
ya produjo un flake de 1 de 3 corridas.

**En `tools/aim-check.mjs`:**

**a)** Agregá **dos** helpers de poll, junto a los helpers existentes del archivo:

```js
/**
 * Polls until `read()` returns exactly `want`, or the deadline passes.
 */
async function waitUntil(read, want, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (Date.now() < deadline) {
    if (value === want) return value;
    await sleep(50);
    value = await read();
  }
  return value;
}

/**
 * Polls until `read()` returns something different from `other`, or the
 * deadline passes. Used to wait for the HUD to repaint after a click.
 */
async function waitUntilChanged(read, other, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (Date.now() < deadline) {
    if (value !== other) return value;
    await sleep(50);
    value = await read();
  }
  return value;
}
```

**b)** Reemplazá las esperas fijas del bloque de volúmenes.

La pausa, en vez de `sleep(600)`:

```js
  // Pause, and wait for the game to actually be paused.
  await page.keyboard.press('p');
  const phasePaused = await waitUntil(
    () => page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null),
    'PAUSED',
  );
```

El `clickVol`, en vez de `sleep(250)` después de cada click:

```js
  const clickVol = async (key, dir) => {
    const before = (await readVol())[key];
    await page.click(`.vh-hud__vol[data-vol="${key}"] .vh-hud__vol-btn[data-dir="${dir}"]`);
    return waitUntilChanged(async () => (await readVol())[key], before);
  };
```

El reanudar, en vez de `sleep(600)`:

```js
  // Resume, and wait for the game to be running again.
  await page.keyboard.press('p');
  const phaseResumed = await waitUntil(
    () => page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null),
    'PLAYING',
  );
```

La recarga, en vez de `sleep(1200)`:

```js
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await waitUntil(
    async () => {
      const a = await readMix();
      return a && Math.abs(a.musicVolume - 0.95) < 1e-6 ? a : null;
    },
    null,
  );
  const afterReload = await readMix();
```

> Ojo con ese último: `waitUntil(read, null)` compara por igualdad, y el valor inicial ya
> es `null` → saldría al primer paso. Usá esta forma, que es la correcta:

```js
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await waitUntilChanged(
    async () => {
      const a = await readMix();
      return !!a && Math.abs(a.musicVolume - 0.95) < 1e-6;
    },
    false,
  );
  const afterReload = await readMix();
```

### A5 — El bloque de volúmenes no debe abortar el harness

Un `page.click` con un selector que no existe **lanza** y aborta `main()`: se pierde el
`report.json` y los otros 15 checks. Un solo defecto del bloque nuevo destruye el valor
diagnóstico de toda la gate.

**En `tools/aim-check.mjs`:** antes de la ronda de botones, probá que los seis botones
existen, y envolvé los clicks en try/catch:

```js
  // A missing or renamed button must not abort the whole harness: the
  // exception would skip the other checks and report.json would never be
  // written.
  const volButtons = await page.evaluate(
    () => document.querySelectorAll('.vh-hud__vol-btn').length,
  );
  let clickError = null;
  try {
    await clickVol('music', '1');
    ...
  } catch (err) {
    clickError = String(err).slice(0, 160);
  }
```

Y sumá `volButtons === 6 && !clickError` a la condición del check.

## Grupo B — el código: los que más pesan

### B1 — El decode del OST rompe el hilo en el primer click  (CRÍTICO)

`Synth.unlock()` se dispara con el primer `pointerdown`/`keydown` — o sea, **dentro del
gesto del usuario**. Y `prepare()` corre `dataUriToBytes(ostUrl)` **antes de su primer
`await`**: son ~28 MB de trabajo en el hilo principal (un slice de 8,76 M caracteres, el
`atob` de 6,57 M caracteres y un loop de 6,57 M iteraciones) **dentro del click** → un
tope visible justo en el frame en que el jugador hace clic.

**a) En `src/audio/TrackPlayer.ts`:** hacé la conversión **al cargar el módulo**, no
dentro del gesto. Agregá un módulo-scope:

```ts
/**
 * The Opus payload, decoded to bytes ONCE, at module load.
 *
 * Doing it here instead of inside the unlock gesture keeps ~28 MB of string
 * and array churn off the click that starts the game: atob plus a 6.5 M
 * iteration loop is tens of milliseconds of main thread, and the unlock
 * handler runs inside the user's click.
 */
const OST_BYTES = dataUriToBytes(ostUrl);
```

y en `prepare()`, reemplazá

```ts
        const bytes = dataUriToBytes(ostUrl);
        const full = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
```

por

```ts
        // `decodeAudioData` detaches the buffer it is given, and these bytes
        // are never decoded twice, so there is no reason to copy them first.
        const full = await ctx.decodeAudioData(OST_BYTES.buffer as ArrayBuffer);
```

> `dataUriToBytes` tiene que quedar **declarada antes** de `OST_BYTES` en el archivo.

### B2 — `new THREE.Euler()` por bala y por frame  (CRÍTICO)

`writeBullet()` hace `_q.setFromEuler(new THREE.Euler(0, 0, ...))` en cada bala y en
cada frame: con el pool de 700 balas son hasta **700 objetos por frame** (~84 000/s de
basura) y una conversión matriz→quaternion por bala. Todos los demás scratch del
archivo están a nivel de módulo (`_m`, `_q`, `_p`, `_s`, `_c`, `_box`).

**En `src/render/FieldRenderer.ts`:** agregá un scratch a nivel de módulo, junto a los
otros, y reutilizalo:

```ts
/** Scratch Euler for the bullet spin — reused, never allocated per bullet. */
const _e = new THREE.Euler();
```

y en `writeBullet()`:

```diff
-      _q.setFromEuler(new THREE.Euler(0, 0, spin));
+      _e.set(0, 0, spin);
+      _q.setFromEuler(_e);
```

### B3 — Los 148 MB de AudioBuffer quedan vivos después de `dispose()`

El `Synth.dispose()` sólo llama `track.stop()`: los dos buffers (139 MB del full + 9,2 MB
del loop) siguen residentes toda la sesión, y `TrackPlayer` no tiene forma de liberarlos.

**a) En `src/audio/TrackPlayer.ts`**, agregá:

```ts
  /** Drop the decoded buffers. They are ~148 MB of float32 samples. */
  release(): void {
    this.stopSource();
    this.buffer = null;
    this.loopBuffer = null;
  }
```

**b) En `src/audio/Synth.ts`,** en `dispose()`, después de `this.track.stop();`:

```diff
     this.track.stop();
+    this.track.release();
```

### B4 — El límite de inlineo es una política de 100 MB, no un presupuesto

`assetsInlineLimit: 100_000_000` inlina **cualquier** asset de menos de 100 MB. Hoy eso
es el Opus (8,76 MB de base64 = el 92% del HTML de 9,5 MB). Con el límite tan alto, un
asset futuro más grande inflaría el single-file en silencio.

**En `vite.config.ts`:** bajá el límite al presupuesto real (el Opus mide 8,76 MB
inlineado, así que 12 MB deja margen) y dejá el comentario al día:

```diff
-export const SINGLE_FILE = process.env.SINGLE_FILE === '1';
+export const SINGLE_FILE = process.env.SINGLE_FILE === '1';
```

```diff
-    assetsInlineLimit: 100_000_000,
+    // The OST inlines as a data URI: the Opus is 6.3 MB and base64 pushes it
+    // to 8.8 MB, so the budget has to cover that with room to spare. It is a
+    // budget, not a policy: a bigger asset stays an external file and
+    // `tools/single-file.mjs` fails loudly instead of silently growing the
+    // bundle.
+    assetsInlineLimit: 12_000_000,
```

> **NO bajes el límite a 0 para el build que no es single-file**: el `TrackPlayer`
> espera una data URI (`dataUriToBytes(ostUrl)`), y el preview que usan los harnesses
> sirve ese build. Ese límite tiene que seguir cubriendo el Opus en los dos builds.

### B5 — `setMeter` busca el nodo del DOM en cada frame

`meter.row.querySelector('i')` en cada escritura: el medidor de dash cambia en cada
frame mientras se dasea.

**En `src/ui/Hud.ts`:** resolvé el `<i>` una vez, cuando se crea el medidor, y guardalo
junto al resto de referencias del medidor (`MeterRefs`); `setMeter` pasa a escribir sólo
`fill.style.width`.

### B6 — Código muerto y duplicado  (limpieza)

**a) En `src/core/Game.ts`,** el probe `aim()` expone `slowmo` (un alias de
`slowmoFactor` que nadie lee) y el probe `audio()` expone `volume` (el mismo valor que
`masterVolume` dos líneas más abajo). Borrá los dos duplicados y sus comentarios.

**b) En `src/render/FieldRenderer.ts`:** `setLaserColor()` no tiene ningún llamador
— el color del laser sale del tema. Borrá el método.

**c) En `src/render/FieldRenderer.ts`,** `syncBoss()` calcula `const cfg = getTheme(this.theme)`
y lo tira con `void cfg;`. Borrá las dos líneas.

**d) En `src/ui/Hud.ts`:** el factory `createHud()` no tiene llamadores (`Game.ts`
construye `new Hud()` directo). Borrá el factory y su JSDoc.

**e) En `src/core/Input.ts`:** el re-export `export { PLAY_HALF_W, PLAY_HALF_H }` no lo
usa nadie (todos los consumidores los importan de `core/settings`). Borrá la línea del
re-export y los dos nombres del import de `settings`.

**f) En `src/sim/World.ts`:** `isPropulsing(hooks)` es un wrapper de una línea con un
único llamador. Inlinéalo.

> **NO borres** `bgmPlaying` ni los campos `ready`/`decoding`/`active` de `trackState`:
> son la superficie de diagnóstico del audio y el ledger los documenta. Se deja así a
> propósito.

## Grupo C — el exhaustivo de fases

`FLYING_PHASES` clasifica 6 de las 12 fases de `GamePhase`. Hoy está bien (las 12
quedan clasificadas), pero **agregar una fase nueva compila igual y deja el cursor
oculto mientras se juega** — un fallo silencioso.

**En `src/core/Game.ts`:** hacé la clasificación exhaustiva a nivel de tipos, para que
el compilador la exija:

```ts
/**
 * The phases where the pointer aims the ship. The OS cursor is hidden in them
 * and the spatial crosshair takes over; in every other phase (title, briefing,
 * pause, results) the OS cursor comes back, because those screens have things
 * to click.
 */
const FLYING_PHASES: ReadonlySet<GamePhase> = new Set<GamePhase>([
  'PLAYING',
  'BOSS_INTRO',
  'BOSS_FIGHT',
  'BOSS_DEATH',
  'LEVEL_CLEAR',
  'PLAYER_DEATH',
]);

/** The phases where the pointer is NOT aiming the ship. */
const MENU_PHASES: ReadonlySet<GamePhase> = new Set<GamePhase>([
  'BOOT',
  'TITLE',
  'BRIEFING',
  'PAUSED',
  'GAME_OVER',
  'VICTORY',
]);

/**
 * Fails to compile when a phase is added and not classified: a new phase would
 * otherwise silently inherit the cursor behaviour of the phase it was copied
 * from.
 */
type _EveryPhaseClassified = AssertNever<
  Exclude<GamePhase, 'PLAYING' | 'BOSS_INTRO' | 'BOSS_FIGHT' | 'BOSS_DEATH' | 'LEVEL_CLEAR' | 'PLAYER_DEATH' | 'BOOT' | 'TITLE' | 'BRIEFING' | 'PAUSED' | 'GAME_OVER' | 'VICTORY'>
>;

/** Compile-time helper: `T` must be `never` for the type to be valid. */
type AssertNever<T extends never> = T;
```

Y `syncCursorVisibility()` pasa a usar el segundo set:

```diff
-    const want = this.input.pointer.active && FLYING_PHASES.has(this.phase);
+    const want = this.input.pointer.active && !MENU_PHASES.has(this.phase);
```

> `FLYING_PHASES` queda declarado y usado por la aserción de tipos; agregá un
> `void FLYING_PHASES;` o usalo en un comentario de documentación para que el
> `noUnusedLocals` no se queje. Lo más simple: borrá `FLYING_PHASES` y dejá **sólo**
> `MENU_PHASES` (la aserción de tipos ya garantiza que las 12 fases estén clasificadas
> entre los dos, y con un solo set la clasificación es explícita).

> **Ojo: `MENU_PHASES` NO es lo mismo que `pointerOwned`** (`Game.ts:300`), y no hay que
> fusionarlos. `pointerOwned` responde "¿el mundo está vivo y el puntero es del
> jugador?" (incluye `BRIEFING`: la nave sigue apuntando al mouse durante el
> briefing). `MENU_PHASES` responde "¿el cursor del SO tiene que verse?" (las
> pantallas con botones: pausa, título, resultados). Se solapan en las fases de
> juego y difieren en `BRIEFING` a propósito. **Dejá la diferencia escrita en el
> comentario** de los dos, para que un cambio futuro no los desincronice en
> silencio.

---

# Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Con el preview arriba (4173 si está libre, si no 4174):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-gstack
```

**Criterio: 16/16** (los 15 anteriores + `no page errors after the reload`) y el detalle
de las filas de volúmenes mostrando los valores **no default** (música 95%, sfx 90%,
master 85%).

**Corré el aim-check TRES veces seguidas**: A4 tocó el timing del bloque de volúmenes y
no puede reintroducir el flake.

```powershell
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-gstack
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-gstack-single
```

**Criterio:** playtest **0 errores, 0 warnings** · `npm run verify` OK · aim-check
**16/16** contra `file://` · el tamaño del HTML en bytes.

Cerrá el servidor `vite preview` cuando termines.

---

# Reporte

Escribí el reporte en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\gstack-review-2026-10-26\fix-report.md`
con los 12 cambios (archivo:línea), la evidencia de la verificación (las tres corridas de
16/16, el playtest, el verify, el tamaño del HTML) y qué quedó SIN aplicar (la PARTE 2).

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
