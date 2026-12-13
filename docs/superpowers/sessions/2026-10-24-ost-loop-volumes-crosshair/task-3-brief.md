# Task 3 — Aim instantáneo (la nariz pega al puntero, sin interpolar)

**Contexto:** `brief-00-common.md` (leelo primero). Esta task quita el suavizado del
aim: la nariz de la nave apunta al puntero en el mismo frame en que el puntero se mueve,
en vez de perseguirlo con una interpolación de ~0.08 s.

**Scope:** `src/sim/World.ts` (el bloque del aim + su línea de import) y
`src/core/settings.ts` (borrar la constante del suavizado).
**Fuera de scope:** `src/core/Game.ts` — ver la nota del final, es importante.

---

## Step 1 — El aim pasa de interpolar a pegar (snap)

**Archivo:** `src/sim/World.ts`, en el bloque "Aim: the nose tracks the pointer…"
(está alrededor de la línea 701-707).

Reemplazá:

```ts
      if (Math.hypot(dx, dy) > PLAYER_AIM_DEADZONE) {
        const targetAimDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, dy));
        // Shortest-path delta: the aim can legitimately swing the full 180°
        // when the cursor crosses the ship, and interpolating the raw numbers
        // would send it the long way round through the tail.
        p.aimDeg += angleDelta(p.aimDeg, targetAimDeg) * Math.min(1, PLAYER_AIM_LERP_PER_S * dt);
      }
```

por:

```ts
      if (Math.hypot(dx, dy) > PLAYER_AIM_DEADZONE) {
        // Snap. No interpolation: the nose points at the pointer the instant
        // the pointer moves. The deadzone above is what keeps that stable —
        // without it, a cursor sitting on the hull would spin the ship.
        p.aimDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, dy));
      }
```

**El deadzone NO se toca.** `PLAYER_AIM_DEADZONE` sigue igual (0.875 u): sin él, un
cursor quieto sobre el casco haría girar la nave.

**Ojo:** el `atan2(-dx, dy)` NO cambia de signo. Es la convención del proyecto: los
cascos están modelados con la nariz hacia +Y (ver `Hulls.ts`), así que el ángulo de
puntería es `atan2(-dx, dy)` y 0° = nariz recto arriba.

---

## Step 2 — Sacar el import y la constante que quedaron sin uso

`noUnusedLocals` está ON: si queda un import o una constante sin usar, el typecheck
falla. Los tres sitios:

**a) `src/sim/World.ts`, línea de import (alrededor de la 82):**

```diff
-import { angleDelta, wrapDeg } from './paths';
+import { wrapDeg } from './paths';
```

**b) `src/sim/World.ts`, bloque de import de `../core/settings`** (alrededor de la 39):
borrá la línea `  PLAYER_AIM_LERP_PER_S,` del bloque. Ojo: **no borres**
`PLAYER_AIM_DEADZONE`, que va justo abajo y sí se sigue usando.

**c) `src/core/settings.ts`:** borrá el bloque completo

```ts
/**
 * Aim smoothing: how fast the nose swings onto the pointer, as an exponential
 * rate per second (the nose is an ANGLE, so `angleDelta` does the wrapping and
 * this only sets how eager it is). 12 gives a ~0.08 s time constant: fast
 * enough that a 90° flick reads as instant, slow enough that the ship is
 * visibly *steered* rather than teleported onto the cursor.
 */
export const PLAYER_AIM_LERP_PER_S = 12;
```

(incluido el comentario, y **dejando el salto de línea** que lo separa del bloque de
`PLAYER_AIM_DEADZONE`).

**Verificá que no quede ninguna otra referencia** a `PLAYER_AIM_LERP_PER_S` ni a
`angleDelta` en `src/`. `angleDelta` sigue existiendo en `src/sim/paths.ts` y puede
usarla otro módulo — no borres la función de `paths.ts`, sólo su import en `World.ts`.

---

## Step 3 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

---

## Step 4 — Aim-check (OBLIGATORIA)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Corré el harness del proyecto:

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-aim
```

**Criterios de aceptación:** las 9 filas del aim-check siguen en verde. En particular:

- la fila `the nose tracks the pointer` **tiene** que seguir pasando (ahí se mide que la
  nariz apunte al puntero);
- la fila `shots leave along the nose` también debería seguir pasando: el homing de las
  balas se borra en la Task 4, así que a esta task las balas todavía corrigen su rumbo
  y el check sigue teniendo sentido.

Si el aim-check falla, NO lo declares done: el reporte del harness queda en
`aimcheck-aim/report.json` y en la salida de consola. Diagnosticalo y reportalo.

Cerrá el servidor `vite preview` cuando termines.

---

## Step 5 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 3 instant aim complete, $(Get-Date -Format s)"
```

---

## NO TOCAR `src/core/Game.ts` en esta task

El plan original pedía agregar `this.rig.camera.updateMatrixWorld();` al principio de
`tick()`. **No lo hagas, y no lo hagas después por tu cuenta**: eso se resuelve en la
Task 6, en el lugar correcto, y está explicado ahí. Si tocás `Game.ts` en esta task,
el revisor lo va a marcar como desviación de scope.

Motivo, para que no te quedes con la duda: dentro de `tick()` la cámara todavía no se
movió (se mueve más abajo, en `rig.update()`), así que su matriz de mundo es la misma
de la línea anterior y la llamada no cambia nada. El lugar donde sí importa es
`render()`, justo antes de proyectar el puntero para la mira 3D — ahí la cámara ya se
movió y la matriz tiene que reflejarlo.

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-3-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

**Criterio de "done":** tsc limpio, vite build limpio, aim-check 9/9 verde.
