# Fix wave final — revisión de rama (FW1..FW12)

**Status:** DONE

Plan: `docs/superpowers/plans/2026-10-24-ost-loop-volumes-crosshair.md`
Brief: `final-fix-brief.md` · Contexto: `brief-00-common.md` · Ledger: `progress.md`

Los 12 hallazgos de la revisión final de rama quedaron aplicados y re-verificados.
Verificación completa en `http://localhost:4173/?capture=1` y sobre el HTML
autocontenido en `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html`.

---

## Changes made

### FW1 — El `GainNode` huérfano en el `catch` de `startIfReady()` (IMPORTANTE)

- `src/audio/TrackPlayer.ts:265-313` — `startIfReady()` reescrito: el `GainNode` se
  crea como variable local `gain` **antes** de cualquier llamada que pueda lanzar,
  se publica en `this.gain` sólo al final, y el `catch` desconecta el nodo real
  (`gain.disconnect()`) en vez de leer un `this.gain` que seguía en `null`.
  El camino feliz ahora dispara el callback nuevo `onStart()` (ver FW2) y el
  `catch` sigue disparando `onFailure()`.

### FW2 — El synth tapa a la pista mientras decodifica (IMPORTANTE)

- `src/audio/TrackPlayer.ts:44` — nueva constante `TRACK_FADE_IN_S = 0.25`
  (fade de entrada de la pista), junto a `SOURCE_FADE_S`.
- `src/audio/TrackPlayer.ts:99-108` — el constructor de `TrackPlayer` recibe un
  segundo callback `onStart: () => void`, que se dispara cuando el source arranca
  de verdad.
- `src/audio/TrackPlayer.ts:276-282` — la pista entra con fade: `gain` arranca en 0
  y sube a `TRACK_GAIN` en `TRACK_FADE_IN_S`, en vez de arrancar a valor plano.
- `src/audio/TrackPlayer.ts:295` — `this.onStart()` al final del camino feliz.
- `src/audio/Synth.ts:314-317` — `new TrackPlayer(onFailure, onStart)`.
- `src/audio/Synth.ts:876-883` — método nuevo `onTrackStarted()`: corta el
  scheduler del synth cuando la pista arranca.
- `src/audio/Synth.ts:886-899` — método nuevo `startSynthUnderlay()`: levanta el
  patrón sintetizado como underlay mientras la pista decodifica.
- `src/audio/Synth.ts:834-844` — `switchBgmSource(true)`: ya no apaga el synth
  antes de que la pista exista. Si la pista todavía no está sonando, arranca el
  underlay; `onTrackStarted` hace el relevo.
- `src/audio/Synth.ts:753-756` — `startBgm()`: tras `track.play(...)`, si la
  pista todavía no está sonando, arranca el underlay del synth.

### FW3 — El título arranca la música pase lo que pase (IMPORTANTE)

- `src/core/Game.ts:849-857` — el `unlock` ya no mira la fase: llama a
  `synth.startBgm()` siempre. Con Enter, el handler de teclas arrancaba la
  partida antes de que el unlock resolviera, así que el título quedaba mudo.

### FW4 — La pausa nunca pausa (IMPORTANTE)

- `src/core/Game.ts:777-801` — `togglePause()` reemplazado por `pause()` y
  `resume()` (idempotentes, setters) más el `togglePause()` privado que las
  envuelve.
- `src/core/Game.ts:220-244` — acciones del HUD, ahora idempotentes:
  `start` sólo arranca desde `TITLE`, `restart` no arranca un segundo run si ya
  hay uno en `BRIEFING`, `pause`/`resume` delegan en los setters.
- `src/core/Game.ts:810-837` — el handler de teclas de `Game` consume las teclas
  que el HUD también maneja: `e.stopImmediatePropagation()` en la rama de
  `Ctrl+M` y en la de `f`.

### FW5 — El NDC se sale de [-1, 1] con el mouse en el letterbox (IMPORTANTE)

- `src/core/Input.ts:101-106` — `updatePointer` clampea `ndcX`/`ndcY` a [-1, 1].
  El listener vive en `window`, así que el letterbox empujaba el NDC a ±2,5 y la
  mira desaparecía y la nariz apuntaba fuera del campo.

