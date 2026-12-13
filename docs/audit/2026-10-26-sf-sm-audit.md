# 📊 AUDITORÍA SF+SM — void-hunter-3d

**Fecha:** 2026-10-26 · **Modo:** audit-only (no se modificó ningún archivo del proyecto)
**Perfil detectado:** **Full** — el proyecto tiene procesos locales propios (el preview
server en 4173, los harnesses de Playwright) que pueden estar UP/DOWN y cuya caída cambia
decisiones ✓ (criterio de `SYSTEM_FOLDER_CLINIC v3.2 §15.1`).
**Schema target:** `.synapse` 2.2.0 (canónico; acepta 2.1.0 legacy).

> **Alcance real de esta auditoría.** El motor `scripts/audit_sf_sm.py` **no está
> instalado** en este perfil (el skill `sf-sm-doctor` está presente sólo como `SKILL.md`,
> sin `scripts/` ni `references/`), así que los 13 checks se evaluaron **a mano** contra
> la lista que el propio SKILL.md resume. Los checks que dependen del detalle fino de
> `references/checklist.md` quedan marcados como *no evaluables*.

---

## Resultado

| Sistema | Estado | Score |
|---|---|---|
| System Folder v3.2 | 🔴 | **2/12** |
| Synapse Method v2.2 | 🔴 | **3/13** |

El proyecto **no tiene estructura SF+SM**: no hay `CLAUDE.md`, no hay `CONTEXT.md`, no
hay `.synapse`, no hay Token Budget. No es un Compliance bajo: es un proyecto que
funciona con su propio esquema (README + `docs/superpowers/` + ledgers por plan) y que
nunca fue migrado.

### Después de la remediación (2026-10-26, con el OK del usuario)

| Sistema | Antes | Después | Estado |
|---|---|---|---|
| System Folder v3.2 | 2/12 | **9/12** | ⚠️ |
| Synapse Method v2.2 | 3/13 | **9/13** | ⚠️ |

**Lo que se armó:**

- `CLAUDE.md` — el mapa L1 (edificio, las piezas que hay que conocer antes de tocar nada,
  cómo se trabaja, las 9 reglas que no se negocian) + el marcador `**Perfil SF/SM:** Full`.
- `CONTEXT.md` — el switch (qué archivo mirar según qué quieras cambiar), las tres reglas
  que más se rompen, el mapa de silos y el bloque "Última sesión".
- `.synapse` — el estado de sesión legible por máquina, schema 2.2.0 canónico.
- `docs/superpowers/sessions/<plan>/` — el historial durable (los ledgers, los briefs y
  los reportes por plan), fuera de la carpeta de scratch gitignoreada.
- `docs/superpowers/README.md` — el índice de la documentación (el check 13 de SM).
- La raíz limpia: 79 directorios de artefactos y 34 logs movidos a `artifacts/`, y
  303,7 MB de duplicados del OST fuera del proyecto (a la papelera del sistema).

**Lo que sigue sin cumplir (y por qué):** el Token Budget L/S/R y el bloque
`STATUS:GENERATED` no se armaron: el proyecto no tiene un `generate-status.sh` que
calcule las métricas, y escribirlas a mano está prohibido en perfil Full (sería un
`STATUS:GENERATED` falso). Los Truth Anchors tampoco aplican: el proyecto no tiene
bridges runtime con health check más allá del preview server.

---

## System Folder v3.2 — 12 checks

| # | Check | | Nota |
|---|---|---|---|
| 1 | Tree Integrity | 🔴 | La raíz tiene **74 directorios de artefactos** (`aimcheck-*`, `playtest-*`, `*-out`) y **34 logs `.txt` sueltos**. El mapa del proyecto es ilegible. Los 74 sí están en `.gitignore`, pero `.gitignore` no es un mapa. |
| 2 | Silo mapping | 🟡 | Los silos **existen de facto** (`src/audio`, `src/core`, `src/render`, `src/sim`, `src/ui`, `tools`, `docs`) pero no están declarados en ningún lado: nadie nuevo sabe qué es un silo acá. |
| 3 | `CLAUDE.md` — "Mapa del Edificio" | 🔴 | **No existe.** No hay ningún punto de entrada L1: una sesión nueva no tiene por dónde arrancar. |
| 4 | `CONTEXT.md` raíz — switch/Aduana | 🔴 | **No existe.** |
| 5 | `CONTEXT.md` por silo | 🔴 | No existe, y no hay equivalente: el ledger por plan cumple una función parecida, pero vive en `.superpowers/`, que es gitignored → **no sobrevive a un `git clean`**. |
| 6 | Token Budget — presencia | 🔴 | No existe. |
| 7 | Token Budget — formato L/S/R | 🔴 | No existe. |
| 8 | Truth Anchors verificables | ➖ | N/A: el proyecto no tiene bridges runtime (ni puertos ni procesos con health check más allá del preview). |
| 9 | `.synapse` por silo | 🔴 | No existe. |
| 10 | `.synapse` schema 2.2.0 | ➖ | No aplica (no hay `.synapse`). |
| 11 | Bloque `STATUS:GENERATED` (Full) | 🔴 | No hay `CLAUDE.md` donde ir. |
| 12 | Métricas no editadas a mano (Full) | ➖ | No aplica (no hay tabla de métricas). |

## Synapse Method v2.2 — 13 checks

