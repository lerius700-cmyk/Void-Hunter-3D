# Task 6 — Mira roja 3D (el crosshair espacial)

**Contexto:** `brief-00-common.md` (leelo primero). Esta task agrega la mira roja que
reemplaza al cursor del sistema: un reticle dibujado EN el mundo, en la posición del
puntero sobre el plano de juego.

**Scope:** `src/render/Crosshair.ts` (archivo NUEVO), `src/render/FieldRenderer.ts`,
`src/core/Game.ts`.
**Fuera de scope:** cualquier otro archivo.

---

## Step 1 — Crear `src/render/Crosshair.ts`

Archivo nuevo, con este contenido completo (LF al final de línea):

```ts
/**
 * VOID HUNTER 3D — the spatial crosshair.
 *
 * A red reticle drawn IN the world at the pointer's position on the play
 * plane. It is a `THREE.Sprite`, so it always faces the camera without any
 * rotation code, and its texture is painted procedurally into a canvas at
 * boot — the project ships no image assets.
 *
 * `depthTest: false` keeps it on top of everything: a reticle you cannot see
 * behind a ship is worse than useless, and this is an aiming aid, not a piece
 * of scenery.
 */
import * as THREE from 'three';

/** Texture size in px. */
const TEX_SIZE = 128;

/** World-space size of the reticle. */
const SIZE = 1.2;

/**
 * Paint the reticle: four arms with a gap in the middle plus a centre dot, in
 * red. Drawn on a transparent canvas so the sprite's alpha is the mask.
 */
function buildReticleTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = TEX_SIZE;
  cv.height = TEX_SIZE;
  const g = cv.getContext('2d');
  if (!g) return new THREE.CanvasTexture(cv);

  const c = TEX_SIZE / 2;
  g.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
  g.strokeStyle = '#ff3b3b';
  g.fillStyle = '#ff3b3b';
  g.lineWidth = 7;
  g.lineCap = 'round';

  // Four arms, with a gap so the reticle reads as a sight rather than a blob.
  const gap = 18;
  const reach = 50;
  const arms: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of arms) {
    g.beginPath();
    g.moveTo(c + dx * gap, c + dy * gap);
    g.lineTo(c + dx * reach, c + dy * reach);
    g.stroke();
  }

  // Centre dot.
  g.beginPath();
  g.arc(c, c, 5, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

export class Crosshair {
  readonly object: THREE.Sprite;

  constructor() {
    this.object = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: buildReticleTexture(),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        // The reticle is UI, not lit scenery: it must not be dimmed by the
        // scene's lighting or the post-FX grade.
        toneMapped: false,
      }),
    );
    this.object.name = 'crosshair';
    this.object.scale.set(SIZE, SIZE, 1);
    this.object.renderOrder = 30;
    this.object.visible = false;
  }

  setVisible(v: boolean): void {
    this.object.visible = v;
  }

  setPosition(x: number, y: number, z: number): void {
    this.object.position.set(x, y, z);
  }
}
```

---

## Step 2 — Que `FieldRenderer` lo posea

**Archivo:** `src/render/FieldRenderer.ts`.

**a) El import.** Agregá (junto a los demás imports):

```ts
import { Crosshair } from './Crosshair';
```

**b) El campo.** Declaralo junto a los otros campos de la clase:

```ts
  /** The spatial crosshair that replaces the OS cursor. */
  readonly crosshair: Crosshair;
```

**c) El cableado.** En el constructor, al final (después de la línea que agrega
`this.laser.mesh` al grupo):

```ts
    // ---- Crosshair.
    this.crosshair = new Crosshair();
    this.group.add(this.crosshair.object);
```

> `this.group` no tiene transform (sólo `group.name = 'field'`), así que la posición
> local del sprite ES su posición en el mundo. Eso es lo que hace que el probe de
> la Task 7 pueda proyectarla tal cual.

**d) El setter.** Agregá el método a la clase:

```ts
  /** Move the crosshair to the pointer's world position, or hide it. */
  setCrosshair(x: number, y: number, visible: boolean): void {
    this.crosshair.setVisible(visible);
    if (visible) this.crosshair.setPosition(x, y, Z.player + 0.4);
  }
```

(`Z` ya está importado en ese archivo — `import { Z } from '../core/settings';` —
verificalo y NO lo agregues de nuevo si ya está.)

---

## Step 3 — Alimentarlo desde `Game`

**Archivo:** `src/core/Game.ts`.

**a) El vector scratch.** Agregá junto a los demás scratch de la clase (por ejemplo
cerca de `private _dbg = new THREE.Vector3();`):

```ts
  /** Pointer projected onto the play plane, for the crosshair. */
  private _cross = new THREE.Vector3();
```

**b) El bloque en `render()`.** En `private render(dt: number): void`, después de
`this.syncCursorVisibility();` (que dejó la Task 5), agregá:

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

> **Por qué la llamada a `updateMatrixWorld()` va AQUÍ y no al principio de `tick()`**
> (que es donde la ponía el plan original): dentro de `tick()` la cámara todavía no se
> movió — se mueve más abajo, en `rig.update()` — así que su matriz de mundo es la
> misma de la línea anterior y la llamada no cambiaría nada. En `render()` la cámara
> **ya** se movió (el `rig.update()` del `tick()` corrió antes), así que la matriz
> tiene que reflejarlo: sin esto, el reticle queda desfasado respecto del cursor
> por un movimiento de cámara, que son cientos de píxeles.
>
> `this.rig.camera` es un `THREE.PerspectiveCamera` sin padre, así que
> `updateMatrixWorld()` recalcula su `matrix` a partir de `position`/`quaternion` y
> deja `matrixWorld` al día ✓.

---

## Step 4 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

---

## Step 5 — Aim-check + verificación visual (OBLIGATORIA)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Corré:

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-crosshair
```

**Criterios de aceptación:**

- El aim-check no debe empeorar respecto de la task anterior: las filas que ya estaban
  en verde siguen en verde. La fila `shots leave along the nose` puede seguir en rojo
  (la Task 4 la dejó en rojo a propósito y la Task 7 la reemplaza).
- Abrí las capturas que deja el harness en `aimcheck-crosshair/` y **mirá** las que
  muestren el puntero sobre el campo (por ejemplo `04-ship-on-cursor.png`): tiene que
  haber un reticle ROJO en la posición del puntero, y no se ve el cursor del sistema
  (el cursor del SO no aparece en las capturas de Playwright igual, así que lo que se
  verifica acá es el reticle).
- El reticle tiene que verse **pegado al puntero**, no desplazado.

**No borres el script** — movélo a `.superpowers/trash/` con prefijo `_trash_` (el borrado
está bloqueado). El directorio `aimcheck-crosshair/` lo podés dejar (está gitignored).

Cerrá el servidor `vite preview` cuando termines.

---

## Step 6 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 6 spatial crosshair complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-6-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

**Criterio de "done":** tsc limpio, vite build limpio, aim-check sin filas nuevas en
rojo, y el reticle visible y pegado al puntero en las capturas.
