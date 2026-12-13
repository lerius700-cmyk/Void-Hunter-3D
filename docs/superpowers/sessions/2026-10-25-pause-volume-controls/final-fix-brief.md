# Fix wave final — revisión de rama (volúmenes en la pausa)

Contexto común: `brief-00-common.md`. Ledger: `progress.md` (mismo directorio).
Spec: `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`.

La revisión final de rama verificó que **el producto cumple el contrato** (las tres filas,
los defaults = el mix actual bit-idéntico, y la persistencia). Lo que falta es que **la
rama cumpla su propio spec de verificación**. Esta wave cierra esos huecos.

Son 13 cambios. Aplicá **todos** y re-verificá.

**Archivos a tocar:** `tools/aim-check.mjs`, `src/core/Game.ts`, `src/audio/Synth.ts`,
`src/ui/Hud.ts`, `src/ui/hud.css`, `README.md`, el spec. Nada más.

**El orden importa:** primero el flake (FW4), después las aserciones nuevas (FW1-FW3),
porque un harness que flaquea 1 de 3 vuelve ambiguo cualquier FAIL nuevo.

---

# FW1 — El check tiene que cubrir los SEIS botones y las dos fases

**Archivo:** `tools/aim-check.mjs`.

Hoy el check `the pause screen has three volume controls` sólo clickea el **+** de MÚSICA.
El spec (§6.1, punto 6) pide también el **−**, y el contrato del usuario son **tres**
controles independientes. Con lo que hay, el harness queda verde si cinco de los seis
botones están rotos.

Reemplazá el bloque del check de volúmenes (el que empieza con
`// ---- The pause screen's volume controls.`) por este:

```js
  // ---- The pause screen's volume controls.
  //
  // All SIX buttons have to work: each one is clicked and the value is checked
  // in the three places it shows up (the DOM readout, the debug probe and the
  // persisted mix). A check that clicked one button would stay green with five
  // of them broken.
  await page.keyboard.press('p');
  await sleep(600);
  const readVol = () =>
    page.evaluate(() => {
      const one = (k) =>
        document.querySelector(`.vh-hud__vol[data-vol="${k}"] .vh-hud__vol-val`)?.textContent ?? null;
      return { music: one('music'), sfx: one('sfx'), master: one('master') };
    });
  const readMix = () => page.evaluate(() => window.voidHunter?.debug?.audio?.() ?? null);
  const readStored = () =>
    page.evaluate(() => {
      try {
        return JSON.parse(localStorage.getItem('vh3d.volumes') ?? 'null');
      } catch {
        return null;
      }
    });
  const clickVol = (key, dir) =>
    page.click(`.vh-hud__vol[data-vol="${key}"] .vh-hud__vol-btn[data-dir="${dir}"]`);

  // The pause has to be up before the rows mean anything: the readouts exist in
  // the DOM even while the screen is hidden.
  const phasePaused = await page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null);
  const vol0 = await readVol();
  const mix0 = await readMix();

  // Every row goes up one step and comes back down one step.
  for (const key of ['music', 'sfx', 'master']) {
    await clickVol(key, '1');
    await sleep(250);
    await clickVol(key, '-1');
    await sleep(250);
  }
  const vol1 = await readVol();
  const mix1 = await readMix();
  const stored1 = await readStored();

  // Leave the music one step up so the reload below proves the mix is persisted
  // and not just the default.
  await clickVol('music', '1');
  await sleep(250);
  const vol2 = await readVol();

  // Resume, and prove it: the game has to be running, not frozen under the
  // overlay (the playfield check reads canvas pixels, which the DOM overlay
  // does not cover, so a broken resume would stay green).
  await page.keyboard.press('p');
  await sleep(600);
  const phaseResumed = await page.evaluate(() => window.voidHunter?.debug?.aim?.()?.phase ?? null);
  const mix2 = await readMix();

  const near = (a, b) => Math.abs(a - b) < 1e-6;
  check(
    'the pause screen has three volume controls',
    phasePaused === 'PAUSED' &&
      phaseResumed === 'PLAYING' &&
      vol0.music === '90%' &&
      vol0.sfx === '85%' &&
      vol0.master === '80%' &&
      vol1.music === '90%' &&
      vol1.sfx === '85%' &&
      vol1.master === '80%' &&
      vol2.music === '95%' &&
      mix0 &&
      near(mix0.musicVolume, 0.9) &&
      near(mix0.sfxVolume, 0.85) &&
      near(mix0.masterVolume, 0.8) &&
      mix1 &&
      near(mix1.musicVolume, 0.9) &&
      near(mix1.sfxVolume, 0.85) &&
      near(mix1.masterVolume, 0.8) &&
      mix2 &&
      near(mix2.musicVolume, 0.95) &&
      mix2 &&
      near(mix2.sfxBusGain, 0.85) &&
      near(mix2.masterGain, 0.8) &&
      stored1 &&
      near(stored1.music, 0.9) &&
      near(stored1.sfx, 0.85) &&
      near(stored1.master, 0.8),
    `paused=${phasePaused} resumed=${phaseResumed}; ` +
      `before ${vol0.music}/${vol0.sfx}/${vol0.master} → after ${vol1.music}/${vol1.sfx}/${vol1.master}` +
      ` → ${vol2.music}; stored=${JSON.stringify(stored1)}`,
  );
```

