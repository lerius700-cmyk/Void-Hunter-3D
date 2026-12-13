# Brief 00 — Contexto compartido (leer ANTES de cualquier task brief)

Plan: `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-24-ost-loop-volumes-crosshair.md`
Spec: `F:\AI\MM\void-hunter-3d\docs\superpowers\specs\2026-10-24-ost-loop-volumes-crosshair-design.md`

Este archivo es el contexto que ningún brief de task puede saber por sí solo. Léelo primero.

## Qué es el proyecto

`void-hunter-3d` — un shmup vertical 3D en Three.js + TypeScript + Vite, en `F:\AI\MM\void-hunter-3d`.

- Stack: Three.js r160, Web Audio API, Vite 5, TypeScript 5.6, Playwright (harnesses propios).
- Código y comentarios en **inglés**. El README en **español**. Respondé en español.
- **Sin dependencias nuevas**, sin assets nuevos (la textura de la mira es procedural), sin refactors.
- Capas: `src/sim/` = reglas puras (World), `src/render/` = dibujo (FieldRenderer, geometry/), `src/core/` = orquestación (Game, Input, settings), `src/audio/` = Synth + TrackPlayer, `src/ui/` = HUD.

## Global Constraints del plan (vinculan TODAS las tasks)

- `CAMERA_DISTANCE = 60`, `CAMERA_FOV = 42` — sin cambios.
- `SFX_BUS_GAIN = 0.85` (−15%). `LASER_GAIN_SCALE = 0.8` (extra −20% en la voz del laser).
  Efectivo del laser: `0.85 × 0.8 = 0.68` (−35%).
- Loop de menú: **24 s** exactos. Fade de costura: **30 ms** (`SEAM_FADE_S = 0.03`).
- El deadzone del aim **se mantiene** en `PLAYER_AIM_DEADZONE` (0.875 u).
- Las balas del jugador **nunca** cambian de rumbo. La misil enemiga (`b.style === 4`) sigue homeando.
- La mira aparece **en todas las fases** (incluido el título) mientras el puntero esté dentro de la página.
- Cada task termina con `npx tsc --noEmit` y `npx vite build` en 0 errores, y con su aim-check en verde.

## Entorno: Windows + PowerShell ONLY

- **Nada de bash.** Prohibidos: `&&`, `||`, `ls -la`, `head`, `tail`, `grep`, `wc`, `sed -i`, `cat`, `rm`, `mkdir -p`.
- Usá: `;` para encadenar, `Get-ChildItem`, `Select-Object -First/-Last`, `Select-String`, `Test-Path`, `New-Item`, `Move-Item`, `Copy-Item`.
- En PowerShell los patrones de regex van en **comillas simples**: `Select-String -Pattern 'foo'`.
- No uses `powershell -Command` para envolver comandos: el shell ya es PowerShell.
- Para scripts de una línea con varias sentencias: `cmd1; cmd2` o `cmd1 | Out-File -Encoding utf8 -FilePath x.txt`.

## Entorno: NO hay repo git

- **No corras `git`** para commitear: no existe. El "commit" de cada task es:
  ```powershell
  Add-Content -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task N <descripcion> complete, $(Get-Date -Format s)"
  ```
- `Add-Content` con `-Encoding UTF8` si el contenido tiene acentos.
- No hay diffs de git: el reporte de cada task describe los cambios archivo por archivo.

## Entorno: borrar archivos está BLOQUEADO

`Remove-Item` está rechazado por la política de seguridad local. Para "borrar" un archivo temporal:

```powershell
New-Item -ItemType Directory -Force -Path 'F:\AI\MM\void-hunter-3d\.superpowers\trash' | Out-Null
Move-Item -Path '.\tools\tmp-algo.mjs' -Destination 'F:\AI\MM\void-hunter-3d\.superpowers\trash\_trash_tmp-algo.mjs' -Force
```

`.superpowers/` ya está en `.gitignore`. Los `tools/tmp-*.mjs` que dejes también están ignorados.

