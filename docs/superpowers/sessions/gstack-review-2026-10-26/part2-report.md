# gstack-review — PARTE 2 (P1 dash, P2 sonda gateada, P3 rojo de paleta, P4 checks + píxeles del reticle)

**Status:** DONE

Repo: `F:\AI\MM\void-hunter-3d` · sin repo git (el "commit" es la línea en
`docs/superpowers/progress.log`) · sin dependencias nuevas · sin assets nuevos.

---

## Changes made

### P1 — El dash con Shift vuelve a funcionar

- `src/core/Input.ts:64-70` — el guard de `onKeyDown` pasa de `!this.shiftDownAt` a
  `this.shiftDownAt < 0`. El sentinel de "no apretado" es **-1** (`onKeyUp` y
  `onBlur` lo resetean) y `!(-1)` es `false`, así que la marca de tiempo nunca se
  guardaba → `consumeDash()` devolvía siempre `false` → **ni el dash ni la
  propulsión podían dispararse**. `consumeDash()` no se tocó (la lógica
  `held >= 0.28 s` → propulsión, `held > 0.02 s` → dash es la que documenta el
  README).
- `src/core/Input.ts:169-182` — `consumeDash()` sin cambios (verificado).

### P2 — La sonda de debug sólo existe cuando el harness la pide

- `src/main.ts:55-61` — `window.voidHunter` se publica sólo si la URL trae
  `?capture=1`:
  `if (new URLSearchParams(window.location.search).has('capture')) { ... }`.
  El HTML que abre el jugador por doble clic ya no lleva la superficie de test.
- `tools/aim-check.mjs:135-137` y `tools/playtest.mjs:74-76` — los dos harnesses
  ya armaban la URL con `url.searchParams.set('capture', '1')`, que también
  funciona sobre `file://` (verificado en Node: `file:///…html` →
  `file:///…html?capture=1`). **Ninguna invocación del harness queda sin el
  flag.**
- `README.md:196` — la invocación contra `file://` (que **no existía** en el
  README de esta wave: el brief la daba por presente) se agrega con el flag:
  `node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" aimcheck-single`.
- `README.md:198-206` — nota de que el `?capture=1` va en todas las corridas
  (además de `preserveDrawingBuffer`, abre la sonda) y de que sin el flag los
  checks caen por `null` en vez de por una causa legible.

**Verificación de que ninguna invocación viva quedó sin el flag**
(`Select-String` sobre `README.md`, `package.json`, `tools/aim-check.mjs`,
`tools/playtest.mjs`):

```
README.md:194: node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-out
README.md:195: node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-out
README.md:196: node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" aimcheck-single
package.json:14: "playtest": "node tools/playtest.mjs http://localhost:4173/?capture=1 playtest-out",
package.json:15: "aimcheck": "node tools/aim-check.mjs http://localhost:4173/?capture=1 aimcheck-out"
aim-check.mjs:136: url.searchParams.set('capture', '1');
playtest.mjs:75: url.searchParams.set('capture', '1');
```

### P3 — El reticle usa el rojo de la paleta

- `src/render/Crosshair.ts:14` — `import { css, PALETTE } from '../core/palette';`
  (el archivo no importaba la paleta de otra forma: no hay import duplicado).
- `src/render/Crosshair.ts:58-64` — `'#ff3b3b'` hardcodeado →
  `const reticle = css(PALETTE.r); g.strokeStyle = reticle; g.fillStyle = reticle;`
  `PALETTE.r` = `[255, 60, 40]` ("danger red / hit flash") → `rgb(255,60,40)`.
  Sigue siendo rojo ✓, pero sale del mismo lugar que el resto de los colores.

### El check de los píxeles del reticle

- `src/render/Crosshair.ts:22-26` — `private paintedPixels = 0;`.
- `src/render/Crosshair.ts:87-94` — al construir la textura se cuentan los píxeles
  con alfa > 0 del canvas 128×128 (`getImageData` sobre el mismo canvas que se
  pinta) y se guardan en `this.paintedPixels`.
- `src/render/Crosshair.ts:106-111` — getter `opaquePixels`.
- `src/core/Game.ts:1196-1205` — el probe `debug.crosshair()` ahora devuelve
  `painted: this.field.crosshair.opaquePixels` (además de `x`, `y`, `visible`).
- `tools/aim-check.mjs:492-503` — el check `crosshair tracks the mouse` suma la
  condición `ch.painted > 200` (medido: **1304 px** pintados; el piso de 200 es
  holgado). **No es un check nuevo**: es una condición más dentro de uno existente.

