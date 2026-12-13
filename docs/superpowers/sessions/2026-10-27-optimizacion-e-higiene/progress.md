# SDD ledger — plan: F:\AI\MM\void-hunter-3d\docs\superpowers\plans\2026-10-27-optimizacion-e-higiene.md

> No hay repo git en este proyecto: los "commits" son líneas en `docs/superpowers/progress.log`.

Workspace: `docs/superpowers/sessions/2026-10-27-optimizacion-e-higiene/`
Contexto compartido: `brief-00-common.md`
Spec: `docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md`
Prompt que lo produjo: `docs/superpowers/prompts/2026-10-27-optimizacion-e-higiene-prompt.md`

## Pre-flight scan (controller, antes de la Task 1)

- Los 3 puntos del spec tienen una tarea que los implementa ✓ (§2 → Task 1, §3 → Task 2,
  §4 → Task 3 ✓) y ninguno toca `src/` ✓.
- Las cifras del spec son **medidas**, no estimadas ✓: 851 PNG = 736,9 MB · 70 JSON =
  0,24 MB · el `hideRest` = 6,7 µs/frame = 0,08% del frame a 120 FPS ✓.
- Los defaults de los dos harnesses escribían en la raíz (`'aimcheck-out'` /
  `'playtest-out'`) ✓ → por eso las reglas `aimcheck-*/` y `playtest-*/` del
  `.gitignore` **no** son obsoletas (se quedan como red de seguridad ✓) y el plan las
  conserva ✓.
- El plan se ejecuta en **dos implementadores** (Tasks 1+2 = el tooling ✓; Task 3 = las
  reglas y la doc ✓) en vez de tres: las dos primeras comparten el mismo ciclo de
  prueba (el harness) y la tercera es documentación ✓. Cada implementador tiene su
  revisión ✓.

## Task 1+2: El benchmark del `hideRest` y la política de retención

**Status: fix round 1 en curso**

- Implementador: worker (Tasks 1+2 en un solo dispatch ✓ — comparten el ciclo de
  prueba: el harness ✓).
- Archivos: `tools/bench-hiderest.mjs` (nuevo), `tools/prune-artifacts.mjs` (nuevo),
  `tools/aim-check.mjs` (1 línea), `tools/playtest.mjs` (1 línea).
- **El benchmark mide 6,4-6,8 µs/frame** (0,08% del frame a 120 FPS ✓) → confirma la
  decisión del spec: el `hideRest` **no** se optimiza ✓.
- La poda bajó `artifacts/` de **737,3 MB a 64,68 MB** ✓ con los **70 `report.json`
  intactos** ✓ · tsc y build limpios ✓ · aim-check **20/20** ✓ · playtest **0/0** ✓.

### Fix round 1 (F1 + F2) — aplicada

- **F1** — la excepción "sin `report.json`" acotada a **24 h** ✓ → las 8 carpetas
  manuales viejas (30,0 MB ✓) se podan ✓.
- **F2** — el top-N **por tipo** ✓ → el playtest conserva sus PNG ✓ (el top-N global se
  los negaba ✓).
- Resultado: **34,72 MiB** con los 72 `report.json` intactos ✓ · tsc y build limpios ✓ ·
  aim-check **20/20** ✓ · playtest **0/0** ✓.

### Fix round 2 (F3 + F4) + Task 3 — en curso

Dos pendientes que el implementante reportó ✓, adjudicados:

