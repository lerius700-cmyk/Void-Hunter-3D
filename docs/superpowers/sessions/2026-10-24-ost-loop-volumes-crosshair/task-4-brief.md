# Task 4 — Disparos con rumbo fijo (las balas nunca giran)

**Contexto:** `brief-00-common.md` (leelo primero). Esta task quita el *homing* de las
balas del jugador: hoy cada tick se reescribe su velocidad para que siga al puntero. A
partir de ahora, **una bala sale con el rumbo que tenía al dispararse y no lo cambia
jamás**.

**Scope:** `src/sim/World.ts` — un único bloque, en `updateBullets`.
**Fuera de scope:** cualquier otro archivo.

---

## Step 1 — Borrar el pase de homing

**Archivo:** `src/sim/World.ts`, dentro de `updateBullets` (alrededor de las líneas
1290-1301, justo después del `if (b.life <= 0) { ... }` y antes del `if (b.style === 3)`).

Borrá el bloque ENTERO:

```ts
      // Player bullets home on the cursor: every tick the velocity is rewritten
      // so its tip tracks the current aim direction. Without this, a fast
      // cursor can leave bullets flying at a stale direction, which reads as
      // "firing from the side" (the player is aiming at a target the bullet
      // no longer points at). Speed is preserved — only the heading updates.
      if (b.friendly) {
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > 0) {
          b.vx = this.player.aimX * sp;
          b.vy = this.player.aimY * sp;
        }
      }
```

Incluido el comentario. No lo reemplaces por otro bloque: se borra.

**Contexto para que sepas por qué no rompe nada** (no hace falta que lo verifiques con
grep, pero está bien que lo mires):

- La velocidad de cada bala del jugador se escribe **una sola vez**, al dispararse:
  `b.vx = p.aimX * PLAYER_BULLET_SPEED; b.vy = p.aimY * PLAYER_BULLET_SPEED;`
  (en `firePlasma` y en `fireShot`). Después de eso, nada la vuelve a tocar.
- El bloque que borrás sólo afectaba a las balas `friendly`. Las del enemigo
  (`style` 0, 2, 3, 4) nunca entraron ahí.
- La **misil enemiga** (`b.style === 4`) sigue homeando: su lógica está en la rama
  `else if (b.style === 4)` de `updateBullets`, que es otra cosa y **no se toca**.
- El `style === 3` (espiral) tampoco se toca.

---

## Step 1b — Corregir el JSDoc de `aimDeg` (mismo archivo, doc obsoleta)

La Task 3 dejó obsoleto el contrato documentado de `Player.aimDeg` en
`src/sim/World.ts` (alrededor de la línea 249-255). Decía que el aim se "smoothed along
the shortest arc", cosa que ya no existe, y que "+90 es a la derecha", que nunca fue
cierto con esta convención.

El texto actual es:

```ts
  /**
   * Aim angle in DEGREES: the Z rotation that points the nose-up hull at the
   * pointer. 0 is straight up, +90 is to the right. Derived from the pointer
   * every frame and smoothed along the shortest arc. `aimX`/`aimY` are the
   * same direction as a unit vector, so the weapons can fire along it without
   * any trig of their own.
   */
```

Reemplazalo por:

```ts
  /**
   * Aim angle in DEGREES: the Z rotation that points the nose-up hull at the
   * pointer. 0 is straight up, -90 is to the right. Derived from the pointer
   * every frame and snapped to it, with no smoothing. `aimX`/`aimY` are the
   * same direction as a unit vector, so the weapons can fire along it without
   * any trig of their own.
   */
```

**Sólo el comentario.** No toques la declaración del campo ni el código.

---

## Step 2 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

Ojo con `noUnusedLocals`: si al borrar el bloque quedara alguna variable sin usar
(`sp`, por ejemplo), el typecheck falla. `sp` estaba declarado **dentro** del bloque
borrado, así que no debería quedar nada huérfano — pero el typecheck lo va a confirmar.

---

## Step 3 — Aim-check (OBLIGATORIA, con una salvedad)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Corré:

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-fixedheading
```

**Salvedad importante — leela antes de reportar:** la fila del aim-check que se llama
`shots leave along the nose` **puede quedar en rojo, y eso es esperado**. Esa fila
compara el rumbo de una bala recién disparada contra el aim **actual**, lo cual era
correcto mientras las balas homeaban y deja de serlo ahora (el bala conserva el rumbo
de su disparo, a propósito). Esa fila se reemplaza por dos checks nuevos en la Task 7
(`shot heading never changes` + `shot heading matches aim at rest`).

- Si **sólo** esa fila falla: es el comportamiento esperado de esta task. Reportalo
  explícitamente con el nombre de la fila y el número de error, y seguí.
- Si **cualquier otra** fila falla (incluida `nose tracks the pointer`, `the ship
  settles on the cursor`, `the laser beam follows the aim`, `enemies face down`,
  `no page errors`): eso SÍ es un problema. Diagnosticalo y reportalo; no lo declares
  done.

Cerrá el servidor `vite preview` cuando termines.

---

## Step 4 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 4 fixed bullet heading complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-4-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

En el reporte, pegá la salida del aim-check completa (las 9 filas con su `ok`), para que
quede claro cuál falló y por qué.

**Criterio de "done":** tsc limpio, vite build limpio, y el aim-check con todas las filas
en verde salvo, como máximo, `shots leave along the nose` (que se reemplaza en la Task 7).