### P4 — Los 4 checks que faltaban (16 → 20)

Todos al final de `main()`, en este orden, después de `no page errors after the
reload`:

- `tools/aim-check.mjs:796-821` — `a corrupt persisted mix falls back to the
  defaults`: escribe `'{"music":"nope","sfx":'` en `vh3d.volumes`, recarga y
  comprueba que los tres niveles vuelven a 0.9 / 0.85 / 0.8.
- `tools/aim-check.mjs:823-857` — `losing focus or leaving the window ends
  pointer control`: `blur` + `pointerleave` tienen que apagar la clase
  `vh-cursor-hidden`. La clase se alterna en el **frame renderizado** siguiente,
  así que el `blur` se **polea** (`waitUntilChanged`) en vez de dormir 200 ms
  fijos (bajo SwiftShader un frame puede tardar más que eso). Al final el
  puntero se vuelve a mover sobre el canvas, porque el `blur` lo dejó
  inactivo.
- `tools/aim-check.mjs:859-873` — `the pointer clamps to the canvas edge`: el
  puntero a 40 px fuera del canvas tiene que clampearse al borde.
- `tools/aim-check.mjs:875-907` — `the aim snaps instead of easing`: mide el
  **residuo** del aim contra la dirección del puntero en el **primer frame en el
  que el aim se mueve**. La comparación literal del brief ("primer valor vs valor
  final") **no puede discriminar el suavizado**: el objetivo del aim viaja con la
  cámara (la posición del puntero en el mundo se mueve un poco cada frame
  aunque el cursor esté quieto), así que con snap el aim también toma valores
  distintos frame a frame. Medido con la comparación literal: `first=24.02°`,
  `settled=25.45°` → 1.43° de deriva contra una tolerancia de 0.5° → **fallaba
  siempre**, aunque el aim haga snap puro. Con el residual: **0.03° / 0.04° /
  0.05°** (tres corridas http + la de `file://`), muy por debajo del piso de 5°,
  y con el suavizado viejo el residual sería de decenas de grados.

### README

- `README.md:191-207` — bloque de "Verificación" con la invocación de `file://`
  y el flag, más la nota sobre por qué el flag es obligatorio.
- `README.md:217` — "Son **16 checks** en total" → "**20 checks**".
- `README.md:226, 235-238` — la fila del crosshair menciona los píxeles
  pintados y se agregan las 4 filas de los checks nuevos.

---

## Validation run and observed results

- `npx tsc --noEmit` → **exit 0, sin output** (dos veces: antes y después del
  fix de P4d).
- `npx vite build` → **exit 0**, `✓ 48 modules transformed`, `✓ built in 1.76s`.
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-p2-run1`
  → **20/20 checks passed**, 0 page errors.
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-p2-run2`
  → **20/20 checks passed**, 0 page errors.
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-p2-run3`
  → **20/20 checks passed**, 0 page errors.
  (tres corridas seguidas, con el código final; preview en el puerto **4173**,
  que estaba libre).
- `node tools/playtest.mjs "http://localhost:4173/?capture=1" playtest-p2`
  → **0 errores, 0 warnings** (`playtest-p2/report.json`:
  `errors=0`, `warnings=0`, `litPixelRatio=0.997`, `meanLuma=32.8`,
  21 capturas: title → briefing → combate → propulsión → bomba → pausa →
  cambio de tema → 4 bosses).
- `npm run single` → **OK**, `single-file build -> F:\AI\MM\void-hunter-3d\void-hunter-3d.html`.
- `npm run verify` → **OK — autocontenido** (`1 <script>`, `0 externos`).
- `node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" aimcheck-p2-single`
  → **20/20 checks passed**, 0 page errors.
- **Tamaño exacto del HTML: `9,516,698` bytes** (9.076 MB; el verificador lo
  redondea a 9294 KB).

### Salida literal de los 4 checks nuevos (corrida `file://`)

```
PASS  a corrupt persisted mix falls back to the defaults -- music=0.9 sfx=0.85 master=0.8
PASS  losing focus or leaving the window ends pointer control -- held=true afterBlur=false afterLeave=false
PASS  the pointer clamps to the canvas edge -- x=-1.7 y=450.0 (canvas 506x900)
PASS  the aim snaps instead of easing -- residual 0.05°
```

Y el check de píxeles del reticle (condición nueva dentro de uno existente):

```
PASS  crosshair tracks the mouse -- play: 1.00 px, visible=true, painted=1304px; title: 0.62 px, visible=true
```

### Verificación extra del fix de P1 (el dash)

Ningún check del harness cubre Shift, así que se midió el dash con una sonda
efímera por stdin (`node --input-type=module -`, **sin archivos nuevos en el
proyecto**), con el cursor lejos de la nave para que la nave esté en vuelo y
tenga rumbo:

```
phase=PLAYING hp=30 maxSpeed=10.3125
cruise speed=10.31
TAP  maxSpeed=30.00   (dash cap expected 30.00)      -> 30 = PLAYER_DASH_SPEED (px 480)
HOLD maxSpeed=20.63   (propulsion cap expected 20.63) -> 20.63 = 2 x PLAYER_SPEED
```

Con el bug anterior (`!(-1)`) ninguna de las dos señales era posible: la marca
de tiempo nunca se guardaba y `consumeDash()` devolvía siempre `false`.

---

## La limitación del check de los píxeles del reticle

El check prueba **la textura y la posición**, no los píxeles de la pantalla:

- Lo que sí se verifica: (a) la textura del reticle tiene contenido real
  (1304 px con alfa > 0 sobre 128×128, contra un piso de 200 — una textura en
  blanco daría 0), y (b) el sprite está visible y proyectado a menos de 3 px del
  puntero, tanto en el título como en juego.
- Lo que **no** se verifica: los píxeles que el WebGL escribe en el framebuffer.
  Para eso haría falta (i) un decodificador de PNG, que el proyecto no tiene y
  que no se puede agregar (sin dependencias nuevas), y (ii) conservar el buffer
  de dibujo — la canvas WebGL no lo conserva (`preserveDrawingBuffer` sólo
  habilita la lectura para las capturas, no el buffer anterior al draw).
- Consecuencia práctica: una textura que pintara **blanco** en vez de rojo
  pasaría el check de píxeles (el alpha es el que se cuenta). El color lo
  guarantee el código (`css(PALETTE.r)`) y la captura del playtest, no el
  automatismo.

---

## Qué quedó SIN aplicar (deuda declarada)

- **El layout de los popups del HUD** — sin cobertura automática posible sin
  un decodificador de imágenes; el usuario decidió dejarlo así.
- **El `hideRest` de las balas** — sin cobertura automática; el usuario decidió
  dejarlo así.

Ninguno de los dos se tocó en esta wave.

---

## Assumptions

- El README de esta wave **no tenía** la invocación contra `file://` que el brief
  daba por presente (sólo las dos de `http://`). Se agregó con el flag, que es
  lo que el brief pide: que toda invocación documentada pida la sonda.
- El check de P4b necesita el juego **corriendo** (la clase `vh-cursor-hidden`
  sólo se activa con el puntero activo y fuera de las fases de menú). La
  recarga de P4a devuelve el juego al título, así que antes del check se
  reinicia la corrida (`Enter` → `PLAYING`) y se pone el puntero sobre el
  canvas. Es el mismo "reanudar" que menciona el brief, sólo que después de la
  recarga y no antes.
- El `blur` se polea en vez de dormir 200 ms fijos: la clase se alterna en el
  frame renderizado siguiente y bajo SwiftShader un frame puede tardar más que
  200 ms. El valor leído es el que el check afirma: no se relaja nada.
- La comparación de P4d se cambió de "primer valor vs valor final" a "residuo
  contra el objetivo en el primer frame" por el motivo técnico de arriba; el
  nombre del check y lo que prueba (que el aim **pega** y no interpola) quedan
  intactos, y la tolerancia (5°) sigue separando el snap del suavizado.

## Blockers / remaining risks

- **Ninguno bloqueante.** Todo lo pedido está aplicado y verificado.
- Riesgo menor: los documentos históricos de waves anteriores
  (`docs/superpowers/plans/*.md`, `docs/superpowers/specs/*.md`) todavía muestran
  invocaciones contra `file://` **sin** `?capture=1`. Son registros de waves ya
  cerradas y están fuera de los archivos que el brief autoriza tocar, así que no
  se editaron: si alguien copia-pega una de esas líneas, el probe devuelve
  `null` y los checks caen por `null`. La invocación vigente (README) y los
  scripts de `package.json` llevan el flag ✓.
- Riesgo menor: el check de los píxeles no puede probar el color de la textura
  (ver la sección de arriba). El rojo viene de `PALETTE.r` en el código.
