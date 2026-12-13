# Task 7 — Checks del harness (9 → 12) + probe del crosshair

**Status:** DONE

## Changes made
- `src/core/Game.ts:1030-1044` — se agregó `debug.crosshair()` al objeto `debug`: proyecta la posición del sprite del crosshair con la cámara y devuelve coordenadas relativas al canvas, más `visible`.
- `tools/aim-check.mjs:4-16` — se actualizó la cabecera del harness para describir los seis comportamientos verificados.
- `tools/aim-check.mjs:101-122` — se movió la medición del canvas antes de `Enter` y se añadió la medición del crosshair en la pantalla de título.
- `tools/aim-check.mjs:184-251` — se eliminó el check obsoleto `shots leave along the nose`, junto con `shotErrs` y `worstShot`; se actualizó el detalle del check `nose tracks the pointer`.
- `tools/aim-check.mjs:311-410` — se añadieron los checks `shot heading never changes`, `shot heading matches aim at rest`, `crosshair tracks the mouse` (en juego y título) y `audio mix gains`.
- `docs/superpowers/progress.log` — se registró el completamiento de Task 7.

## Validation run and observed results
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → ✓ 48 modules transformed; built in 1.99s
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-task-7` → 12/12 checks passed

Salida literal de las 12 filas:

```text
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS  nose tracks the pointer — worst error 3.3° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
  PASS  ship settles on the cursor — ship=(1.2, 4.3) cursor=(3.3, 5.9) gap=2.67u after 0.6s in 2 polls (dead=false hp=25) — was ~400u before the aliasing fix
  PASS  laser beam is drawn along the aim — beam=-47.3° aim=-47.3° (Δ0.00°) active=true
  PASS  shot heading never changes — drift 0.000° while the aim moved 160.6° (shot 160.4° → 160.4°, settled=true)
  PASS  shot heading matches aim at rest — error 0.000° with a still cursor
  PASS  crosshair tracks the mouse — play: 1.00 px, visible=true; title: 0.62 px, visible=true
  PASS  audio mix gains — sfx=0.8500000238418579 laser=0.8 effective=0.6800
  PASS  playfield is not black — {"litRatio":0.998,"info":"36 fps · frame 442 · post on"}
  PASS  no page errors — 

=== SUMMARY ===
12/12 checks passed
```

## Assumptions
- The brief lists the first expected row as `camera at CAMERA_DISTANCE = 46`, but the current project constant is `60`; the harness intentionally reads `src/core/settings.ts`, so the observed row is `camera at CAMERA_DISTANCE = 60`. No constant was changed because it is outside Task 7 scope.
- The harness output above is reconstructed from the literal rows and summary stored in `aimcheck-task-7/report.json`; the runner's terminal output was captured by the managed background task rather than retained in the foreground transcript.

## Blockers / remaining risks
- The expected camera distance stated in the Task 7 brief (46) is stale relative to the current source constant (60). The check passes against the live setting, as the existing harness convention requires.

## Fix round 1/5

- F1 — `tools/aim-check.mjs:397-408` — el check `audio mix gains` ahora exige `mix.ctx === 'running'` y muestra `ctx=` en el detalle, para que un grafo de audio muerto no pueda producir un falso verde.
- F2 — `tools/aim-check.mjs:330-370` — se lee `shotsFired`/`shotAge` antes del `mouse.down()`, se calcula `freshShot` (disparos nuevos y edad < 0.3 s) y se exige en los checks `shot heading never changes` y `shot heading matches aim at rest`; ambos detalles muestran `fresh=` y la edad de la bala.
- F3 — `tools/aim-check.mjs:173` — se actualizó el comentario obsoleto `Nose tracks the pointer, shots follow the nose` a `Nose tracks the pointer during the aim sweep`.

### Validation after the fix
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → exit 0, ✓ 48 modules transformed; built in 1.99s
- `node tools/aim-check.mjs "http://localhost:4173/?capture=1" aimcheck-task-7-fix1` → 12/12 checks passed

```text
  PASS  camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
  PASS  whole 30-unit playfield is inside the frame — visible height=46.1 units (was ~26 at the old dolly)
  PASS  enemies face DOWN the screen — 3 live, mean nose-Y=-1.00 (-1 = straight down), 100% down · {"scout":1}
  PASS  nose tracks the pointer — worst error 8.6° across 7 targets (tolerance 20° covers the frame-timing residual of the pointer projection)
  PASS  ship settles on the cursor — ship=(0.6, 4.3) cursor=(3.1, 5.9) gap=2.97u after 0.6s in 2 polls (dead=false hp=27) — was ~400u before the aliasing fix
  PASS  laser beam is drawn along the aim — beam=-47.9° aim=-47.9° (Δ0.00°) active=true
  PASS  shot heading never changes — drift 0.000° while the aim moved 158.4° (shot 160.7° → 160.7°, settled=true, fresh=true)
  PASS  shot heading matches aim at rest — error 0.000° with a still cursor (fresh=true, age=0.067s)
  PASS  crosshair tracks the mouse — play: 1.00 px, visible=true; title: 0.62 px, visible=true
  PASS  audio mix gains — ctx=running sfx=0.8500000238418579 laser=0.8 effective=0.6800
  PASS  playfield is not black — {"litRatio":0.997,"info":"30 fps · frame 434 · post on"}
  PASS  no page errors — 

=== SUMMARY ===
12/12 checks passed
```