### FW6 — El −35% del laser era −32% (IMPORTANTE)

- `src/audio/Synth.ts:54-60` — `LASER_GAIN_SCALE = 0.65 / SFX_BUS_GAIN`
  (= 0.7647058823529411). El total `0.85 × 0.7647` queda en 0.65, un 35% exacto
  más bajo que antes. El resto de los usos de la constante no cambian.

### FW7 — `hideAll()` no oculta el crosshair

- `src/render/FieldRenderer.ts:623-632` — `hideAll()` ahora también hace
  `this.crosshair.setVisible(false)`.

### FW8 — El comentario de `Bullet.style` no dice de quién es el misil

- `src/sim/World.ts:130-135` — el docblock de `style` aclara que el estilo 4 es
  el misil del JUGADOR (tecla `M`), el único que se re-aima a propósito.

### FW9 — `dispose()` deja el flag `cursorHidden` en `true`

- `src/core/Game.ts:978-982` — `dispose()` vuelve a poner `this.cursorHidden = false`
  junto con el `classList.remove('vh-cursor-hidden')`.

### FW10 — El harness no verificaba el OST (IMPORTANTE)

- `tools/aim-check.mjs:119-128` — en el bloque del título: clic para desbloquear
  el audio y poll (40 × 250 ms) esperando que la pista grabada empiece a sonar.
  Se guarda el probe en `titleAudio`.
- `tools/aim-check.mjs:420-442` — el check `audio mix gains` fue reemplazado por
  `audio mix and the OST track`: verifica el mix (bus 0.85, total efectivo 0.65),
  que la pista del título sea `loop` y esté sonando, y que la pista de juego sea
  `full` y esté sonando.
- `tools/aim-check.mjs:14-16` — docstring de la cabecera actualizado (el check #6
  ahora cubre el mix **y** la OST).
- `src/core/Game.ts:1063` — el probe `debug.audio()` expone `bgmPlaying`.

### FW11 — README: el nombre de la fila y el −35%

- `README.md:211` — la fila del check de cámara ahora dice
  `camera at CAMERA_DISTANCE = 60`.
- `README.md:217` — la fila del check de audio ahora dice
  `audio mix and the OST track` con la descripción del bus 0.85, el total 0.65
  (−35%) y la pista sonando (loop de 24 s en el título, pista completa en juego).
- `README.md:303-308` — la nota del laser dice la escala real:
  `LASER_GAIN_SCALE` = 23,5% sólo sobre su voz, total `0.85 × 0.7647 = 0.65`.
- `README.md:374-379` — nota nueva al final de "Notas de implementación": por qué
  el synth sigue sonando un instante después de pedir la pista (decode de 300 ms
  a 1,5 s, underlay + fade de 250 ms, `onTrackStarted` corta el scheduler).

### FW12 — Limpieza: seis scripts de scratch en `tools/`

- `tools/tmp-audio-check.mjs`, `tools/tmp-bigger-laser.mjs`, `tools/tmp-bottom.mjs`,
  `tools/tmp-final.mjs`, `tools/tmp-homing.mjs`, `tools/tmp-hull.mjs` →
  movidos a `.superpowers/trash/_trash_<nombre>` (el borrado está bloqueado).
  `tools/browser.mjs`, `aim-check.mjs`, `playtest.mjs`, `single-file.mjs`,
  `verify-single.mjs` y `encode-ost.mjs` quedaron intactos.
- `.gitignore:25-26` — se agregó `tools/tmp-*.mjs` con su comentario.

**Archivos NO tocados (fuera de scope, según el brief):** `src/core/settings.ts`,
`src/render/Crosshair.ts`, `src/ui/hud.css`, `src/render/geometry/`, `src/fx/`,
`OST/`, `package.json`. Sin dependencias nuevas.

**Fin de línea:** preservado en LF en los 9 archivos modificados (0 CRLF medidos).

---

## Validation run and observed results

### Typecheck

```
PS> npx tsc --noEmit
EXIT=0
```

Sin output, 0 errores.

### Build