## Entorno: fin de línea

- **LF (Unix)** en: `src/core/Game.ts`, `src/core/settings.ts`, `src/sim/World.ts`, `src/render/geometry/Hulls.ts`, `src/fx/ExplosionSprites.ts`, `src/audio/TrackPlayer.ts`, `src/audio/Synth.ts`, `src/core/Input.ts`, `src/render/FieldRenderer.ts`.
- **CRLF** en: `src/fx/Debris.ts`.
- Al reescribir un archivo entero, preservá el fin de línea que ya tenía (LF salvo `Debris.ts`).
- **No uses** `Get-Content | ... | Set-Content` para modificar archivos: sin `-Encoding UTF8` corrompe los acentos en silencio (CP936/ANSI). Usá las tools `read`/`write`/`edit`, o un script Python con `encoding='utf-8'`.

## Entorno: servidor de preview

- Puerto **4173** es el esperado. Antes de arrancar, comprobá si está libre:
  ```powershell
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',4173); $c.Close(); 'IN USE' } catch { 'free' }
  ```
  (El usuario tiene otro proyecto —"Tierras de Ceniza"— en 4173 a veces; si está ocupado usá **4174**.)
- Arrancá el preview en **background**:
  ```powershell
  Set-Location 'F:\AI\MM\void-hunter-3d'
  npx vite preview --port 4173
  ```
  Si lo dejás bloqueando, el harness no puede correr en paralelo. Usá el modo background del shell para el server y foreground para el harness.
- **Pasá la URL explícita al harness** (`http://localhost:4174/?capture=1`), nunca dependas del default.

## Entorno: Playwright

- Los harnesses **deben** usar `tools/browser.mjs` (`launchChromium`), **nunca** `chromium.launch` directo: la revisión pineada de Playwright (1243) puede no estar en la caché local (hay 1234 y 1248).
- `tools/browser.mjs` ya resuelve el fallback扫描 de `%LOCALAPPDATA%\ms-playwright`.
- Flags del harness: `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox --no-sandbox --mute-audio`.
- El harness es software-rendered: corre a ~la mitad de tiempo real. Los waits fijos miden el rasterizador, no el juego. Preferí **poll con presupuesto** cuando el tiempo importe.

## Comandos de verificación

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit          # debe salir con 0 errores y sin output
npx vite build            # debe salir con 0 errores
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-<task>
node tools/playtest.mjs http://localhost:<PUERTO>/?capture=1 playtest-<task>
npm run single            # genera dist/void-hunter-3d.html -> void-hunter-3d.html
npm run verify            # single-file autocontenido
```

## Contrato de reporte (obligatorio)

Escribí el reporte COMPLETO en el archivo de reporte que te indique el dispatch
(p. ej. `.../task-1-report.md`), con esta estructura:

```md
# Task N — <título>

**Status:** DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED

## Changes made
- `src/...:línea` — qué cambió (archivo por archivo, con números de línea).

## Validation run and observed results
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → ✓ N modules transformed
- `node tools/aim-check.mjs ...` → 9/9 checks passed
  (pegá la salida literal relevante)

## Assumptions
- <o "none">

## Blockers / remaining risks
- <o "none">
```

**En el chat devolvé SOLO**: status, un resumen de una línea de los tests, y los concerns.
No pegues el reporte completo en el chat — vive en el archivo de reporte.

## Reglas de implementación

- Antes de editar, **leé** el archivo (la tool `read`) — no edites a ciegas.
- `npx tsc --noEmit` tiene `noUnusedLocals` y `noUnusedParameters` ON: un import o
  variable sin usar **rompe** el build.
- No toques archivos fuera del scope de tu task. Si encontrás un bug en otro archivo,
  **reportalo** en "Blockers / remaining risks" — no lo arregles.
- No agregues dependencias, ni scripts de test nuevos, ni assets.
- Comentá el código con el *por qué*, en inglés, como el resto del proyecto.
