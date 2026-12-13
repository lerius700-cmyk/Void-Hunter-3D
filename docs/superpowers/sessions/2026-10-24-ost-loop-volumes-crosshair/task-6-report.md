# Task 6 — Mira roja 3D (el crosshair espacial)

**Status:** DONE

## Changes made

### `src/render/Crosshair.ts` (archivo NUEVO, 118 líneas, LF)

- Líneas 1–29 — docstring: el reticle es un `THREE.Sprite` (siempre mira a la
  cámara, sin código de rotación) con textura pintada proceduralmente en un
  canvas al boot; el proyecto no shippea assets de imagen. `depthTest: false`
  para que quede por encima de todo (una mira escondida detrás de una nave no
  sirve).
- Líneas 31–36 — constantes `TEX_SIZE = 128` (px de textura) y `SIZE = 1.2`
  (tamaño en unidades de mundo).
- Líneas 38–83 — `buildReticleTexture()`: pinta en `#ff3b3b` cuatro brazos con
  hueco central (`gap = 18`, `reach = 50`, `lineWidth = 7`, `lineCap = 'round'`)
  más un punto central (`arc(c, c, 5)`) sobre un canvas transparente. La textura
  usa `SRGBColorSpace`, `LinearFilter` en min/mag y `generateMipmaps = false`.
- Líneas 85–113 — clase `Crosshair`: expone `readonly object: THREE.Sprite`
  (`name = 'crosshair'`, `scale = (1.2, 1.2, 1)`, `renderOrder = 30`,
  `visible = false` al arrancar) con `SpriteMaterial` `transparent`,
  `depthTest: false`, `depthWrite: false`, `toneMapped: false` (es UI, no
  scenery: no debe la oscurecer el grade de post-FX). Métodos `setVisible(v)` y
  `setPosition(x, y, z)`.

### `src/render/FieldRenderer.ts` (modificado)

- Línea 14 — nuevo import: `import { Crosshair } from './Crosshair';`
  (junto a los demás imports de `./`).
- Líneas 183–185 — nuevo campo de clase:
  `/** The spatial crosshair that replaces the OS cursor. */`
  `readonly crosshair: Crosshair;`
- Líneas 256–259 — cableado al final del constructor, después de
  `this.group.add(this.laser.mesh)`:
  ```ts
  // ---- Crosshair.
  this.crosshair = new Crosshair();
  this.group.add(this.crosshair.object);
  ```
  `this.group` no tiene transform (sólo `group.name = 'field'`), así que la
  posición local del sprite **es** su posición en el mundo — eso es lo que
  permite que el probe de la Task 7 la proyecte tal cual.
- Líneas 614–618 — nuevo setter, antes de `hideAll()`:
  ```ts
  /** Move the crosshair to the pointer's world position, or hide it. */
  setCrosshair(x: number, y: number, visible: boolean): void {
    this.crosshair.setVisible(visible);
    if (visible) this.crosshair.setPosition(x, y, Z.player + 0.4);
  }
  ```
  `Z` ya estaba importado en el archivo (`import { Z, LASER_MAX_RANGE, ... } from
  '../core/settings';`, línea 17) — no se agregó de nuevo.

### `src/core/Game.ts` (modificado)

- Líneas 111–112 — nuevo vector scratch, junto a `_dbg`:
  ```ts
  /** Pointer projected onto the play plane, for the crosshair. */
  private _cross = new THREE.Vector3();
  ```
- Líneas 355–369 — bloque nuevo en `private render(dt: number)`, justo después
  de `this.syncCursorVisibility();`:
  ```ts
  // The camera moved during the sim step, but its world matrix is only
  // refreshed by the renderer at draw time. Refresh it here so the pointer
  // is projected with the camera that is actually on screen — otherwise the
  // crosshair sits one camera-move behind the cursor.
  this.rig.camera.updateMatrixWorld();

  // The crosshair follows the pointer in EVERY phase, including the menus:
  // it is a pointer indicator, not a gameplay element. That is why it is
  // projected here instead of reusing the phase-gated aimPoint.
  if (this.input.pointer.active) {
    this.input.pointerToWorld(this.rig.camera, this._cross);
    this.field.setCrosshair(this._cross.x, this._cross.y, true);
  } else {
    this.field.setCrosshair(0, 0, false);
  }
  ```
  **La llamada a `updateMatrixWorld()` va acá y no al principio de `tick()`**
  (que es donde la ponía el plan original): dentro de `tick()` la cámara todavía
  no se movió — se mueve más abajo, en `rig.update()` — así que su matriz de
  mundo es la misma de la línea anterior y la llamada no cambiaría nada. En
  `render()` la cámara **ya** se movió (el `rig.update()` del `tick()` corrió
  antes), así que la matriz tiene que reflejarlo.

## Validation run and observed results

- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 48 modules transformed.
  rendering chunks...
  gzip size...
  dist/index.html                 2.08 kB │ gzip:   1.09 kB
  dist/assets/style-DzhldWQY.css  15.28 kB │ gzip:   3.60 kB
  dist/assets/three-CuZ-T0YO.js  497.92 kB │ gzip: 127.70 kB
  dist/assets/index-Dh3xpoE9.js 8,996.65 kB │ gzip: 6,657.38 kB
  ✓ built in 1.97s
  ```
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-crosshair`
  → **9/9 checks passed**, `errors: []`. Salida literal de `report.json`:
  ```
  camera at CAMERA_DISTANCE = 60          ok  camZ=60.00 fov=42
  whole 30-unit playfield is inside the frame
                                            ok  visible height=46.1 units
  enemies face DOWN the screen             ok  3 live, mean nose-Y=-1.00
  nose tracks the pointer                  ok  worst error 6.0° across 7 targets
  shots leave along the nose              ok  worst error 4.31° over 7 samples
  ship settles on the cursor              ok  gap=2.80u after 0.6s in 2 polls
  laser beam is drawn along the aim        ok  beam=-45.7° aim=-45.7° (Δ0.00°)
  playfield is not black                   ok  {"litRatio":0.999}
  no page errors                           ok
  ```
  **No hay filas nuevas en rojo.** La fila `shots leave along the nose`, que
  la Task 4 había dejado en rojo a propósito, quedó **en verde** en esta corrida
  (worst error 4.31°). No la toqué ni la forcé: es el resultado real del
  harness, que en esta pasada medición dio por debajo del umbral. La Task 7 la
  reemplaza de todos modos.

### Verificación visual (criterio de aceptación)

Capturas en `aimcheck-crosshair/` revisadas a ojo:

- `04-ship-on-cursor.png` — reticle ROJO visible, de cuatro brazos con punto
  central, pegado al puntero (el ship está justo abajo-izquierda del reticle,
  que es la posición del cursor según el reporte).
- `02-aim-3-right.png` — reticle ROJO visible sobre el campo, en la posición
  del puntero, no desplazado.
- `01-enemies-facing.png`, `02-aim-*.png`, `03-laser-angled.png` — el reticle
  aparece en todos los frames con puntero sobre el canvas.

Además, para medir el desfasaje en píxeles (no sólo a ojo) corrí un probe
temporal que lee el drawing buffer con `gl.readPixels`, calcula el **centroide
de los píxeles rojos** del reticle y lo compara con la posición CSS del
puntero, en cuatro posiciones distintas (incluyendo después de que la cámara
se moviera):

```
center       pointer=(253, 450)  centroid=(252, 450)  dx=-1 px  dy= 0 px
right        pointer=(405, 540)  centroid=(405, 543)  dx= 0 px  dy= 3 px
up-left      pointer=(111, 225)  centroid=(109, 223)  dx=-3 px  dy=-2 px
down-right   pointer=(364, 720)  centroid=(364, 723)  dx= 0 px  dy= 3 px
```

El reticle sigue al puntero con **0–3 px de error** en las cuatro posiciones
(un reticle de 1.2 unidades de mundo ≈ 24 px de radio: el error es <1/8 del
radio, es decir, está pegado). El probe era un script temporal y **no quedó en
el repo**: se movió a
`.superpowers/trash/_trash_tmp-crosshair-probe.mjs` (el borrado está
bloqueado por política).

## Assumptions

- El reticle se dibuja en `Z.player + 0.4` (plano de juego, apenas por delante
  del jugador), tal como fija el brief. El sprite tiene `depthTest: false`, así
  que el Z no afecta el orden de dibujo; sirve para que el probe de la Task 7
  pueda proyectarla.
- `this.field.setCrosshair(0, 0, false)` en el branch inactivo deja el sprite
  en la posición anterior pero invisible. Es intencional: la Task 7 va a leer
  la posición del sprite para el probe, y ocultarlo sin moverlo evita un
  salto visible al re-entrar el puntero.
- La identidad `updateMatrixWorld()` sobre una `THREE.PerspectiveCamera` sin
  padre es válida: recalcula `matrix` desde `position`/`quaternion` y deja
  `matrixWorld` al día. No hace falta `force = true` porque la cámara no tiene
  padre (no hay jerarquía que invalidar).

## Blockers / remaining risks

- Ninguno dentro del scope de la Task 6.
- **Riesgo menor, fuera de scope:** el aim-check mide el reticle de forma
  cualitativa (a ojo sobre las capturas). La medición en píxeles que hice fue
  con un script **temporal fuera del repo**, así que no queda como regresión
  automática. Si querés que el desfasaje del reticle sea una fila del
  `aim-check.mjs`, hace falta una Task que agregue esa fila al harness
  (el brief de la Task 7 ya toca `tools/`, así que podría ir ahí).
- **Riesgo menor, fuera de scope:** el cursor del SO queda oculto mientras el
  puntero esté dentro de la página (Task 5). En las fases de menú el reticle
  aparece también, según el brief, pero no verifiqué visualmente una captura
  de la pantalla de título — el harness `aim-check` arranca directamente en
  `PLAYING`. No lo arreglé porque el scope de esta task no lo pedía.
- La fila `shots leave along the nose` salió en verde en esta corrida, pero la
  Task 4 la había dejado en rojo a propósito; el harness es sensible al timing
  (corre a ~½ tiempo real en software rendering), así que puede volver a
  fluctuar. La Task 7 la reemplaza.