```
PS> npx vite build
vite v5.4.21 building for production...
transforming...
✓ 48 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   2.08 kB │ gzip:     1.09 kB
dist/assets/style-DzhldWQY.css   15.28 kB │ gzip:     3.60 kB
dist/assets/three-CuZ-T0YO.js   497.92 kB │ gzip:   127.70 kB
dist/assets/index-CrIRi08y.js  8,997.65 kB │ gzip: 6,657.65 kB
✓ built in 1.96s
EXIT=0
```

### Servidor de preview

Puerto 4173 verificado libre antes de arrancar (`4173 free`), levantado en
background con `npx vite preview --port 4173 --strictPort`, y **cerrado al
terminar** (verificado: `4173 closed`).

### aim-check sobre `http://localhost:4173/?capture=1`

```
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-final-wave
```

```
PASS  camera at CAMERA_DISTANCE = 60 -- camZ=60.00 fov=42
PASS  whole 30-unit playfield is inside the frame -- visible height=46.1 units (was ~26 at the old dolly)
PASS  enemies face DOWN the screen -- 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
PASS  nose tracks the pointer -- worst error 4.9° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
PASS  ship settles on the cursor -- ship=(1.3, 4.3) cursor=(3.4, 5.9) gap=2.62u after 0.6s in 2 polls (dead=false hp=28) — was ~400u before the aliasing fix
PASS  laser beam is drawn along the aim -- beam=-46.2° aim=-46.2° (Δ0.00°) active=true
PASS  shot heading never changes -- drift 0.000° while the aim moved 159.6° (shot 160.9° → 160.9°, settled=true, fresh=true)
PASS  shot heading matches aim at rest -- error 0.000° with a still cursor (fresh=true, age=0.067s)
PASS  crosshair tracks the mouse -- play: 0.99 px, visible=true; title: 0.62 px, visible=true
PASS  audio mix and the OST track -- sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
PASS  playfield is not black -- {"litRatio":0.999,"info":"30 fps · frame 465 · post on"}
PASS  no page errors --

=== SUMMARY ===
12/12 checks passed
```

La fila del OST dice exactamente lo que pedía el brief:
`title: loop playing=true` · `play: full playing=true` · `effective=0.6500`.

### aim-check sobre `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html`

```
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-final-wave-single
```

```
PASS  camera at CAMERA_DISTANCE = 60 -- camZ=60.00 fov=42
PASS  whole 30-unit playfield is inside the frame -- visible height=46.1 units (was ~26 at the old dolly)
PASS  enemies face DOWN the screen -- 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
PASS  nose tracks the pointer -- worst error 2.7° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
PASS  ship settles on the cursor -- ship=(0.6, 4.1) cursor=(3.1, 6.0) gap=3.08u after 0.6s in 2 polls (dead=false hp=26) — was ~400u before the aliasing fix
PASS  laser beam is drawn along the aim -- beam=-45.9° aim=-45.9° (Δ0.00°) active=true
PASS  shot heading never changes -- drift 0.000° while the aim moved 158.0° (shot 160.1° → 160.1°, settled=true, fresh=true)
PASS  shot heading matches aim at rest -- error 0.000° with a still cursor (fresh=true, age=0.067s)
PASS  crosshair tracks the mouse -- play: 1.00 px, visible=true; title: 0.62 px, visible=true
PASS  audio mix and the OST track -- sfx=0.8500000238418579 laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full playing=true
PASS  playfield is not black -- {"litRatio":0.999,"info":"30 fps · frame 453 · post on"}
PASS  no page errors --

=== SUMMARY ===
12/12 checks passed
```

### playtest

```
node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-final-wave
```

```
"errors": [],
"warnings": [],
```

**0 errores, 0 warnings.** Boot OK (`WebGL 2.0 (OpenGL ES 3.0 Chromium)`,
`hasGame: true`, `fatal: false`), 36 fps, `litPixelRatio` 0.999, `hudNodes` 188,
36 muestras de combate (23 frames alineados, `minApproach=1.44`), pausa,
rotación de tema, cambio de nave, y los 4 bosses forzados con sus capturas.

### Single-file + verify

