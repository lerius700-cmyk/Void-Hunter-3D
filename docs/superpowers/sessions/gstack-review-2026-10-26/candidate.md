# Candidato de revisión — gstack-review (adaptado, sin repo git)

**Repo:** `F:\AI\MM\void-hunter-3d` — Three.js + TypeScript + Vite, shmup vertical 3D.
**Windows + PowerShell only.** Sin repo git: el "diff" es el conjunto de archivos de los
dos planes, reconstruido desde los ledgers.

## Qué se revisó (el candidato)

Dos planes ejecutados con subagent-driven development, cada uno con revisión por task y
revisión final de rama:

1. `docs/superpowers/plans/2026-10-24-ost-loop-volumes-crosshair.md`
   (OST de 24 s en los menús, bus de SFX −15%, laser −35%, aim instantáneo, disparos
   con rumbo fijo, cursor del SO oculto, mira 3D roja, harness 9 → 12 checks)
2. `docs/superpowers/plans/2026-10-25-pause-volume-controls.md`
   (pantalla de pausa con 3 volúmenes: MÚSICA / EFECTOS / MASTER, persistidos en
   `localStorage`; harness 12 → 15 checks)

### Archivos del candidato

| Archivo | Qué cambió |
|---|---|
| `src/audio/TrackPlayer.ts` | **nuevo** (~300 líneas): la OST grabada, 2 buffers (completo + loop de 24 s), fades, callbacks `onFailure`/`onStart` |
| `src/audio/Synth.ts` | 3 niveles de volumen, `bgmBusGain`/`masterGain`, underlay del synth, selección de source por modo |
| `src/core/Game.ts` | cursor por fase (`FLYING_PHASES`), mira 3D, cableado de volúmenes + `localStorage`, probes de debug |
| `src/core/Input.ts` | `pointerleave` + `onBlur` limpian `pointer.active`; NDC clampeado a [-1,1] |
| `src/core/settings.ts` | se borró `PLAYER_AIM_LERP_PER_S` |
| `src/sim/World.ts` | aim instantáneo (snap), se borró el homing de las balas del jugador |
| `src/render/Crosshair.ts` | **nuevo** (~96 líneas): el reticle rojo (sprite + textura procedural) |
| `src/render/FieldRenderer.ts` | posee el crosshair + `setCrosshair()` |
| `src/ui/Hud.ts` | las 3 filas de volumen en la pausa + `setVolumes()` |
| `src/ui/hudTypes.ts` | `VolumeKey` + `HudActions.adjustVolume()` |
| `src/ui/hud.css` | estilos de las filas + el media query de ventana baja |
| `tools/aim-check.mjs` | 9 → 15 checks; es **la gate** del proyecto |
| `README.md`, `vite.config.ts`, `src/assets.d.ts`, `.gitignore` | doc y comentarios |

### Lo que NO cambió (fuera del candidato)

`src/fx/`, `src/render/geometry/`, `src/sim/formations.ts`, `src/sim/paths.ts`,
`src/ui/hudTypes.ts` (salvo el tipo nuevo), `OST/`, `package.json`.

## Las "gates" de este proyecto

**No hay CI ni tests unitarios: la gate es el harness de Playwright.**
`tools/aim-check.mjs` (15 checks) y `tools/playtest.mjs` (0 errores / 0 warnings).

Los checks del aim-check, con su tolerancia:

| # | Check | Tolerancia |
|---|---|---|
| 1 | `camera at CAMERA_DISTANCE = 60` | exacto |
| 2 | `whole 30-unit playfield is inside the frame` | `visH > 30` |
| 3 | `enemies face DOWN the screen` | — |
| 4 | `nose tracks the pointer` | 20° |
| 5 | `ship settles on the cursor` | 3.5 u |
| 6 | `laser beam is drawn along the aim` | 1° |
| 7 | `shot heading never changes` | 0.5° |
| 8 | `shot heading matches aim at rest` | 1° |
| 9 | `crosshair tracks the mouse` | 3 px |
| 10 | `audio mix and the OST track` | 1e-6 |
| 11 | `the pause screen has three volume controls` | exacto |
| 12 | `the audio buses run at the levels the player set` | 0.01 |
| 13 | `the volume mix survives a reload` | 1e-6 |
| 14 | `playfield is not black` | `litRatio > 0.05` |
| 15 | `no page errors` | 0 |

## Contexto que ya está verificado (no hace falta repetirlo)

- aim-check **15/15** en 4 corridas seguidas (3 × `http://` + 1 × `file://`).
- playtest **0 errores / 0 warnings**.
- `npx tsc --noEmit` y `npx vite build` limpios.
- El mix por default es **bit a bit** el del baseline: bus de música 0.9, bus de efectos
  0.85, master 0.8, laser `0.65/0.85` → 0.65.
- `void-hunter-3d.html` = 9 516 443 bytes, autocontenido (1 `<script>`, 0 externos).

## Ledgers (el historial de decisiones, en lugar del `git log`)

- `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\progress.md`
- `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-25-pause-volume-controls\progress.md`

Contienen: qué se decidió y por qué, los desvíos aceptados, los menores diferidos y las
deuda declarada.