> `mix2.bgmBusGain` **no** se asserta acá: con el juego reanudado la música vuelve a
> fadearse a 0.9, pero la comprobación de esa ganancia va en FW2, más abajo, cuando el
> juego está corriendo.

---

# FW2 — El probe tiene que exponer la ganancia APLICADA, no sólo el nivel

**Archivo:** `src/audio/Synth.ts` y `src/core/Game.ts`.

Hoy el probe expone los **niveles** (`musicVolume`, `sfxVolume`, `masterVolume`) y la
ganancia aplicada **sólo** del bus de efectos (`sfxBusGain`). El contrato "abrir el juego
no cambia nada" queda verificado a nivel de variable, no a nivel de lo que llega a los
altavoces.

**a) En `src/audio/Synth.ts`,** junto al getter `sfxBusGain`, agregá:

```ts
  /** The live music bus gain, for the capture harness. */
  get bgmBusGain(): number {
    return this.bgmBus?.gain.value ?? 0;
  }

  /** The live master gain, for the capture harness. */
  get masterGain(): number {
    return this.master?.gain.value ?? 0;
  }
```

**b) En `src/core/Game.ts`,** en el probe `audio:`, agregá dos campos:

```diff
         sfxBusGain: synth.sfxBusGain,
+        bgmBusGain: synth.bgmBusGain,
+        masterGain: synth.masterGain,
```

**c) En `tools/aim-check.mjs`,** agregá un check nuevo **después** del de los volúmenes:

```js
  // ---- The applied bus gains, with the game running.
  //
  // The levels are what the player set; the gains are what actually reaches
  // the speakers. With the game running the music bus fades back up to 0.9 and
  // the master sits at 0.8.
  const gainMix = await readMix();
  check(
    'the audio buses run at the levels the player set',
    !!gainMix &&
      Math.abs(gainMix.bgmBusGain - 0.9) < 0.01 &&
      Math.abs(gainMix.sfxBusGain - 0.85) < 0.01 &&
      Math.abs(gainMix.masterGain - 0.8) < 0.01,
    gainMix
      ? `bgm=${gainMix.bgmBusGain.toFixed(4)} sfx=${gainMix.sfxBusGain.toFixed(4)} master=${gainMix.masterGain.toFixed(4)}`
      : 'no audio probe',
  );
```

> El bus de música se reanima con un fade de 150 ms: el check corre después de los
> 600 ms del reanudar ✓.

---

