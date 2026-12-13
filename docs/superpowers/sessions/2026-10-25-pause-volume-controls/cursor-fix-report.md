# Fix — El cursor del SO tiene que volver en la pantalla de pausa

**Status:** DONE

Plan de origen: `docs/superpowers/plans/2026-10-25-pause-volume-controls.md`
Brief: `.superpowers/sdd/2026-10-25-pause-volume-controls/cursor-fix-brief.md`

## Changes made

### `src/core/Game.ts`

- `src/core/Game.ts:71-84` — nueva constante de módulo `FLYING_PHASES: ReadonlySet<GamePhase>` con
  las fases donde el puntero apunta la nave (`PLAYING`, `BOSS_INTRO`, `BOSS_FIGHT`,
  `BOSS_DEATH`, `LEVEL_CLEAR`, `PLAYER_DEATH`). El `GamePhase` ya estaba importado
  (`import { BOSS_CONFIGS, type GamePhase, type PowerupKind } from '../sim/types'`), así que no
  hizo falta tocar los imports. Todas las fases listadas son miembros válidos de `GamePhase`
  (verificado en `src/sim/types.ts:404-416`).
- `src/core/Game.ts:111` — comentario del campo `cursorHidden` actualizado de
  *"True while the OS cursor is hidden and the spatial crosshair is shown"* a
  *"True while the OS cursor is hidden (the ship is being aimed)."*
- `src/core/Game.ts:435-448` — `syncCursorVisibility()` ahora calcula
  `const want = this.input.pointer.active && FLYING_PHASES.has(this.phase);` (antes sólo
  `this.input.pointer.active`), y el docblock explica por qué: la pantalla de pausa tiene los
  botones de volumen y un cursor invisible es un botón imposible de clickear.
- **No se tocó** el bloque del crosshair en `render()` (`src/core/Game.ts:399-406`): la mira 3D
  sigue visible en todas las fases.

### `tools/aim-check.mjs`

- `tools/aim-check.mjs:523-527` — nueva lectura `cursorHiddenPaused` (después de
  `const phasePaused = ...`): `document.body.classList.contains('vh-cursor-hidden')` mientras
  la partida está pausada.
- `tools/aim-check.mjs:558-561` — nueva lectura `cursorHiddenPlaying` (después de
  `const phaseResumed = ...`): la misma clase del `<body>` mientras se está volando.
- `tools/aim-check.mjs:569-570` — el cuerpo del check `the pause screen has three volume controls`
  suma `!cursorHiddenPaused && cursorHiddenPlaying &&`.
- `tools/aim-check.mjs:598` — el detalle de esa fila ahora muestra
  `cursor[paused]=${cursorHiddenPaused} cursor[play]=${cursorHiddenPlaying}`.

### `README.md`

- `README.md:100` — fila de la tabla de Controles: el cursor del sistema se oculta
  **mientras se vuela**.
- `README.md:318-321` — la nota de implementación de la mira reemplaza *"se oculta mientras el
  puntero está sobre la página"* por **"sólo mientras se vuela"**, aclarando que **vuelve en la
  pausa y en los menús** porque ahí hay botones que hay que poder apuntar.

## Validation run and observed results

### TypeScript y build

- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0, `✓ 48 modules transformed.`, `✓ built in 1.99s`.

### Aim-check sobre `http://` (preview en 4173)

`node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-cursor` → **15/15 checks passed**,
`"errors": []`. Las 15 filas:

```
PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
PASS  nose tracks the pointer — worst error 2.8° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
PASS  ship settles on the cursor — ship=(2.1, 4.4) cursor=(3.7, 6.0) gap=2.24u after 0.6s in 2 polls (dead=false hp=28) — was ~400u before the aliasing fix
PASS  laser beam is drawn along the aim — beam=-43.9° aim=-43.9° (Δ0.00°) active=true
PASS  shot heading never changes — drift 0.000° while the aim moved 147.8° (shot 147.0° → 147.0°, settled=true, fresh=true)
PASS  shot heading matches aim at rest — error 0.000° with a still cursor (fresh=true, age=0.067s, aim drift between the shot and the probe 0.000°)
PASS  crosshair tracks the mouse — play: 1.01 px, visible=true; title: 0.62 px, visible=true
PASS  audio mix and the OST track — sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
PASS  the pause screen has three volume controls — paused=PAUSED resumed=PLAYING cursor[paused]=false cursor[play]=true; up 95%/90%/85% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
PASS  the audio buses run at the levels the player set — bgm=0.9500 (level 0.9500000000000001) sfx=0.8500 master=0.8000
PASS  playfield is not black — {"litRatio":0.193,"info":"30 fps · frame 542 · post off"}
PASS  no page errors — (vacío)
PASS  the volume mix survives a reload — musicVolume=0.9500000000000001 reloaded=true
```