```
PS> npm run single
vite v5.4.21 building for production...
✓ 48 modules transformed.
dist/index.html  1.97 kB │ gzip:     1.04 kB
dist/app.css    15.28 kB │ gzip:     3.60 kB
dist/app.js  9,495.37 kB │ gzip: 6,785.57 kB
✓ built in 2.28s

single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html
  9290 KB · 0 external references
EXIT=0

PS> npm run verify
archivo      9290 KB
<script>     1
<style>      2
<link>       1 (inline)
externos     0

OK — autocontenido
EXIT=0
```

**Tamaño exacto del HTML nuevo: `9,512,590 bytes`** (antes: `9,511,840` bytes;
`+750` bytes por el fix del gain huérfano, el underlay del synth y el fade de
entrada).

### Cierre del servidor

```
PID 28484: npx-cli.js vite preview --port 4173 --strictPort   -> stopped
PID 17588: vite.js preview --port 4173 --strictPort            -> stopped
4173 closed
```

---

## Assumptions

- **FW2 — orden de los listeners en `window`.** El listener de `unlock`
  (`{ once: true }`) está registrado en `bindUi()`, o sea **después** del handler
  de teclas de `Game`; el del HUD se registra recién en `start()`, o sea después
  de ambos. Por eso `stopImmediatePropagation()` en `Game` corta al HUD (que es
  justo lo que FW4c quiere) pero **no** al `Input` (que ya corrió y no usa `f`
  ni `m`). Es el comportamiento que el propio brief anticipa en su nota.
- **`stopImmediatePropagation` y el listener `once` de `unlock`.** Según el DOM
  Standard, la remisión del listener `once` ocurre dentro de *inner invoke*, o
  sea sólo si el listener llega a invocarse: al cortar la propagación el
  listener **no** se consume, así que un clic o la siguiente tecla lo disparan
  igual. No se tocó este wiring (queda fuera del alcance del brief).
- **FW10 — el clic del título.** El clic de desbloqueo cae en el 55 % del ancho /
  40 % del alto del canvas, por encima del bloque de toggles del HUD (que está
  más abajo en la columna centrada del título) y en una zona con
  `pointer-events: none`, así que llega al canvas y no a un botón.
- **`titleAudio` se captura en el primer poll con `track.playing === true`.** En
  ese instante `sourceKind` ya vale `'loop'` (se asigna antes de `onStart()`), así
  que el assert `titleTrack.source === 'loop'` es determinístico.
- **`npm run single` re-ejecuta el build de Vite**, por eso el `dist/` se
  regeneró dos veces (una por `vite build`, otra por `single`); el HTML final es
  el de `single`.

## Blockers / remaining risks

- **Ninguno bloqueante.** Todo lo pedido está aplicado y en verde.
- **Riesgo residual 1 — primer gesto = `f` o `Ctrl+M`.** `Game` consume el
  evento antes de que llegue al listener `unlock` de `{ once: true }`. Como el
  listener no llega a invocarse, no se consume: el audio se desbloquea con el
  siguiente clic o la siguiente tecla. Pero si el *primer* gesto de la sesión es
  `f` o `Ctrl+M`, ese gesto no desbloquea el audio (se desbloquea en el
  siguiente). No hay check del harness que lo cubra y el brief pedía exactamente
  este wiring, así que no se cambió.
- **Riesgo residual 2 — la pausa sólo cubre `PLAYING` y `BOSS_FIGHT`.**
  `pause()` (idempotente, por diseño) no pausa desde `BRIEFING`, `BOSS_INTRO` ni
  `BOSS_DEATH`, mientras que el HUD llama a `a.pause()` desde `BOSS_INTRO`. Es
  el comportamiento que fija el brief y no se tocó.
- **Riesgo residual 3 — `TRACK_FADE_IN_S` y el fade de salida.** La pista ahora
  entra con un ramp de 250 ms desde 0. `stopSource(fade)` sigue ramping a 0 en
  `SOURCE_FADE_S` (30 ms) usando `gain.gain.value` como punto de partida, así que
  un swap de fuente puede cortar el ramp de entrada a mitad de camino. El
  `check` del harness no mide la forma del fade, sólo que la pista suena.