# FW3 — El volumen tiene que sobrevivir a un reload, y el harness tiene que decirlo

**Archivo:** `tools/aim-check.mjs`.

El check nuevo deja la MÚSICA en 95% (un valor que **no** puede ser el default). Agregá
**al final del harness** (después del check de `no page errors`) un último check que
recargue la página y compruebe que el valor restaurado sigue ahí:

```js
  // ---- The mix survives a reload.
  //
  // The music volume was left at 95%, which is not the default: if it comes
  // back at 95% after a reload, it came from the persisted mix.
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await sleep(1200);
  const afterReload = await readMix();
  check(
    'the volume mix survives a reload',
    !!afterReload && Math.abs(afterReload.musicVolume - 0.95) < 1e-6,
    afterReload ? `musicVolume=${afterReload.musicVolume}` : 'no audio probe',
  );
```

> El probe `debug.audio()` existe apenas la página bootea (los valores se restauran en
> el constructor del `Game`, antes de que exista el `AudioContext`), así que **no hace
> falta desbloquear el audio** para este check ✓.

---

# FW4 — El flake del check de rumbo: la precondición física, no el ángulo  (IMPORTANTE)

**Archivo:** `tools/aim-check.mjs`, el bloque de los checks de rumbo (el bucle de settle
alrededor de la línea 332 y la comparación del `restErr`).

**El síntoma:** `shot heading matches aim at rest` falló 1 de 3 corridas con 3,926°
(tolerancia 1°) y pasó las otras con 0,000°.

**La causa real (no es el `sleep(150)`):** el ángulo "estable" que el bucle busca **no es
reposo**: es el aim **retenido por el deadzone** (`PLAYER_AIM_DEADZONE`, 0.875 u). Con el
cursor sobre la nave el aim se congela y el ángulo da 0,000° exacto — o sea, la mitad de
las corridas pasan trivialmente. Y cuando la nave *sale* del deadzone (la cámara se mueve
y el punto del cursor se desplaza), el aim salta de golpe: ese es el 3,926°.

Pedir más muestras estables sólo alarga la espera sobre ese proxy. **Lo que hay que
exigir es la precondición física**, y el probe ya la expone.

**a) Reemplazá el bucle de settle** (el que empieza con `let settled = false;`) por:

```js
  // Wait for the ship to be AT REST, not just for the angle to stop moving.
  //
  // The angle alone is a bad proxy: inside the aim deadzone the angle freezes
  // while the ship is still gliding, and the moment the ship leaves the
  // deadzone the aim jumps. So require the physical preconditions as well —
  // no hitstop, no slow-mo, the ship barely moving — and then two consecutive
  // samples with the same angle.
  let settled = false;
  let stable = 0;
  let prev = null;
  for (let i = 0; i < 80; i++) {
    const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
    await sleep(120);
    const quiet =
      !!a &&
      a.hitstop === 0 &&
      a.slowmoFactor === 1 &&
      Math.abs(a.speed ?? 0) < 0.35;
    if (quiet && prev && Math.abs(angDiff(a.aimDeg, prev.aimDeg)) < 0.05) {
      stable += 1;
      if (stable >= 2) {
        settled = true;
        break;
      }
    } else {
      stable = 0;
    }
    prev = a;
  }
```

> El probe `debug.aim()` tiene que exponer `hitstop`, `slowmoFactor` y la velocidad de
> la nave. Si le faltan, **agregalos** (son campos del `World`: `hitstop`,
> `slowmoFactor`, y la velocidad de la nave es `hypot(p.vx, p.vy)`). Anotá en el reporte
> qué agregaste.

**b) Compará el rumbo de la bala contra el aim muestreado JUSTO ANTES del disparo**, no
contra el probe de 117 ms después. El aim de referencia ya está en la variable `before`
(la lectura que hace el bloque antes de disparar). Reemplazá el cálculo de `restErr`:

