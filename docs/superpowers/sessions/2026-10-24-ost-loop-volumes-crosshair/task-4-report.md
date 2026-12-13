# Task 4 — Disparos con rumbo fijo (las balas nunca giran)

**Status:** DONE

## Changes made
- `src/sim/World.ts:249-255` — corregido el JSDoc de `Player.aimDeg`: ahora documenta `-90` hacia la derecha y un aim derivado del puntero cada frame, sin smoothing.
- `src/sim/World.ts:1290` — eliminado por completo el bloque de homing de las balas del jugador dentro de `updateBullets`, incluido su comentario. Las ramas `b.style === 3` (espiral) y `b.style === 4` (misil enemiga) quedaron intactas.
- `docs/superpowers/progress.log` — registrado: `task 4 fixed bullet heading complete, 2026-10-25T04:30:27`.

## Validation run and observed results
- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0, `✓ 47 modules transformed`, `✓ built in 1.97s`.
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-fixedheading` → 9/9 checks passed.

Salida completa de las 9 filas:

```text
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS  nose tracks the pointer — worst error 5.7° across 7 targets (tolerance 20° covers the remaining smoothing lag)
  PASS  shots leave along the nose — worst error 4.22° over 7 samples
  PASS  ship settles on the cursor — ship=(1.0, 4.3) cursor=(3.3, 5.9) gap=2.78u after 0.6s in 2 polls (dead=false hp=28) — was ~400u before the aliasing fix
  PASS  laser beam is drawn along the aim — beam=-47.7° aim=-47.7° (Δ0.00°) active=true
  PASS  playfield is not black — {"litRatio":0.999,"info":"36 fps · frame 360 · post on"}
  PASS  no page errors

=== SUMMARY ===
9/9 checks passed
```

La fila `shots leave along the nose` también quedó en verde en esta corrida; la salvedad del brief permits either green or that single expected red. No falló ninguna otra fila.

- Preview server: `npx vite preview --port 4173` levantado en background, apuntando explícitamente a `http://localhost:4173/?capture=1`. Verificado que el puerto 4173 estaba libre antes de iniciar y que quedó cerrado al terminar.

## Assumptions
- none

## Blockers / remaining risks
- none
