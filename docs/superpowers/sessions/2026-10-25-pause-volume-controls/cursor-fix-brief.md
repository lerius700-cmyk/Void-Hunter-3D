# Fix — El cursor del SO tiene que volver en la pantalla de pausa

**Contexto compartido:** `brief-00-common.md` (leelo primero).
**Plan de origen:** `docs/superpowers/plans/2026-10-25-pause-volume-controls.md`
**Ledger:** `progress.md` (mismo directorio).

**El problema:** `syncCursorVisibility()` oculta el cursor del sistema siempre que el
puntero está sobre la página — **incluida la pantalla de pausa**. Pero la pausa es
precisamente donde están los botones `−` / `+` del volumen: sin cursor no se puede
apuntar a nada.

**La regla nueva:** el cursor del SO se oculta **sólo mientras se está volando** (las
fases donde el puntero apunta la nave). En la pausa y en los menús vuelve, porque ahí hay
cosas que hay que poder clickear.

**Archivos a tocar:** `src/core/Game.ts`, `tools/aim-check.mjs`, `README.md`. Nada más.

---

## FW1 — El cursor se oculta sólo mientras se vuela

**Archivo:** `src/core/Game.ts`.

**a) Agregá la constante** a nivel de módulo, cerca de las otras constantes del archivo
(por ejemplo junto a `VOLUME_STEP` / `VOLUME_KEY`, que están en la línea ~66):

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
```

> `GamePhase` ya está importado en `Game.ts` (`import { BOSS_CONFIGS, type GamePhase, ... }`).

**b) Cambiá `syncCursorVisibility()`** por esto:

```ts
  /**
   * Hide the OS cursor while the ship is being aimed, and show the spatial
   * crosshair instead. The class is only touched on change — writing
   * `style.cursor` every frame is a DOM mutation per frame for nothing.
   *
   * The pause screen has to bring the OS cursor back: the volume buttons are
   * right there, and a cursor you cannot see is a button you cannot hit.
   */
  private syncCursorVisibility(): void {
    const want = this.input.pointer.active && FLYING_PHASES.has(this.phase);
    if (want === this.cursorHidden) return;
    this.cursorHidden = want;
    document.body.classList.toggle('vh-cursor-hidden', want);
  }
```

**c) Actualizá el comentario del campo** `cursorHidden` (línea ~96), que dice
"True while the OS cursor is hidden and the spatial crosshair is shown":

```ts
  /** True while the OS cursor is hidden (the ship is being aimed). */
  private cursorHidden = false;
```

**No toques** el bloque del crosshair en `render()`: la mira 3D sigue visible en todas
las fases (en la pausa queda detrás del overlay, que es 92-96% opaco, así que no se ve
— y en las fases de vuelo es el único indicador ✓).

---

## FW2 — El harness tiene que verificarlo

**Archivo:** `tools/aim-check.mjs`, el check `the pause screen has three volume controls`.

Hoy el check pausa, clickea los seis botones y reanuda, pero **no mira el cursor**. Sin
esto, un `cursor: none` en la pausa pasaría el harness en verde.

**a) Leé la clase del `<body>` en los dos momentos.** En el bloque del check, después de
`const phasePaused = ...` agregá:

```js
  // The OS cursor has to be BACK in the pause screen: the volume buttons are
  // right there and an invisible cursor is an unhittable button.
  const cursorHiddenPaused = await page.evaluate(() =>
    document.body.classList.contains('vh-cursor-hidden'),
  );
```

Y después de `const phaseResumed = ...` agregá:

```js
  // ... and hidden again while flying, where the spatial crosshair takes over.
  const cursorHiddenPlaying = await page.evaluate(() =>
    document.body.classList.contains('vh-cursor-hidden'),
  );
```

**b) Sumá las dos condiciones** al cuerpo del `check(...)`:

```js
      !cursorHiddenPaused &&
      cursorHiddenPlaying &&
```

**c) Sumá el detalle**, para que se vea en la salida:

```js
    `paused=${phasePaused} resumed=${phaseResumed} cursor[paused]=${cursorHiddenPaused} cursor[play]=${cursorHiddenPlaying}; ` +
```

> El cursor oculto mientras se vuela depende de que el puntero esté sobre la página: el
> harness mueve el mouse sobre el canvas ✓, así que `cursorHiddenPlaying` tiene que dar
> `true`.

---

## FW3 — El README

**Archivo:** `README.md`.

**a)** La fila de la tabla de Controles (línea ~100):

```
| Mira | Automática — reticle rojo en el punto del puntero (el cursor del sistema se oculta) |
```

por

```
| Mira | Automática — reticle rojo en el punto del puntero (el cursor del sistema se oculta **mientras se vuela**) |
```

**b)** La nota de implementación de la mira (líneas ~318-320) dice:

```
check del harness la compara con 3 px de tolerancia y no 1. El cursor del sistema se
oculta mientras el puntero está sobre la página: la mira 3D es el indicador, y
`pointerleave` lo apaga cuando el puntero sale de la ventana.
```

Reemplazá las dos últimas líneas por:

```
check del harness la compara con 3 px de tolerancia y no 1. El cursor del sistema se
oculta **sólo mientras se vuela** —ahí la mira 3D es el indicador, y `pointerleave` lo
apaga cuando el puntero sale de la ventana—, pero **vuelve en la pausa y en los menús**:
allí hay botones que hay que poder apuntar.
```

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Con el preview arriba (4173 si está libre, si no 4174):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-cursor
```

**Criterio: 15/15**, y el detalle de la fila de los volúmenes tiene que mostrar
`cursor[paused]=false cursor[play]=true`.

**Comprobación visual (obligatoria):** con un script de Playwright, pausá la partida
(tecla `p`), esperá 500 ms y **sacá una captura**: tiene que verse la pantalla de pausa
**con el cursor del sistema visible** encima del botón. Ojo: la captura de Playwright
**no** dibuja el cursor del sistema (no es parte del DOM), así que para verificarlo
tenés que mirar el **estilo computado**:

```js
const cursor = await page.evaluate(() => {
  const btn = document.querySelector('.vh-hud__vol-btn');
  const body = document.body;
  return {
    bodyHidden: body.classList.contains('vh-cursor-hidden'),
    bodyCursor: getComputedStyle(body).cursor,
    btnCursor: btn ? getComputedStyle(btn).cursor : null,
    btnVisible: btn ? !!btn.offsetParent : false,
  };
});
```

Con la partida pausada tiene que dar `bodyHidden: false` y `btnCursor: "pointer"` ✓.
Y con la partida corriendo, `bodyHidden: true`.

Después:

```powershell
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-cursor
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-cursor-single
```

**Criterio:** playtest **0 errores, 0 warnings** · `npm run verify` OK · aim-check
**15/15** contra `file://` · el tamaño del HTML en bytes.

Cerrá el servidor `vite preview` cuando termines.

---

## Reporte

Escribí el reporte en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-25-pause-volume-controls\cursor-fix-report.md`
con los 3 cambios (archivo:línea) y la evidencia (tsc, build, las 15 filas del aim-check
con el detalle del cursor, el playtest, `npm run verify`, el tamaño del HTML y el
`getComputedStyle` de la comprobación visual).

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