```js
  const restErr =
    shotA && before && shotA.shotDeg !== null && before.shotDeg !== null
      ? Math.abs(angDiff(shotA.shotDeg, aimVecDeg(before)))
      : Infinity;
```

> `aimVecDeg` ya existe en el bloque. `before` es la lectura **previa** al disparo, así
> que su `aimY`/`aimX` son el aim con el que salió la bala ✓. Si `before` viniera sin
> `aimY`/`aimX`, leelos con una lectura nueva justo antes del `mouse.down()`.

**c) Dejá la deriva entre el disparo y el probe como DIAGNÓSTICO**, no como el número que
manda: agregalo al detalle del check (para que un salto futuro se reporte como "el aim
se movió entre el disparo y el probe" y no como un `3.926°` sin explicación).

**La tolerancia de 1° NO se toca.** Es correcta.

---

# FW5 — `setVolumes` tiene que clampear

**Archivo:** `src/ui/Hud.ts`, el método `setVolumes`.

Hoy: `el.textContent = `${Math.round(v[key] * 100)}%`;` — sin clampear. El archivo ya
tiene un helper `pct()` (línea ~101) que sí clampea: `pct(v)` devuelve
`` `${Math.round(clamp01(v) * 100)}%` ``.

Usalo:

```ts
      el.textContent = pct(v[key]);
```

---

# FW6 — Los defaults del HUD no están duplicados a mano, y `pct` no queda sombreado

**Archivo:** `src/ui/Hud.ts`, el método `mkVolumeRows`.

Hoy el método hardcodea `90 / 85 / 80` (la **tercera** copia de los defaults, después de
`Synth.ts:51-53`) y declara el loop como `for (const [key, label, pct] of rows)`, lo que
**sombrea el helper `pct()`** del módulo (justo el helper que FW5 usa).

**a) Renombrá la variable del loop** para que no sombree el helper:

```ts
    const rows: ReadonlyArray<readonly [VolumeKey, string, number]> = [
      ['music', 'MÚSICA', 90],
      ['sfx', 'EFECTOS', 85],
      ['master', 'MASTER', 80],
    ];
    for (const [key, label, initial] of rows) {
```

y usá `initial` donde iba `pct`:

```ts
      val.textContent = `${initial}%`;
```

**b) Que el `Game` pinte los valores reales apenas crea el HUD**, así la primera
pintura de la pausa nunca queda vieja si el jugador tenía otros niveles guardados.
Buscá dónde el `Game` crea el HUD (el `createHud(...)`) y **justo después** agregá:

```ts
    this.hud.setVolumes({
      music: synth.musicVolume,
      sfx: synth.sfxVolume,
      master: synth.masterVolume,
    });
```

---

# FW7 — El bloque de volúmenes tiene que entrar en el media query de ventana baja

**Archivo:** `src/ui/hud.css`.

El media query `@media (max-height: 420px)` oculta el lede y achica la leyenda, pero la
pantalla de pausa ganó **tres filas** de alto. Agregá **al media query existente** (no
crees uno nuevo):

```css
@media (max-height: 420px) {
  .vh-hud__legend { font-size: 1.7cqw; }
  .vh-hud__lede { display: none; }
  .vh-hud__vols { gap: 0.4cqw; width: 78%; }
  .vh-hud__vol { padding: 0.2cqw 1cqw; }
  .vh-hud__vol-label { font-size: 1.5cqw; }
  .vh-hud__vol-btn { width: 2.6cqw; height: 2.6cqw; font-size: 1.8cqw; }
  .vh-hud__vol-val { font-size: 1.8cqw; }
}
```

**Y verificá** que en una ventana baja la pausa entra entera: hacé un script chico con
`newPage({ viewport: { width: 1280, height: 400 } })`, pausá, sacá una captura y **mirá**
que las tres filas y los hints entran en el cuadro.

---

# FW8 — El claim de accesibilidad del spec es falso

