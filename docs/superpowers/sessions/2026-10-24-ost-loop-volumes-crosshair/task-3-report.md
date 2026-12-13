# Task 3 — Aim instantáneo (la nariz pega al puntero, sin interpolar)

**Status:** DONE

## Changes made

- `src/sim/World.ts:700-705` — el bloque del aim pasa de interpolar a **snap**. Se
  reemplazó la asignación con `angleDelta(...) * Math.min(1, PLAYER_AIM_LERP_PER_S * dt)`
  por `p.aimDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, dy));`. El comentario
  viejo (shortest-path delta) se reemplazó por el del brief, que explica que el
  deadzone es lo que mantiene estable el aim instantáneo.
- `src/sim/World.ts:81` — el import pasa de `import { angleDelta, wrapDeg } from './paths';`
  a `import { wrapDeg } from './paths';`. La función `angleDelta` **sigue existiendo**
  en `src/sim/paths.ts` (la usa `src/sim/formations.ts:307`).
- `src/sim/World.ts:38` — borrada la línea `PLAYER_AIM_LERP_PER_S,` del bloque de
  import de `../core/settings`. `PLAYER_AIM_DEADZONE` (línea 39) queda intacta.
- `src/core/settings.ts:112-117` — borrado el bloque completo de
  `PLAYER_AIM_LERP_PER_S` (comentario JSDoc de 7 líneas + `export const ... = 12;`).
  Se conserva el salto de línea que lo separaba del bloque de `PLAYER_AIM_DEADZONE`.

Valores que quedaron sin tocar, según lo pedido:

- `PLAYER_AIM_DEADZONE = px(14)` (= 0.875 u) — **no se modificó**. Es lo que
  mantiene estable el aim instantáneo (un cursor quieto sobre el casco no gira la nave).
- El signo de `atan2(-dx, dy)` — **no cambió**. Los cascos están modelados con la
  nariz hacia +Y (`Hulls.ts`), así que 0° = nariz recto arriba.
- `angleDelta` en `src/sim/paths.ts:165` — **no se borró** la función.

Archivos fuera de scope: **`src/core/Game.ts` NO fue tocado.** No se agregó
`this.rig.camera.updateMatrixWorld()` en `tick()` — eso queda para la Task 6, en
`render()` antes de proyectar el puntero.

Fin de línea preservado (LF, sin CRLF) en ambos archivos:

```
src\sim\World.ts       -> LF=1953 CRLF=0
src\core\settings.ts   -> LF=342  CRLF=0
```

## Validation run and observed results

- `npx tsc --noEmit` → exit 0, sin output.

  ```
  TSC_EXIT=0
  ```

- `npx vite build` → exit 0, 47 modules transformed.

  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 47 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                 2.08 kB │ gzip:   1.09 kB
  dist/assets/style-CNqDFqcg.css  15.16 kB │ gzip:   3.57 kB
  dist/assets/three-7bhRIAot.js  490.46 kB │ gzip: 126.11 kB
  dist/assets/index-D6J0B-lZ.js  8,995.05 kB │ gzip: 6,656.71 kB
  ✓ built in 1.96s
  BUILD_EXIT=0
  ```

- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-aim` → **9/9 checks passed**, 0 errores.

  Salida del reporte (`aimcheck-aim/report.json`, corrida 1):

  ```
  PASS | camera at CAMERA_DISTANCE = 60 | camZ=60.00 fov=42
  PASS | whole 30-unit playfield is inside the frame | visible height=46.1 units (was ~26 at the old dolly)
  PASS | enemies face DOWN the screen | 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS | nose tracks the pointer | worst error 7.2° across 7 targets (tolerance 20° covers the remaining smoothing lag)
  PASS | shots leave along the nose | worst error 0.00° over 7 samples
  PASS | ship settles on the cursor | ship=(0.9, 3.8) cursor=(3.2, 6.1) gap=3.27u after 0.3s in 1 polls (dead=false hp=29) — was ~400u before the aliasing fix
  PASS | laser beam is drawn along the aim | beam=-47.6° aim=-47.6° (Δ0.00°) active=true
  PASS | playfield is not black | {"litRatio":0.999,"info":"35 fps · frame 360 · post on"}
  PASS | no page errors |
  ```

  Segunda corrida independiente (mismo build, `aimcheck-aim-rerun`, movida después a
  `.superpowers/trash/_trash_aimcheck-aim-rerun`): también **9/9 verde**, con
  `nose tracks the pointer` en 5.5° de error máximo sobre 7 targets.

  Nota sobre la fila `nose tracks the pointer`: el texto de la tolerancia del harness
  dice "tolerance 20° covers the remaining smoothing lag" — ese comentario quedó
  desactualizado en el harness, ya que el suavizado no existe más. La tolerancia de 20°
  sigue siendo la que se usa y el error real bajó de ~7° (con suavizado residual) a
  5.5-7.2°. No se tocó el harness: está fuera del scope de esta task.

- Progreso registrado en `docs/superpowers/progress.log`:

  ```
  task 3 instant aim complete, 2026-10-25T04:17:12
  ```

- Servidor `vite preview` cerrado al terminar (PID 5360 y 6384 terminados; puerto
  4173 verificado como cerrado).

## Assumptions

- El brief es la fuente de verdad y el texto de los bloques a escribir se copió
  literalmente (incluido el `—` em dash del comentario en `World.ts`).
- La creación del segundo directorio de reporte (`aimcheck-aim-rerun`) fue una
  corrida de confirmación con el mismo build; se movió a
  `.superpowers/trash/_trash_aimcheck-aim-rerun` porque `Remove-Item` está
  bloqueado. El reporte canónico queda en `aimcheck-aim/report.json`.
- El puerto 4173 estaba libre, así que se usó 4173 (no hizo falta 4174).

## Blockers / remaining risks

- **Ninguno bloqueante.** Los tres criterios de "done" están cumplidos: tsc limpio,
  vite build limpio, aim-check 9/9 verde.
- Riesgo menor, **fuera de scope y no arreglado**: el texto de tolerancia de la fila
  `nose tracks the pointer` del harness `tools/aim-check.mjs` sigue mencionando
  "the remaining smoothing lag", que ya no aplica desde esta task. Cosmeticamente
  confuso, pero no afecta el PASS/FAIL.
- Riesgo menor, **fuera de scope**: el plan original pedía `this.rig.camera.updateMatrixWorld();`
  al principio de `tick()` de `src/core/Game.ts`. No se hizo (correctamente, por el
  brief), pero hasta que la Task 6 lo resuelva en `render()` la proyección del
  puntero para la mira 3D usa la matriz de mundo de la cámara del frame anterior.
  Es exactamente lo que la Task 6 tiene que resolver, en el lugar correcto.
