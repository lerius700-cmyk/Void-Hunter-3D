# docs/superpowers — el historial del proyecto

Este proyecto **es un repo git** (GitHub: `lerius700-cmyk/Void-Hunter-3D`, rama
`main`), así que **esta carpeta sigue siendo el registro**: qué se decidió,
por qué, y con qué evidencia. Cada plan deja un *ledger* con sus decisiones, sus
desvíos aceptados y su deuda declarada. El commit de git guarda el diff; esto
cuenta la historia.

## Índice

### Planes ejecutados

| Plan | Qué hizo | Ledger |
|---|---|---|
| `2026-10-06-ship-camera-refresh` | cámara, casco V-tail, paleta y la auditoría de bugs que destapó el "no tiene fondo" | [`sessions/2026-10-06-ship-camera-refresh/`](sessions/2026-10-06-ship-camera-refresh/progress.md) |
| `2026-10-24-ost-loop-volumes-crosshair` | OST de 24 s en los menús, bus de SFX −15%, laser −35%, aim instantáneo, disparos con rumbo fijo, cursor del SO oculto, mira 3D roja | [`sessions/2026-10-24-ost-loop-volumes-crosshair/`](sessions/2026-10-24-ost-loop-volumes-crosshair/progress.md) |
| `2026-10-25-pause-volume-controls` | pantalla de pausa con tres volúmenes (música / efectos / master) persistidos | [`sessions/2026-10-25-pause-volume-controls/`](sessions/2026-10-25-pause-volume-controls/progress.md) |
| `gstack-review-2026-10-26` | revisión pre-landing (gstack): 12 auto-fixes + las 4 decisiones del usuario | [`sessions/gstack-review-2026-10-26/`](sessions/gstack-review-2026-10-26/progress.md) |
| `2026-10-27-optimizacion-e-higiene` | la poda de `artifacts/` (737 MB → 25 MiB), la regla del master del OST y la medición del `hideRest` | [`sessions/2026-10-27-optimizacion-e-higiene/`](sessions/2026-10-27-optimizacion-e-higiene/progress.md) |

### Specs

| Spec | Plan que la implementa |
|---|---|
| [`specs/2026-10-06-ship-camera-refresh-design.md`](specs/2026-10-06-ship-camera-refresh-design.md) | `plans/2026-10-06-ship-camera-refresh.md` |
| [`specs/2026-10-24-ost-loop-volumes-crosshair-design.md`](specs/2026-10-24-ost-loop-volumes-crosshair-design.md) | `plans/2026-10-24-ost-loop-volumes-crosshair.md` |
| [`specs/2026-10-25-pause-volume-controls-design.md`](specs/2026-10-25-pause-volume-controls-design.md) | `plans/2026-10-25-pause-volume-controls.md` |
| [`specs/2026-10-27-optimizacion-e-higiene-design.md`](specs/2026-10-27-optimizacion-e-higiene-design.md) | `plans/2026-10-27-optimizacion-e-higiene.md` |

### Prompts

| Prompt | Para qué |
|---|---|
| [`prompts/2026-10-27-optimizacion-e-higiene-prompt.md`](prompts/2026-10-27-optimizacion-e-higiene-prompt.md) | el prompt de 8 dimensiones (°°°° Ultimate) que produce el spec de optimización e higiene |

### Audits

| Auditoría | Qué encontró |
|---|---|
| [`../audit/2026-10-26-sf-sm-audit.md`](../audit/2026-10-26-sf-sm-audit.md) | el proyecto no tenía estructura SF/SM (2/12 · 3/13) → reparada el mismo día |

### El log

`progress.log` es **append-only**: una línea por tarea, con timestamp. Es el índice
rápido de "qué se hizo, en orden".

---

## Cómo se lee esto

1. **¿Qué se decidió y por qué?** → el `progress.md` del plan (sección por sección:
   qué se pidió, qué se desvió y con qué fundamento, qué quedó pendiente).
2. **¿Qué código salió?** → el spec (`specs/`) y el plan (`plans/`) del mismo nombre.
3. **¿Y la evidencia?** → `artifacts/` (las capturas y los `report.json` de las
   corridas) y la sección de validación del ledger.

> Los briefs, los paquetes de revisión y los reportes por task que las tools
> generaron quedaron junto al ledger de cada plan, en `sessions/<plan>/`.