- **F3 — la tensión F2 ↔ el número del spec.** Los 50 MB se derivaron de "3 corridas ×
  ~15 MB" (3 **en total** ✓) pero F2 conserva 3 **por tipo** ✓ → el piso real era
  ~61 MB ✓. La promesa que el spec hace **siempre** ✓ ("la última corrida de **cada**
  tipo" ✓) es la que manda ✓ → `KEEP_RUNS = 1` ✓ → el piso baja a ~25 MB ✓ y el objetivo
  de < 50 MB se cumple **en régimen** ✓ (no sólo en el instante de la medición ✓).
- **F4 — el flake de la gate.** `shot n/a` / `fresh=false` 1 de 2 corridas ✗: bajo
  saturación, el press de 120 ms no alcanza a que el juego procese el disparo ✗ →
  `debug.aim()` devuelve `shotDeg = null` ✗. **No se toca ninguna tolerancia** ✗: se
  **pola** hasta que la bala exista ✓ (`waitUntilChanged` ✓ ya está en el harness ✓).
  Es un flake **pre-existente** (viene del plan del 2026-10-24 ✓) y el fix no toca
  `src/` ✓ → no puede haber regresión ✓.
- **Task 3** — `.gitignore` (la regla de `OST/*.wav` ✓), `CLAUDE.md` (la política + la
  regla 10 ✓), `README.md` (las dos notas ✓) y el **spec** (el número del objetivo,
  que quedó viejo con F3 ✓).

---

## Fix round 3 (F5-F10) + revisión final de rama

La revisión final dio **calidad APROBADA** y spec RECHAZADO por drift documental + 1
desviación de comportamiento. El riesgo de borrado del script es **bajo** (borra sólo
`.png` dentro de `artifacts/`, nunca un `report.json`, nunca un directorio, nunca fuera
de `artifacts/`, y el dry-run es el default).

| # | Hallazgo | Fix |
|---|---|---|
| F5 | los scripts de npm pasaban `aimcheck-out`/`playtest-out` (la raíz) | apuntan a `artifacts/` |
| F6 | la clasificación metía las carpetas manuales en el cubo aimcheck y **robaban el slot** | clasificación explícita `aimcheck*`/`playtest*`; el resto sin slot |
| F7 | el spec seguía con las reglas viejas (§3 dos lugares, §7 uno) y su §5 con cifras que no coincidían con el diff | spec reescrito con las reglas reales |
| F8 | el poll de la gate esperaba *cualquier* bala | espera la **nueva** (`shotsFired > before.shotsFired`) |
| F9 | `stat(p)` sin try/catch (carrera readdir→stat) | el archivo que desapareció se saltea |
| F10 | la ventana de "en curso" de 10 min permitía una corrida trabada | 60 min |

**Verificación:** `npm run aimcheck` **20/20** (raíz limpia) · `npm run playtest` **0/0**
· **tres corridas seguidas de 20/20** · dry-run 0 bytes · prune medido **24,69 MiB** con
los **80 `report.json` intactos** · benchmark **6,7 µs/frame** · tsc y build limpios ·
preview cerrado · `src/` sin tocar.

---

## Estado final del plan

**Status: COMPLETO**

- 3 tasks + 3 rondas de fix (F1-F10) + revisión final de rama.
- **Punto 1 (la poda):** `artifacts/` pasó de **737,3 MB a 24,69 MiB** con los 80
  `report.json` intactos (la evidencia numérica de todas las corridas). El pico
  transitorio post-sesión es ~80 MB (la ventana de 60 min protege las corridas
  recientes): el disco no crece, es una sierra entre 25 y 80 MB.
- **Punto 2 (el master del OST):** `.gitignore` con `OST/*.wav` → los 99,4 MB del master
  quedan fuera del repo; el `.opus` de 6,27 MB sigue versionado (el build lo inlinea).
- **Punto 3 (el `hideRest`):** **no se optimiza**, y queda escrito con la medición
  (6,7-7,3 µs/frame = 0,08% del frame a 120 FPS) en el spec, en
  `tools/bench-hiderest.mjs` (herramienta permanente) y en el FMEA.
- La gate: **20/20** en tres corridas seguidas; `npm run aimcheck` 20/20; `npm run
  playtest` 0/0; `src/` sin tocar; cero dependencias nuevas.
- El flake de la gate (la bala que no llegaba a tiempo bajo saturación) quedó cerrado:
  el check pola por `shotsFired` en vez de asumir que la bala existe.

## Fix wave round 4 (1 línea) — cerrada

La re-revisión del round 3 dio **TODOS RESUELTOS** (6/6 ✓) con las tolerancias intactas
✓. Quedó un residuo bajo: el poll desreferenciaba `before.shotsFired` sin guarda ✗ → si
la sonda desapareciera, el harness tiraba un TypeError ✗ y se perdía el `report.json` ✗.
Fix: `!!before &&` ✓ (una línea ✓).

**Verificación:** aim-check **20/20 en dos corridas** ✓ · tsc y build limpios ✓ ·
`artifacts/` = **35,29 MiB** con los **82 `report.json` intactos** ✓ · raíz limpia ✓ ·
preview cerrado ✓ · sin concerns abiertos ✓.

## El cierre del loop

El prompt de 8 dimensiones (°°°° Ultimate) produjo el spec ✓ → el spec produjo el plan
de 3 tasks ✓ → las tasks se ejecutaron con subagente + revisión por task ✓ → la revisión
final de rama sacó 4 Importantes + 4 Menores ✓ → 4 rondas de fix ✓ → cada ronda con su
re-revisión ✓. **Ningún hallazgo Crítico o Importante quedó abierto** ✓.

El proyecto quedó con: la gate de 20 checks en verde y determinista ✓ · `src/` sin tocar
en esta wave ✓ · cero dependencias nuevas ✓ · el historial durable en
`docs/superpowers/sessions/` ✓ · la estructura SF/SM (CLAUDE.md + CONTEXT.md + .synapse)
✓ · y `artifacts/` con 35 MiB en vez de 737 MB ✓.