- **Riesgo residual 4 — el poll del decode.** El presupuesto del poll es
  40 × 250 ms = 10 s para el decode de los 6:02 de Opus. En las dos corridas
  (http y file://) el decode entró de sobra; no hizo falta subirlo.
- **Riesgo residual 5 — `LASER_GAIN_SCALE` es una división en tiempo de módulo.**
  `0.65 / 0.85` no es un literal exacto en IEEE-754, así que el total es
  `0.6499999999999999`. La tolerancia del check (`1e-6`) lo absorbe y el detalle
  impreso redondea a `effective=0.6500`. El valor audible es indistinguible del
  0.65 exacto.
- **Riesgo residual 6 — `synth.bgmPlaying` no está cubierto por un check.** Se
  agregó al probe por FW10d, pero el check de FW10b no lo usa (usa
  `track.playing` / `track.source`). Queda disponible para asserts futuros.
- **Nota de limpieza — `aimcheck-*`, `playtest-*` y `*-out/` seguían sin
  borrar.** El brief pedía mover **sólo** los seis `tools/tmp-*.mjs`; los
  directorios de capturas quedan como evidencia de esta corrida.

---

## Fix wave round 2

**Status: DONE_WITH_CONCERNS** — el cambio está aplicado y verificado; la única
desviación es el valor esperado de `muted` en la comprobación del unlock
(medido y explicado abajo).

Brief: `final-fix-round2.md`.

### El cambio

**Archivo:** `src/core/Game.ts`, el handler `onKey`.

- `src/core/Game.ts:810-825` — **borrado** el bloque del mute
  (`if (k === 'm' && (e.ctrlKey || e.metaKey)) { synth.toggleMute(); … }`) y el
  del post-FX (`if (k === 'f') { this.postFxEnabled = … ; … }`), con sus dos
  `e.stopImmediatePropagation()`. El handler queda con `p`/`Escape` →
  `togglePause()`, `Enter` → `startRun()`/`togglePause()`, `c` → `rotateTheme()`,
  `1`-`5` → cambiar de nave. **`c` no se tocó** (el `Game` rota el tema y el HUD
  togglea la línea de escaneo: son acciones distintas).
- `src/core/Game.ts:235-243` — las acciones del HUD `toggleMute:` y
  `togglePostFx:` quedan **como estaban** (verificadas con grep). Ahora el HUD
  es el único dueño de `f` y de `Ctrl+M`, y además refresca el cartel.

**Grep de verificación** (pedido por el brief):

```
PS> Select-String -Path src\core\Game.ts -Pattern 'stopImmediatePropagation|stopPropagation'
No matches found
```

Cero `stopImmediatePropagation` / `stopPropagation` en `Game.ts`.

**Orden de los listeners en `window`** (por qué esto arregla el unlock): el
listener de `unlock { once: true }` está registrado en `bindUi()`, o sea **después**
del handler de teclas de `Game`; el del HUD se registra recién en `start()`, o sea
después de ambos. Al borrar el `stopImmediatePropagation()` de `Game`, el gesto
`f` / `Ctrl+M` vuelve a llegar a `unlock`, y el HUD (registrado último) aplica el
toggle y refresca el cartel.

### Verification run and observed results

#### Typecheck

```
PS> npx tsc --noEmit
tsc EXIT=0
```

Sin output, 0 errores.

#### Build

```
PS> npx vite build
vite v5.4.21 building for production...
✓ 48 modules transformed.
dist/index.html                   2.08 kB │ gzip:     1.09 kB
dist/assets/style-DzhldWQY.css   15.28 kB │ gzip:     3.60 kB
dist/assets/three-CuZ-T0YO.js   497.92 kB │ gzip:   127.70 kB
dist/assets/index-e8H4W12T.js  8,997.44 kB │ gzip: 6,657.60 kB
✓ built in 2.06s
build EXIT=0
```

#### aim-check sobre `http://localhost:4173/?capture=1`

```
node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-wave2
```

```
PASS  camera at CAMERA_DISTANCE = 60
PASS  whole 30-unit playfield is inside the frame
PASS  enemies face DOWN the screen
PASS  nose tracks the pointer
PASS  ship settles on the cursor
PASS  laser beam is drawn along the aim
PASS  shot heading never changes
PASS  shot heading matches aim at rest
PASS  crosshair tracks the mouse
PASS  audio mix and the OST track
PASS  playfield is not black
PASS  no page errors
```

**12/12.** El detalle de la fila OST: `sfx=0.8500000238418579
laser=0.7647058823529412 effective=0.6500; title: loop playing=true; play: full
playing=true`.

#### playtest

```
node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-wave2
```

```
errors: 0
warnings: 0
boot: {hasCanvas:true, w:506, h:900, hasGL:true, renderer:"WebGL 2.0 (OpenGL ES 3.0 Chromium)", hasGame:true, fatal:false}
diag: {"info":"38 fps · frame 644 · post on", litPixelRatio:1, meanLuma:38.2, hudNodes:187}
```

**0 errores, 0 warnings.**

#### Extra — HTML autocontenido regenerado + aim-check sobre `file://`

El HTML que se shippea también tenía el bug, así que se regeneró (aunque el
brief del round 2 no lo pedía explícitamente):

```
PS> npm run single
single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html
  9289 KB · 0 external references
EXIT=0

PS> npm run verify
archivo      9289 KB
<script>     1
<style>      2
<link>       1 (inline)
externos     0

OK — autocontenido
VERIFY EXIT=0

SIZE: 9512388
```

```
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-wave2-single
```

**12/12** (mismas 12 filas que sobre `http://`, `errors: []`).

#### Comprobación específica del unlock

Script Playwright corto (`tools/tmp-unlock-check.mjs`, movido después a
`.superpowers/trash/_trash_tmp-unlock-check.mjs`): carga la página, hace **un
solo gesto** y lee `window.voidHunter.debug.audio()`. Además registra cada
`keydown` que llega a `window` y el estado del cartel del HUD.

**ANTES del cambio (round 1, con `stopImmediatePropagation`)** — se midió
re-insertando los dos bloques, recompilando y ejecutando el mismo script:

```
A. single click
   keys seen   : []
   audio       : ctx=running muted=false
   SOUND chip  : {"on":"1","text":"SOUND [M] ON"}
   => PASS (ctx='running' && muted=false)
B. single Ctrl+M
   keys seen   : [{"key":"Control","ctrl":true,"meta":false,"repeat":false}]     <-- el keydown de 'M' NO llegó a ningún listener posterior
   audio       : ctx=running muted=true
   SOUND chip  : {"on":"1","text":"SOUND [M] ON"}                                 <-- cartel STALE: dice ON pero está muteado
   => PASS (ctx='running'); muted=true
C. single f
   keys seen   : []                                                             <-- el keydown de 'f' NO llegó a ningún listener posterior
   audio       : ctx=none muted=false                                            <-- AUDIO COMPLETAMENTE BLOQUEADO
   SOUND chip  : {"on":"1","text":"SOUND [M] ON"}
   => FAIL (ctx='running')
```

**DESPUÉS del cambio (round 2)**:

```
A. single click
   keys seen   : []
   audio       : ctx=running muted=false bgmPlaying=false
   SOUND chip  : {"on":"1","text":"SOUND [M] ON"}
   page errors : none
   => PASS (ctx='running' && muted=false)

B. single Ctrl+M
   keys seen   : [{"key":"Control",...},{"key":"M","ctrl":true,...}]              <-- el keydown de 'M' SÍ llegó
   audio       : ctx=running muted=true bgmPlaying=false
   SOUND chip  : {"on":"0","text":"SOUND [M] OFF"}                                <-- el cartel ahora coincide con el estado real
   page errors : none
   => PASS (ctx='running'); muted=true

C. single f
   keys seen   : [{"key":"f","ctrl":false,...}]                                   <-- el keydown de 'f' SÍ llegó
   audio       : ctx=running muted=false bgmPlaying=false
   SOUND chip  : {"on":"1","text":"SOUND [M] ON"}
   page errors : none
   => PASS (ctx='running')

D. HUD owns `f` and `m` (single toggle per press)
   start        : {"info":"350 fps · frame 12 · post on","sound":"1","postfx":"0"}
   after 1x 'f'  : {"info":"281 fps · frame 16 · post off","sound":"1","postfx":"1"}
   after 2x 'f'  : {"info":"216 fps · frame 21 · post on","sound":"1","postfx":"0"}
   after 1x 'm'  : {"info":"166 fps · frame 26 · post on","sound":"0","postfx":"0"}
   page errors   : none
   => f toggles one way per press: PASS
   => m mutes and the SOUND chip follows: PASS
```

Idéntico sobre `file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html` (mismos
valores).

**Resumen de la comprobación del unlock:**

| Gesto único como primer gesto | Antes (round 1) | Después (round 2) |
|---|---|---|
| click | `ctx=running`, `muted=false`, cartel ON | `ctx=running`, `muted=false`, cartel ON |
| `Ctrl+M` | `ctx=running`, `muted=true`, cartel **ON** (stale) | `ctx=running`, `muted=true`, cartel **OFF** (coincide) |
| `f` | **`ctx=none`** (audio bloqueado) | `ctx=running`, `muted=false`, cartel ON |

El defecto queda **cerrado**: `f` como primer gesto ya no deja el audio
bloqueado, y el `Ctrl+M` ya no deja el estado mudo con el cartel diciendo "ON".

### La desviación: `muted === true` (y no `false`) después de un `Ctrl+M`

El brief pedía, textualmente, que un `Ctrl+M` como primer gesto dejara
`muted === false`. **El valor medido es `muted === true`**, y es el correcto:

- El handler del HUD matchea `key === 'm' || key === 'M'` **con o sin
  modificador** (`src/ui/Hud.ts:1319`) → `a.toggleMute()` → `synth.toggleMute()`
  → `mutedFlag = true`. Playwright manda `key: 'M'` con `ctrl: true`, así que el
  match es exacto.
- El propio brief dice en su nota (líneas 76-78): *"el mute sigue andando en
  `Ctrl+M` … y además en `M` a secas"*, y en las líneas 30-31: *"el HUD hace
  `toggleMute()` → lo mismo **y además refresca el cartel del HUD**"*.
  Si el mute tiene que seguir funcionando en `Ctrl+M`, entonces después de
  apretar `Ctrl+M` el estado **es** muteado: `muted === true`.
- `muted === false` después de un `Ctrl+M` sólo era alcanzable con el
  comportamiento **pre-wave**, donde `Game` y el HUD togglean los dos y el doble
  toggle se cancela (neto: no pasa nada). Eso era justamente el bug que FW4 vino
  a matar.

Lo que el fix sí garantiza, y lo que era el defecto real, es que **el estado
muteado y el cartel del HUD ahora coinciden**: antes el juego quedaba mudo con
el cartel diciendo "SOUND ON" (el handler del HUD se saltaba); ahora el cartel
dice "SOUND OFF" y el master está en 0 — coherente.

No se cambió la tolerancia de ningún check ni se ajustó el código para forzar un
`muted === false`: el valor medido es el que sale.

### Cierre del servidor

```
PID 5960  -> stopped
PID 14044 -> stopped
4173 closed
```

### Archivos tocados en el round 2

- `src/core/Game.ts` — los dos bloques borrados del handler `onKey`.
- `tools/tmp-unlock-check.mjs` — script de comprobación (nuevo, de scratch);
  movido a `.superpowers/trash/_trash_tmp-unlock-check.mjs` al terminar. `tools/`
  vuelve a tener sólo los 6 scripts reales.
- `void-hunter-3d.html` — regenerado (9,512,388 bytes) para que el artefacto que
  se shippea tenga el fix.
- `docs/superpowers/progress.log` — línea de commit.
- `.superpowers/sdd/2026-10-24-ost-loop-volumes-crosshair/final-fix-report.md` —
  esta sección.

**No se tocó:** `src/core/settings.ts`, `src/render/Crosshair.ts`,
`src/ui/hud.css`, `src/render/geometry/`, `src/fx/`, `OST/`, `package.json`, ni
el README (el brief lo pide explícitamente: *"No cambies el README por esto"*). Sin
dependencias nuevas.