**Archivo:** `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`.

El spec dice (§3.2): "Los botones son `<button>` nativos → con Tab y Enter/Space
funcionan sin código extra." Pero `src/core/Input.ts` hace `preventDefault()` de `' '` y
`'Tab'` en el `window`, así que **Tab no mueve el foco** y **Space no activa** el botón.
(Enter sí lo activa, pero en pausa Enter también reanuda la partida.)

**No cambies el comportamiento del input** (fuera de scope). Corregí el claim del spec:

```
- Los botones son `<button>` nativos → con Tab y Enter/Space funcionan sin código extra.
+ Los botones son `<button>` nativos, así que el foco y la activación por teclado
+ funcionan solos cuando se llega con el mouse. Ojo: el `Input` previene `' '` y `'Tab'`
+ en la ventana, así que el foco por teclado no llega a los botones, y Enter estando en
+ pausa además reanuda la partida.
```

---

# FW9 — El nombre del check en el spec

**Archivo:** el mismo spec, §6.1.

El spec llama al check `volume controls on the pause screen` y el harness lo llama
`the pause screen has three volume controls`. Dejalo **un solo nombre**: el del harness.

Además, el §6.1 ahora describe un check que **cubre más** que el original (los seis
botones, las dos fases, las ganancias aplicadas y el reload). Actualizá la lista de pasos
del §6.1 para que describa lo que el harness hace de verdad.

---

# FW10 — La tabla de checks del README

**Archivo:** `README.md`, la tabla de checks de la sección "Verificación" (~línea 210).

Agregá las filas nuevas, después de la del audio:

```
| `the pause screen has three volume controls` | los seis botones de la pausa mueven el valor en el DOM, en el probe y en el `localStorage`, y la partida vuelve a `PLAYING` |
| `the audio buses run at the levels the player set` | con el juego corriendo, el bus de música está en 0.9, el de efectos en 0.85 y el master en 0.8 |
| `the volume mix survives a reload` | el nivel guardado vuelve después de recargar la página |
```

---

# FW11 — Un `NaN` no puede silenciar el juego

**Archivo:** `src/audio/Synth.ts`, los setters `setMusicVolume` y `setSfxVolume`.

`clamp(NaN, 0, 1)` devuelve 0 → un valor no finito dejaría la música y los efectos en
silencio total. Hoy no hay ningún camino que lo produzca, pero el costo del guard es una
línea:

```ts
  setMusicVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this.musicLevel = clamp(v, 0, 1);
```

y lo mismo en `setSfxVolume`.

---

# Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Con el preview arriba (4173 si está libre, si no 4174):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-volumes-wave
```

**Criterio: 15/15** (13 del plan + los 2 checks nuevos: el de las ganancias aplicadas y el
del reload).

**Corré el aim-check TRES VECES seguidas.** El flake de FW4 existe justamente para que
una de las corridas lo delate: si alguna falla, **no** subas la tolerancia — ajustá la
precondición del settle (más muestras, o un umbral de velocidad más chico) y volvé a
correr. Para declarar el flake cerrado necesitás **3 corridas limpias seguidas**.

Después:

```powershell
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-volumes-wave
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-volumes-wave-single
```

**Criterio:** playtest **0 errores, 0 warnings** · `npm run verify` OK · aim-check
**15/15** contra `file://` · el tamaño del HTML en bytes.

Cerrá el servidor `vite preview` cuando termines.

---

# Reporte

Escribí el reporte en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-25-pause-volume-controls\final-fix-report.md`
con:
- los 11 cambios (archivo:línea),
- la salida de tsc/build,
- las 15 filas del aim-check de **cada una de las tres corridas** de `http://` y de la de
  `file://`,
- la salida del playtest,
- `npm run verify` y el tamaño en bytes del HTML,
- el resultado de la comprobación de la ventana baja (con la captura),
- qué campos del probe agregaste para FW4 (si agregaste alguno).

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
