# Revisión final de rama — plan "Pantalla de pausa con control de volumen"

**Repo:** `F:\AI\MM\void-hunter-3d` (Three.js + TypeScript + Vite, Windows/PowerShell).
**No hay repo git**: el historial vive en el ledger y en los reportes por task.

## Qué leer

1. **Los requisitos**
   - Spec: `F:\AI\MM\void-hunter-3d\docs\superpowers\specs\2026-10-25-pause-volume-controls-design.md`
   - Plan: `F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-25-pause-volume-controls.md`
   - El ledger: `F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-25-pause-volume-controls\progress.md`
     — leé el "Pre-flight scan" y **todos los bloques "minor (deferred)" y "desviación"**.
     Son tu lista de triage.
2. **El código actual** (no hay diff: leé los archivos del repo)
   - `src/audio/Synth.ts` — los tres niveles de volumen y los buses
   - `src/ui/hudTypes.ts`, `src/ui/Hud.ts`, `src/ui/hud.css` — las filas de la pantalla
   - `src/core/Game.ts` — el cableado y el localStorage
   - `tools/aim-check.mjs` — el check nuevo
   - `README.md` y el spec
3. **Los reportes por task** (mismo directorio del ledger): `task-1-report.md` …
   `task-4-report.md`.

## Qué se pidió al usuario (el contrato)

1. Una **pantalla de pausa** con control de volumen para **tres valores**: volumen de la
   música, volumen de los efectos de sonido, y el master de ambos.
2. Los defaults son el mix actual (música 90%, efectos 85%, master 80%): abrir el juego
   no cambia una sola cosa.
3. Los valores se guardan y sobreviven a un reload.

## Global constraints

- `SFX_BUS_GAIN`/`BGM_BUS_GAIN`/`DEFAULT_VOLUME` ya no son constantes vivas: los
  defaults son `DEFAULT_MUSIC_VOLUME = 0.9`, `DEFAULT_SFX_VOLUME = 0.85`,
  `DEFAULT_MASTER_VOLUME = 0.8`.
- `LASER_GAIN_SCALE = 0.65 / DEFAULT_SFX_VOLUME` — **congelado contra el default**, nunca
  contra el valor vivo: si siguiera al slider, el laser se atenuaría dos veces.
- El mute (`Ctrl+M` / botón SOUND) sigue mandando sobre el master:
  `master.gain = muted ? 0 : masterVolume`.
- En pausa el bus de música está a 0 (es el fade de pausa): un cambio de MÚSICA se oye al
  reanudar.
- Cero dependencias nuevas, cero assets binarios nuevos, sin refactors fuera de scope.
- `npx tsc --noEmit` y `npx vite build` limpios.

## Qué hay que hacer

1. **Cumplimiento del contrato**: ¿las tres cosas que pidió el usuario están
   implementadas de verdad, en el código y no sólo en los reportes?
2. **Triaje de cada "minor (deferred)" y cada desviación** del ledger: para cada uno,
   decidí y decilo explícitamente: **FALTA** (hay que arreglarlo antes de mergear) o
   **OK, se difiere** — y por qué.
3. **Defectos nuevos** que ninguna task vio. Enfocate en:
   - la **ruta del audio**: ¿el mix por default sigue sonando exactamente igual? ¿El
     clamp del bus de música al 0% realmente silencia? ¿El master al 0% y el mute se
     comportan distinto?
   - el **ciclo de vida**: ¿los valores restaurados se aplican antes de que exista el
     grafo? ¿Qué pasa si el `localStorage` está corrupto?
   - la **interacción con la pausa**: ¿el repintado de las filas puede pelearse con el
     `pause()` idempotente?
   - el **harness**: ¿el check nuevo puede dar falso verde?
   - la **persistencia**: ¿el error de float se acumula o queda acotado?
4. **Calidad general**: coherencia con el estilo del proyecto (comentarios en inglés
   explicando el *por qué*), `noUnusedLocals`, y que el HUD no rompa el foco ni los
   clicks del resto de la interfaz.

## Cómo contestar

- **Veredicto de contrato**: APROBADO | RECHAZADO, con las 3 cosas evaluadas una por una.
- **Triaje del ledger**: una línea por minor/desviación con FALTA u OK + razón.
- **Defectos nuevos**: Crítico / Importante / Menor, con archivo:línea, qué está mal, por
  qué importa y el fix en una frase.
- **Veredicto final**: APROBADO PARA MERGEAR | HAY QUE ARREGLAR COSAS.

**No edites ningún archivo.** Esto es una revisión: reportá, no arregles.
**No corras tests ni escribas scripts**: las tasks ya trajeron su evidencia de ejecución
y los números están en los reportes y en los `report.json` de los harnesses.
