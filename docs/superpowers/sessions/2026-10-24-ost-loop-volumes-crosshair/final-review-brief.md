# Revisión final de rama — plan "OST loop + audio mix + puntería instantánea"

**Repo:** `F:\AI\MM\void-hunter-3d` (Three.js + TypeScript + Vite, Windows/PowerShell).
**No hay repo git**: el historial vive en el ledger y en los reportes por task.

## Qué leer

1. **Los requisitos**
   - Spec: `F:\AI\MM\void-hunter-3d\docs\superpowers\specs\2026-10-24-ost-loop-volumes-crosshair-design.md`
   - Plan: `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-24-ost-loop-volumes-crosshair.md`
   - El ledger: `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\progress.md`
     — **leé las secciones "Pre-flight scan" y todos los bloques "minor (deferred)" y
     "parked"**. Son tu lista de triage.
2. **El código actual** (no hay diff: leé los archivos del repo)
   - `src/audio/TrackPlayer.ts` — reescrito (loop de 24 s + fades)
   - `src/audio/Synth.ts` — selección de source, bus de SFX, escala del laser
   - `src/sim/World.ts` — aim instantáneo (snap), sin homing en las balas
   - `src/core/settings.ts` — se borró `PLAYER_AIM_LERP_PER_S`
   - `src/core/Input.ts` — `pointerleave` + `onBlur` limpian `pointer.active`
   - `src/core/Game.ts` — cursor oculto, crosshair 3D, probes de debug
   - `src/render/Crosshair.ts` — **nuevo**: el reticle
   - `src/render/FieldRenderer.ts` — posee el crosshair
   - `src/ui/hud.css` — la clase `vh-cursor-hidden`
   - `tools/aim-check.mjs` — 9 → 12 checks
   - `README.md` — documentación
3. **Los reportes por task** (mismo directorio del ledger): `task-1-report.md` …
   `task-8-report.md`.

## Qué se pidió al usuario (el contrato)

1. Un **loop de 24 s** de la primera canción como OST de título / victoria /
   game-over, en vez de los patrones sintetizados.
2. **SFX −15%** y **laser de click derecho −35% en total**.
3. La nariz de la nave siempre apunta al mouse; el cursor del SO se oculta mientras
   el puntero está en la página y aparece una **mira espacial roja**; los disparos
   apuntan al mouse sin latencia.
4. **Los disparos nunca cambian de rumbo.**

## Global constraints

- `CAMERA_DISTANCE = 60`, `CAMERA_FOV = 42` — sin cambios.
- `SFX_BUS_GAIN = 0.85`, `LASER_GAIN_SCALE = 0.8` → efectivo del laser `0.68`.
- Loop de menú de 24 s exactos, fade de costura de 30 ms.
- El deadzone del aim (`PLAYER_AIM_DEADZONE`, 0.875 u) **se mantiene**.
- El crosshair es visible en **todas** las fases mientras el puntero esté sobre la
  página.
- Las balas del jugador no corrigen su rumbo; el **misil del jugador** (`M`,
  `b.style === 4`) sí homea, por diseño.
- Cero dependencias nuevas, cero assets binarios nuevos (la textura de la mira es
  procedural), sin refactors fuera de scope.

## Qué hay que hacer

1. **Cumplimiento del contrato**: ¿las cuatro cosas que pidió el usuario están
   implementadas de verdad, en el código y no sólo en los reportes? Leé el código, no
   te fíes del reporte.
2. **Triaje de los menores diferidos**: el ledger lista los "minor (deferred)" y los
   "parked". Para **cada** uno, decidí y decilo explícitamente:
   - **FALTA** (hay que arreglarlo antes de mergear) — por qué importa;
   - **OK, se difiere** — y por qué.
   Un punto conocido y relevante: el menor de la Task 1 ("el `GainNode` huérfano en el
   `catch` de `startIfReady()`") deja incompleto el fix F1 de esa task: decidilo.
3. **Defectos nuevos** que ninguna task vio: leé el diff conceptual completo (las 12
   tasks) y buscá regresiones, interacciones rotas entre tareas, y contradicciones
   entre el código y el contrato de arriba. Enfocate en:
   - el camino de **fallback** de audio (pista rota → synth; ¿queda alguna ruta sin
     música?);
   - la **interacción** entre la pausa, el bus muteado y la pista que sigue corriendo;
   - el **ciclo de vida** de la pista (start/stop/fade/reemplazo de source);
   - el **deadzone** y el snap del aim (¿hay alguna condición en la que la nave
     gire sola?);
   - el **proyecto del puntero** y la matriz de la cámara (¿el reticle puede quedar
     desfasado en algún frame?).
4. **Calidad general**: coherencia con el estilo del proyecto (comentarios en inglés
   explicando el *por qué*), `noUnusedLocals`, recursos de Web Audio liberados, y que
   los harnesses midan lo que dicen medir.

## Cómo contestar

- **Veredicto de contrato**: APROBADO | RECHAZADO, con las 4 cosas evaluadas una por
  una.
- **Triaje del ledger**: una línea por menor/parked con FALTA u OK + razón.
- **Defectos nuevos**: Crítico / Importante / Menor, con archivo:línea, qué está mal,
  por qué importa y el fix en una frase.
- **Veredicto final**: APROBADO PARA MERGEAR | HAY QUE ARREGLAR COSAS.

**No edites ningún archivo.** Esto es una revisión: reportá, no arregles.
**No corras tests ni escribas scripts**: las tasks ya trajeron su evidencia de
ejecución y los números están en los reportes.