| # | Check | | Nota |
|---|---|---|---|
| 1 | `.synapse` raíz (estado) | 🔴 | No existe. |
| 2 | `.synapse` schema 2.2.0 canónico | ➖ | No aplica. |
| 3 | `short_term_memory.current_objective` | 🔴 | No hay estado de sesión legible por máquina. |
| 4 | `short_term_memory.last_successful_action` | 🔴 | Ídem. |
| 5 | `short_term_memory.critical_blockers` | 🔴 | Ídem. |
| 6 | `last_verification_utc` | 🔴 | Ídem. |
| 7 | `system_status` | 🔴 | Ídem. |
| 8 | `active_bridges` | ➖ | N/A (sin bridges). |
| 9 | "Última sesión" en `CONTEXT.md` | 🔴 | No hay `CONTEXT.md`. |
| 10 | Propiedad de escritura (sólo `synapse-compact` escribe `short_term_memory`) | ➖ | No aplica todavía. |
| 11 | Admisión de 3 preguntas | 🔴 | No hay admisión: no hay un punto donde un agente declare qué hace. |
| 12 | Perfil declarado | 🔴 | El marcador `**Perfil SF/SM:**` no está en ningún `CLAUDE.md` (no existe). |
| 13 | Índices de documentos actualizados | 🟡 | `docs/superpowers/` **no tiene índice**: los 3 specs y los 3 plans están sueltos, sin un README que los liste. |

---

## Findings por severidad

### 🔴 Crítico — el agente no puede continuar sin contexto

1. **No hay L1.** Sin `CLAUDE.md` ni `CONTEXT.md`, una sesión nueva tiene que reconstruir
   el mapa del proyecto desde cero: qué es el juego, dónde está el mix de audio, cómo se
   verifica, qué reglas valen (LF, sin git, borrado bloqueado, `?capture=1`).
2. **El registro vive en `.superpowers/`, que está gitignored.** Los ledgers por plan, los
   briefs y los reportes —todo el historial de decisiones— están en una carpeta que un
   `git clean -fdx` borra. En este proyecto (sin repo git) no hay backup: **el
   historial de por qué se decidió cada cosa es frágil**.
3. **La raíz es ilegible.** 74 directorios de artefactos + 34 logs la enturban; el
   `.gitignore` los cubre, pero un humano (o un agente) que abre la carpeta ve ruido.

### 🟡 Medio — el agente se desinforma

4. **Los artefactos de verificación están dispersos.** Cada corrida escribe su propio
   directorio (`aimcheck-<plan>-<n>`), así que la evidencia de "qué se verificó y cuándo"
   está repartida en ~74 carpetas sin índice.
5. **`.superpowers/trash/` pesa 303,7 MB**: las conversiones intermedias del OST (WAV
   69 MB, FLAC 72 MB, MP3 14 MB, Opus 6,5 MB) y ~40 scripts de debug. El WAV maestro
   vive en `OST/` ✓, así que el trash es duplicado puro.
6. **No hay índice de la documentación.** `docs/superpowers/` tiene 3 specs + 3 plans +
   `progress.log` ✓ bien nombrados y fechados ✓, pero nada los indexa.

### 🟢 Bajo — cosmético

7. Los `*.txt` sueltos en la raíz (34) son la salida de los harnesses redirected a
   archivo; deberían vivir con su corrida.

---

## Lo que YA está bien (y conviene_NO tocar)

- `docs/superpowers/specs/` + `plans/`: **nombres fechados y descriptivos** ✓ — es
  exactamente el patrón de nombres que SF premia ✓.
- `docs/superpowers/progress.log`: registro append-only con timestamp ✓ — el
  "última sesión" de facto ✓.
- Los ledgers por plan (`.superpowers/sdd/<plan>/progress.md`): registran decisiones,
  desvíos aceptados y deuda declarada con más detalle del que cualquier `.synapse`
  tendría ✓✓.
- El `README.md` en español, completo y al día ✓.
- Los checks del harness como **gate**: 16 checks numéricos que se leen solos ✓ — es la
  mejor forma de "Truth Anchor" que tiene este proyecto, y ya funciona ✓.

---

## Próximos pasos (propuesta de remediación — *no ejecutada*)

1. **`CLAUDE.md`** (L1): el mapa del edificio — qué es el juego, la pila, cómo se
   construye y se verifica, y las **reglas que no se negocian** (LF, sin repo git,
   borrado bloqueado, PowerShell only, el puerto 4173, `?capture=1`, la gate de 16
   checks).
2. **`CONTEXT.md`** (switch): el enrutamiento entre silos + la sección "Última sesión"
   (que es el `progress.log` en forma legible).
3. **`.synapse`** (schema 2.2.0): el estado de sesión legible por máquina, escrito por
   `synapse-compact` ✓ (que es lo que el usuario pidió con "Deep-synapse").
4. **Mover el historial durable fuera de `.superpowers/`**: los ledgers y los reportes a
   `docs/superpowers/sessions/<plan>/` ✓ (versionable y fuera del gitignore de scratch),
   dejando `.superpowers/` como puro scratch.
5. **Limpiar la raíz**: los 74 directorios de artefactos y los 34 `.txt` a
   `.superpowers/artifacts/` (o a un único `artifacts/` versionable), y vaciar el
   `.superpowers/trash/` de las conversiones del OST (el master ya está en `OST/`).
6. **Índice de `docs/superpowers/`**: un README que liste los 3 specs y los 3 plans con
   una línea de qué cambió en cada uno ✓ (el check 13 de SM).

> Los puntos 1-3 son **archivos nuevos**: la skill es explícita en no crearlos sin que
> el usuario lo pida. Los puntos 4-6 tocan el árbol del proyecto → son "acciones
> visibles" → también requieren OK explícito.