El detalle exigido aparece literal en la fila de los volúmenes:
**`cursor[paused]=false cursor[play]=true`**.

### Aim-check sobre `file://` (HTML single-file)

`node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-cursor-single`
→ **15/15 checks passed**, `"errors": []`. Mismas 15 filas en verde; la fila de los volúmenes:

```
PASS  the pause screen has three volume controls — paused=PAUSED resumed=PLAYING cursor[paused]=false cursor[play]=true; up 95%/90%/85% → after 90%/85%/80% → 95%; stored={"music":0.9,"sfx":0.85,"master":0.8}
```

### Comprobación del estilo computado (pausa vs juego)

La captura de Playwright no dibuja el cursor del sistema (no es parte del DOM), así que la
comprobación se hizo sobre el **estilo computado** con un script temporal
(`tools/tmp-cursor-style.mjs`, movido después a `.superpowers/trash/_trash_tmp-cursor-style.mjs`):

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

Salida literal:

```
PLAYING: {"phase":"PLAYING","bodyHidden":true,"bodyCursor":"none","btnCursor":"pointer","btnVisible":false}
PAUSED : {"phase":"PAUSED","bodyHidden":false,"bodyCursor":"auto","btnCursor":"pointer","btnVisible":true}
ERRORS : []
CURSOR STYLE OK
```

Es decir: **en pausa `bodyHidden: false`** (el `<body>` ya no lleva `vh-cursor-hidden`, el cursor
del SO es `auto` y el botón de volumen es `pointer` y visible), y **en juego `bodyHidden: true`**
(el cursor del SO es `none` y la mira 3D toma el relevo).

### Playtest

`node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-cursor` → **0 errores, 0 warnings**
(`"errors": []`, `"warnings": []` en `playtest-cursor/report.json`).

Diagnóstico final del playtest:
`{"info":"37 fps · frame 639 · post on","litPixelRatio":0.999,"meanLuma":34.9,"hudNodes":204}`.

### Single-file

- `npm run single` → exit 0.
  `single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html` · `9293 KB · 0 external references`.
- `npm run verify` → exit 0:
  ```
  archivo      9293 KB
  <script>     1
  <style>      2
  <link>       1 (inline)
  externos     0

  OK — autocontenido
  ```
- **Tamaño exacto en bytes del HTML: `9,516,443` bytes** (`Get-Item .\void-hunter-3d.html`).

### Fin de línea

Verificado byte a byte después de las ediciones: `src/core/Game.ts` LF=1294/CRLF=0,
`tools/aim-check.mjs` LF=680/CRLF=0, `README.md` LF=391/CRLF=0. Los tres archivos conservan
LF, como estaban.

### Progreso

`docs/superpowers/progress.log` → línea agregada:

```
final fix wave (cursor visibility: OS cursor only while flying) complete, 2026-10-26T00:27:22
```

### Servidor

El preview `npx vite preview --port 4173` (puerto 4173 libre) se cerró al terminar.

## Assumptions

- `BRIEFING` y `LEVEL_CLEAR` no están en `FLYING_PHASES`, aunque `BRIEFING` sí está en
  `pointerOwned`: la lista de fases llegó textual en el brief y es la fuente de verdad, así que
  no se reinterpretó. `BRIEFING` es una fase no interactiva con texto de misión (no hay
  botones que apuntar) y `LEVEL_CLEAR` es la pantalla de victoria.
- `FLYING_PHASES` incluye `PLAYER_DEATH`: la nave sigue bajo control del puntero mientras
  muere, así que el cursor del SO tiene que seguir oculto.
- El script de comprobación del estilo computado (`tools/tmp-cursor-style.mjs`) se creó sólo
  para esta verificación y se movió a `.superpowers/trash/` al terminar (el borrado está
  bloqueado en este proyecto). No quedó ningún archivo nuevo en el repo.

## Blockers / remaining risks

- Ninguno.
- Nota sobre el harness, no un defecto: `Input.pointer.active` sólo pasa a `true` con un
  `pointermove` real sobre el canvas. Un script que no mueva el mouse ve
  `bodyHidden: false` incluso en pleno vuelo (se verificó en la primera corrida del probe, antes de
  añadir el `page.mouse.move`). El `aim-check.mjs` sí mueve el mouse sobre el canvas, por eso
  `cursor[play]=true` es estable.
