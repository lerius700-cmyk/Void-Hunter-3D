# Tasks 1 y 2 — Optimización e higiene de `void-hunter-3d`

**Status:** DONE_WITH_CONCERNS

El trabajo pedido está completo y verificado (el benchmark corre, el dry-run no borra
nada, la poda real conserva los 70 `report.json`, `tsc`/`build` limpios, aim-check
20/20, playtest 0/0, progreso registrado). **El único concern**: el peso final de
`artifacts/` quedó en **64,68 MB**, no por debajo de los 50 MB del objetivo, porque
el 46,7% del peso restante son 9 carpetas **sin `report.json`** que la política literal
del brief manda conservar. El detalle está en "Blockers / remaining risks" con las tres
salidas posibles — **ninguna aplicada**, porque todas salen del scope de la task.

---

## Changes made

### Task 1 — el benchmark del `hideRest`

- `tools/bench-hiderest.mjs` — **nuevo** (65 líneas, LF). El código va **literal**
  del brief: replica el patrón exacto de `hideRest` de
  `src/render/FieldRenderer.ts:649-652` (`makeScale(0,0,0)` una vez +
  `setMatrixAt` por instancia) sobre dos `THREE.InstancedMesh` reales de 400 y 700
  instancias, 5.000 iteraciones. Imprime 4 líneas: µs/frame, presupuesto a 120 FPS,
  peso en % del frame y ms de CPU por segundo. Importa `three` desde
  `node_modules` (`node_modules/three/package.json` declara `"exports"` con
  `./build/three.module.js` → resuelve en Node ESM sin tocar nada).
  **No se tocó `src/`** ✗ — el punto 3 del spec queda documentado, no implementado ✓.

- `docs/superpowers/progress.log` — +1 línea:
  `task 1 hideRest benchmark tool complete, 2026-10-26T21:53:19`

### Task 2 — la política de retención de `artifacts/`

- `tools/prune-artifacts.mjs` — **nuevo** (128 líneas, LF). El código va **literal**
  del brief. Las tres reglas de seguridad quedan implementadas tal cual:
  1. **dry-run por defecto** — sin `--apply` no borra nada (`if (apply) await rm(...)`).
  2. **nunca toca una corrida en curso** — `young = now - r.newest < minAge` con
     `MIN_AGE_MIN = 10`; una corrida con archivos de menos de 10 min se salta.
  3. **nunca borra un `report.json`** — sólo se recorren `r.pngs` (filtro `.png`);
     además una corrida **sin** `report.json` se conserva entera y se reporta
     ("corrida fallida, se conserva"), y una corrida **sin** PNG no se toca.
     `KEEP_RUNS = 3` conserva los PNG de las 3 corridas más recientes por mtime.

- `tools/aim-check.mjs:32` — 1 línea:
  `-const OUT = process.argv[3] ?? 'aimcheck-out';`
  `+const OUT = process.argv[3] ?? 'artifacts/aimcheck-out';`
  Verificado antes de tocar: los dos harnesses resuelven el directorio con
  `mkdir(OUT, { recursive: true })` (`aim-check.mjs:117`, `playtest.mjs:40`) →
  el default nuevo crea `artifacts/aimcheck-out` aunque `artifacts/` no exista ✓.

- `tools/playtest.mjs:19` — 1 línea:
  `-const OUT = process.argv[3] ?? 'playtest-out';`
  `+const OUT = process.argv[3] ?? 'artifacts/playtest-out';`

- `docs/superpowers/progress.log` — +1 línea:
  `task 2 artifacts retention policy complete, 2026-10-26T21:53:19`

**Fuera de scope, no tocado:** `src/`, `.gitignore`, `CLAUDE.md`, `README.md`
(eso es la Task 3), `package.json` (cero dependencias nuevas), `void-hunter-3d.html`.

---

## Validation run and observed results

### 1. El benchmark corre y da la cifra de este equipo

```powershell
node tools/bench-hiderest.mjs
```

```
hideRest(400)+hideRest(700): 6.8 us/frame
presupuesto a 120 FPS:      8333 us/frame
peso:                       0.082 % del frame
a 120 FPS son 0.82 ms de CPU por segundo
```

Tres corridas seguidas: **6.4 / 6.6 / 6.8 µs/frame** — dentro del ±20% que admite el
brief y pegado al **6,7 µs/frame** del spec. **No está en el orden de magnitud
>100 µs/frame**, así que la conclusión del spec (§2: "no se optimiza") queda
confirmada en esta máquina: estacionar 1.100 instancias cuesta **0,08%** del frame
a 120 FPS. El ancla del punto 3 es reproducible por cualquiera.

### 2. El dry-run no borra nada

```powershell
node tools/prune-artifacts.mjs
```

```
corridas: 79 · se conservan 3 con PNG · a podar: 782 PNG (677.0 MB)
  conserva pause-capture-out (sin report.json — corrida fallida, se conserva)
  conserva thin-hull-out (sin report.json — corrida fallida, se conserva)
  conserva homing-out (sin report.json — corrida fallida, se conserva)
  conserva bigger-laser-out (sin report.json — corrida fallida, se conserva)
  conserva arwing-out (sin report.json — corrida fallida, se conserva)
  conserva vtail-out (sin report.json — corrida fallida, se conserva)
  conserva thin-out (sin report.json — corrida fallida, se conserva)
  conserva bump-out (sin report.json — corrida fallida, se conserva)
  conserva boom-out (sin report.json — corrida fallida, se conserva)
dry-run: no se borró nada (usá --apply)
```

Peso de `artifacts/` **antes y después del dry-run**:

```
ANTES bytes: 773035305
DESPUES bytes: 773035305
cambio: 0
```

→ **0 bytes borrados** ✓ (dry-run por defecto).

### 3. La poda real

```powershell
node tools/prune-artifacts.mjs --apply
```

```
corridas: 79 · se conservan 3 con PNG · a podar: 782 PNG (677.0 MB)
  conserva pause-capture-out (sin report.json — corrida fallida, se conserva)
  ... (9 carpetas sin report.json, todas conservadas)
borrados 677.0 MB
```

| Medición | Antes | Después del `--apply` |
|---|---|---|
| `artifacts/` total | 773.035.305 B (737,3 MB) | **63.146.418 B (60,22 MB)** |
| `report.json` | 70 | **70** ✓ (ninguno borrado) |
| PNG | 851 | 69 |

→ los 70 `report.json` intactos ✓, y ninguna corrida sin `report.json` tocada ✓.

### 4. La gate sigue verde (después de la poda)

```powershell
npx tsc --noEmit        # exit 0, sin output
npx vite build          # ✓ 48 modules transformed, built in 1.75s, exit 0
```

Preview: `npx vite preview --port 4173` (4173 estaba libre), URL explícita con
`?capture=1` ✓.

```powershell
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-post-poda
```

→ **20/20 checks passed**, 0 errores de página. El `report.json` de la corrida
(`artifacts/aimcheck-post-poda/report.json`) lista los 20 checks en `PASS`:

```
PASS   camera at CAMERA_DISTANCE = 60 — camZ=60.00 fov=42
PASS   whole 30-unit playfield is inside the frame — visible height=46.1 units
PASS   enemies face DOWN the screen — 3 live, mean nose-Y=-1.00, 100% down
PASS   nose tracks the pointer — worst error 4.9° across 7 targets
PASS   ship settles on the cursor — gap=3.38u after 0.6s in 2 polls
PASS   laser beam is drawn along the aim — beam=-46.4° aim=-46.4° (Δ0.00°)
PASS   shot heading never changes — drift 0.000° while the aim moved 161.8°
PASS   shot heading matches aim at rest — error 0.000° with a still cursor
PASS   crosshair tracks the mouse — play: 1.00 px, visible=true, painted=1304px
PASS   audio mix and the OST track — sfx=0.85 laser=0.7647 effective=0.65
PASS   the pause screen has three volume controls — buttons=6
PASS   the audio buses run at the levels the player set — bgm=0.95 sfx=0.90 master=0.85
PASS   playfield is not black — {"litRatio":0.443}
PASS   no page errors
PASS   the volume mix survives a reload — reloaded=true
PASS   no page errors after the reload
PASS   a corrupt persisted mix falls back to the defaults — 0.9/0.85/0.8
PASS   losing focus or leaving the window ends pointer control
PASS   the pointer clamps to the canvas edge — x=-1.7 y=450.0 (canvas 506x900)
PASS   the aim snaps instead of easing — residual 0.03°
TOTAL: 20/20 passed
```

```powershell
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-post-poda
```

→ **0 errores, 0 warnings** ✓. El `report.json` de la corrida confirma:
`errors: 0`, `warnings: 0`, canvas 506x900 con WebGL 2.0, `fatal: false`,
fase final `BOSS_FIGHT`, `litPixelRatio: 0.999`, 280 partículas en el pico.

### 5. La poda es segura con una corrida en curso (verificado en vivo)

Después de la gate se corrió un segundo `--apply` (la corrida recién terminada
tenía menos de 10 min):

```
corridas: 81 · se conservan 3 con PNG · a podar: 20 PNG (19.8 MB)
  conserva playtest-post-poda (en curso, < 10 min)
  conserva aimcheck-post-poda (en curso, < 10 min)
  ...
borrados 19.8 MB
```

→ las dos corridas de la gate fueron **protegidas por la regla de los 10 minutos** ✓,
y los PNG viejos que ya no estaban en el top-3 se podaron ✓.

Estado final de `artifacts/`:

```
FINAL: bytes=67820246 (64.68 MB) report.json=72
```

(`report.json` = 70 previos + 2 de la gate de esta sesión → **72, todos intactos** ✓.)

### 6. Progreso registrado

```
task 1 hideRest benchmark tool complete, 2026-10-26T21:53:19
task 2 artifacts retention policy complete, 2026-10-26T21:53:19
```

### 7. Fin de línea

`tools/bench-hiderest.mjs`, `tools/prune-artifacts.mjs`, `tools/aim-check.mjs` y
`tools/playtest.mjs`: **CRLF = 0** en los cuatro (LF) ✓, como exige la regla 4 del
`CLAUDE.md`.

---

## Assumptions

- **`artifacts/` era el directorio de trabajo esperado de los harnesses**: los dos
  harnesses ya usaban `path.join(OUT, ...)` + `mkdir(OUT, {recursive:true})`, así que
  el default relativo `artifacts/…` resuelve contra el cwd del proyecto ✓. Si alguien
  corre el harness desde otro cwd, el output cae en `<cwd>/artifacts/` — es el
  comportamiento que ya tenía con `aimcheck-out` / `playtest-out`, sólo cambia el
  prefijo ✓.
- **La URL del preview es `http://localhost:4173/?capture=1`**: 4173 estaba libre
  (4174 también), y el `?capture=1` está en la URL explícita que se le pasó a los dos
  harnesses ✓ (obligatorio para que exista la sonda `window.voidHunter`).
- **El segundo `--apply` (tras la gate) es parte del trabajo**: el brief ordena
  dry-run → apply → gate, y la gate escribe ~25 MB nuevos en `artifacts/`. Sin ese
  segundo apply el directorio queda en 84,47 MB. El apply final sólo podó PNGs de
  corridas viejas con `report.json`; las 2 corridas de la gate quedaron protegidas
  por la regla de los 10 minutos ✓.
- **`npm run single` / `npm run verify` no se corrieron**: ninguna de las dos tools
  tocadas entra al bundle (son scripts de Node, no código de `src/`), así que el
  HTML autocontenido no cambia. No se regeneró para no tocar un artefacto de la raíz
  sin necesidad.
- **El mensaje de "corrida fallida, se conserva"** que imprime el script para las 9
  carpetas sin `report.json` es engañoso en este repo: esas carpetas no son corridas
  fallidas sino **capturas manuales** de sesiones viejas (3–25 oct, `boss-*-relief`,
  `laser-streaks`, `full-frame`, …). No se cambió el texto porque el código va
  literal del brief; queda como finding (abajo).

---

## Blockers / remaining risks

### 1. El peso final de `artifacts/` NO llegó al objetivo de 50 MB (64,68 MB)

Descomposición exacta de los 67.820.246 B que quedaron:

| Trozo | Bytes | % | Por qué está |
|---|---:|---:|---|
| 3 corridas conservadas (`playtest-post-poda`, `aimcheck-post-poda`, `aimcheck-final-single`) | 35.811.711 | 52,8% | `KEEP_RUNS = 3` (spec §3) |
| **9 carpetas sin `report.json`** | **31.652.199** | **46,7%** | **regla del brief: "sin report.json → se conserva"** |
| 35 archivos sueltos en la raíz de `artifacts/` | 110.778 | 0,2% | el script sólo mira directorios |
| 72 `report.json` | 259.843 | 0,4% | nunca se borran ✓ |

**Causa raíz**: el spec §3 calculó el objetivo como "3 corridas × ~15 MB + 0,24 MB de
JSON ≈ 45 MB", pero **no contempló las 9 carpetas sin `report.json`** (30,19 MB),
que ya existían cuando se escribió el spec. El objetivo de 50 MB es **inalcanzable
con la política literal** sobre este contenido: 35,81 MB (las 3 corridas) + 30,19 MB
(las 9 carpetas) = 66 MB **antes** de contar cualquier otra cosa.

**Salidas posibles — NINGUNA aplicada** (las tres salen del scope de la task y del
"si el prune encuentra un problema, reportalo y no lo arregles"):

| # | Opción | Resultado | Coste |
|---|---|---|---|
| A | Podar también los PNG de las 9 carpetas sin `report.json` | **≈ 34,6 MB** ✓ | contradice la regla del brief/spec §3 ("se conserva") y borra evidencia visual de sesiones viejas (el `report.json` sigue intacto) |
| B | `KEEP_RUNS = 3` → `1` | **≈ 45,6 MB** ✓ | contradice el spec §3 ("3 corridas más recientes") y la regla de conservar "la última corrida de **cada** tipo" |
| C | Mover las 9 carpetas fuera de `artifacts/` (p. ej. a `artifacts-manual/` o a `docs/superpowers/sessions/`) | **≈ 34,6 MB** ✓ sin borrar nada | cambia el layout del repo → es un cambio de archivos fuera de la lista de esta task (y `.gitignore` es Task 3) |

La que mejor satisface el objetivo **y** el criterio de "no borrar evidencia" es la **C**
(sacar de `artifacts/` lo que nunca fue un artefacto de la gate), pero es una decisión
del plan, no mía. **Queda a tu criterio.**

### 2. La política del brief no garantiza "la última corrida de cada tipo"

El spec §3 dice "se conservan los archivos de la última corrida de cada tipo
(`aimcheck-*` y `playtest-*`)". La implementación literal (`KEEP_RUNS = 3` por mtime)
**no** lo garantiza: en la corrida real las 3 más recientes fueron **tres `aimcheck-*`
y ningún `playtest-*`** (el `playtest-p2` quedó en el 4º lugar y fue podado). No es
un bug de seguridad — sólo que la garantía del spec es más fuerte que la del código.
Si se quiere la garantía literal del spec, la regla pasa a ser "1 por tipo", que
además resuelve el punto 1 (opción B).

### 3. Finding menor: el `report.json` de las corridas podadas queda sin PNG

Tras la poda, **69 de los 81 directorios** quedan con **sólo** `report.json` (los PNG
se fueron); sólo 12 conservan PNG (las 3 corridas del top-3 + las 9 carpetas manuales
sin `report.json`).
Eso es exactamente lo que dice el spec ("el ledger cita los `report.json`, no los
PNG") ✓, pero `artifacts/` sigue mostrando 81 directorios, la mayoría vacíos de
imágenes. No es un problema de peso (0,24 MB en total) — se reporta para que no
sorprenda en el próximo prune.

### 4. Riesgo residual del prune

- El script borra con `fs.rm` de verdad: **correrlo con `--apply` es irreversible**
  para los PNG de las corridas viejas. Mitigaciones ya implementadas y verificadas:
  dry-run por defecto ✓, ventana de 10 minutos ✓, `report.json` intocables ✓,
  corridas sin `report.json` conservadas ✓.
- El `artifacts/` no está en `.gitignore` (eso es la Task 3 según el plan), así que
  si el repo se versiona, los 64,68 MB de PNG siguen siendo un problema de peso del
  repo, no sólo del disco. **No lo toqué** — está fuera de scope ✗.

### 5. Nada más pendiente

- `src/` sin tocar ✓ (el punto 3 del spec queda documentado, no implementado ✓).
- Cero dependencias nuevas ✓, cero assets binarios nuevos ✓.
- El servidor `vite preview` se cerró al terminar ✓.

---

## Fix round 1 — la poda: dos reglas que el spec no cumplió

**Status:** DONE_WITH_CONCERNS

Las dos reglas que el spec prometió y la implementación no cumplió están implementadas
y **verificadas por su efecto observable** ✓. El objetivo de peso se alcanza en el
punto de medición del fix ✓ (34,72 MiB), pero el **piso en régimen** de la política
adjudicada (top-3 **por tipo**) con las corridas frescas de la gate encima es
**59,41 MiB** — el detalle y el por qué están en "Concern" más abajo.

### Changes made (fix round 1)

**Único archivo tocado: `tools/prune-artifacts.mjs`** ✓ (el resto de los hallazgos
del reporte original no se tocan ✓: el texto de "corrida fallida" se corrige con el
wording de F1 ✓, y `artifacts/` en el `.gitignore` es Task 3 ✗).

- `tools/prune-artifacts.mjs:45-49` — **F1**: constante nueva junto a `MIN_AGE_MIN`:
  ```js
  /** A run without a report.json is evidence of a failure — but only while it
   *  is recent. The old manual-capture folders in here are from finished
   *  sessions: their ledgers already summarised them. */
  const NO_REPORT_MAX_AGE_H = 24;
  ```
- `tools/prune-artifacts.mjs:74-77` — **F2**: el conteo del top-N pasa a ser por
  tipo:
  ```js
  const kept = [];
  // The newest N runs PER TYPE: the aim-check runs and the playtest runs are
  // different evidence (numeric vs. visual) and either one can be the most
  // recent one.
  const keptByType = new Map();
  ```
- `tools/prune-artifacts.mjs:88-97` — **F2**: la condición del top-N:
  ```js
  const type = r.name.startsWith('playtest') ? 'playtest' : 'aimcheck';
  const keptOfType = keptByType.get(type) ?? 0;
  if (keptOfType < KEEP_RUNS) {
    keptByType.set(type, keptOfType + 1);
    kept.push(r.name);
    if (young) skipped.push(`${r.name} (en curso, < ${MIN_AGE_MIN} min)`);
    continue;
  }
  ```
- `tools/prune-artifacts.mjs:100-112` — **F1**: la excepción "sin `report.json`"
  queda **acotada a 24 h**:
  ```js
  if (!r.hasReport) {
    const ageH = (now - r.newest) / 3_600_000;
    if (ageH > NO_REPORT_MAX_AGE_H) {
      for (const f of r.pngs) {
        pruneFiles += 1;
        pruneBytes += f.size;
        if (apply) await rm(f.path, { force: true });
      }
    } else {
      skipped.push(`${r.name} (sin report.json, corrida fallida reciente — se conserva)`);
    }
    continue;
  }
  ```

El `continue` de F1 queda **después** del bloque del top-N ✓ → las corridas recientes
sin `report.json` ya están protegidas por el top-3 por tipo ✓ → la regla nueva sólo
aplica a las viejas ✓. El bloque de "las 3 más recientes" (por tipo) conserva el
`if (young) skipped.push(...)` original ✓.

- `docs/superpowers/progress.log` — +1 línea (la convención de "commit" del proyecto):
  `fix round 1 prune retention rules (F1 24h no-report bound, F2 top-N per type) complete, <fecha>`

### Validation run and observed results (fix round 1)

**1. Dry-run: no borra nada** ✓ (dos veces: antes del apply y al final)

```
corridas: 81 · se conservan 4 con PNG · a podar: 35 PNG (30.0 MB)
  conserva playtest-post-poda (en curso, < 10 min)
  conserva aimcheck-post-poda (en curso, < 10 min)
  ...
dry-run: no se borró nada (usá --apply)
DESPUES: 67820246 bytes · cambio=0 · report.json=72
```

→ **0 bytes borrados** ✓, 72 `report.json` sin cambios ✓.

**2. El apply con las dos reglas nuevas** ✓

```
corridas: 81 · se conservan 4 con PNG · a podar: 35 PNG (30.0 MB)
borrados 30.0 MB
PESOS: bytes=36409983 (34.72 MiB) · objetivo 52.428.800 -> cumple: True · report.json=72
```

**Efecto observable de F1** ✓: las 8 carpetas manuales viejas (de 3 a 24 de oct) se
podaron (30,0 MB) y `pause-capture-out` **sobrevivió** — porque tiene ~23 h (el 25 de
oct 22:57), o sea que todavía cae **dentro** de la ventana de 24 h. Se confirma el
wording nuevo:

```
conserva pause-capture-out (sin report.json, corrida fallida reciente — se conserva)
```

→ en el próximo prune, cuando pase las 24 h, se podará sola ✓.

**Efecto observable de F2** ✓: `playtest-post-poda` (15,01 MB) **conservó sus PNG**
—justo lo que el top-N global le negaba— y la corrida `playtest-p2` (sin PNG) no
consume slot ✓.

| Medición | Antes del fix | Después del apply |
|---|---:|---:|
| `artifacts/` total | 67.820.246 B (64,68 MiB) | **36.409.983 B (34,72 MiB)** ✓ **< 52.428.800** |
| `report.json` | 72 | **72** ✓ (ninguno perdido) |
| PNG | 104 | 73 |

**3. La gate** (el script cambió, así que la gate se corre igual)

```powershell
npx tsc --noEmit        # exit 0, sin output
npx vite build          # ✓ 48 modules transformed, built in 1.80s, exit 0
```

Preview: `npx vite preview --port 4173`, URL explícita con `?capture=1` ✓.

```powershell
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-fix1
```

→ **20/20 checks passed**, 0 errores de página (`artifacts/aimcheck-fix1/report.json`).

```powershell
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-fix1
```

→ **0 errores, 0 warnings** ✓ (`boot.fatal: false`, `litPixelRatio: 0.999`,
fase final `BOSS_FIGHT`).

**4. El prune final (después de las corridas de verificación, como pide el fix)**

```
corridas: 77 · se conservan 5 con PNG · a podar: 10 PNG (9.9 MB)
  conserva playtest-fix1 (en curso, < 10 min)
  conserva aimcheck-fix1 (en curso, < 10 min)
  conserva aimcheck-fix1-flake (en curso, < 10 min)
borrados 9.9 MB
FINAL: bytes=62296954 (59.41 MiB) · report.json=75
```

→ 75 `report.json` (72 + los 3 de esta ronda) **todos intactos** ✓.

### Concern del fix round 1

**El objetivo de "< 50 MB" se cumple en el punto de medición del fix (34,72 MiB),
pero el piso en régimen de la política adjudicada es 59,41 MiB** — y eso ya no es un
defecto del script: es una **tensión entre F2 y el número del spec**.

Descomposición del estado final (62.296.954 B):

| Trozo | Bytes | Por qué está |
|---|---:|---|
| 3 corridas `aimcheck-*` (top-3 por tipo) | 31.233.020 | `KEEP_RUNS = 3` por tipo |
| 2 corridas `playtest-*` (los 2 que tienen PNG) | 30.461.067 | `KEEP_RUNS = 3` por tipo (sólo hay 2 con PNG) |
| `pause-capture-out` (23 h old, dentro de la ventana de 24 h) | 240.268 | F1 la conserva hasta que pase las 24 h |
| 35 archivos sueltos en la raíz + 75 `report.json` | ~366.000 | nunca se borran ✓ |

La aritmética: **3 aimcheck × 10,4 MB + 2 playtest × 15,0 MB = 61,2 MB** antes de
contar nada más. El spec §3 derivó los 50 MB de "3 corridas × ~15 MB" — es decir,
**3 corridas en total**, no 3 **por tipo**. F2 (que el plan adjudicó) duplica los PNG
retenidos: las corridas de playtest pesan **15,0 MB** cada una (21 archivos: 20 PNG
+ `report.json`), no 10,4 MB como las de aim-check.

**Opciones para un "< 50 MB" estable en régimen — NINGUNA aplicada** (fuera del fix
adjudicado, que fijó `KEEP_RUNS = 3` por tipo):

| # | Opción | Estado final | Coste |
|---|---|---:|---|
| A | `KEEP_RUNS = 3` → **2** (por tipo) | ≈ 51,6 MB (¡apenas!) | casi no baja: 2 playtest × 15 MB = 30 MB siguen |
| B | `KEEP_RUNS = 2` para `playtest-*` y `3` para `aimcheck-*` (constante por tipo) | **≈ 47,0 MB** ✓ | el único que baja de verdad; contradice "KEEP_RUNS = 3" del fix |
| C | `KEEP_RUNS = 1` por tipo | ≈ 26,2 MB ✓ | contradice el spec §3 y deja una sola corrida por tipo |
| D | Recalibrar el objetivo del spec a **~65 MB** (el piso real de la política) | 59,41 MiB ✓ | el spec se actualiza, el código no |

**El precio de esta ronda**: los PNG de las 9 carpetas manuales (30,19 MB) se fueron
—su sesión ya estaba cerrada y su ledger ya la resume, según la adjudicación de F1—,
pero el árbol **vuelve a pasar los 50 MB** en cuanto la gate corre sus dos
corridas (25,9 MB), porque la política las conserva por ser las más recientes de su
tipo. En régimen, `artifacts/` queda en **~59–62 MB**, no en ~35 MB.

### Otros puntos del fix round 1

- **Un check del aim-check fue flaky una vez de dos**: la primera corrida
  (`artifacts/aimcheck-fix1-flake/`, conservada como evidencia) dio **18/20** con
  `shot heading never changes` y `shot heading matches aim at rest` en `FAIL`:
  ```
  FAIL  shot heading never changes — drift n/a while the aim moved 161.7° (shot n/a, settled=true, fresh=false)
  FAIL  shot heading matches aim at rest — error n/a with a still cursor (fresh=false, age=n/a, ...)
  ```
  La causa es de timing del harness, no del juego: `debug.aim()` devuelve
  `shotDeg = null` cuando **no hay ninguna bala aliada en vuelo**
  (`src/core/Game.ts:1215-1222`), y bajo carga el press de 120 ms + el muestreo a
  30 ms no llegó a registrar la bala. La **segunda corrida dio 20/20** ✓ y la tercera
  (playtest) 0/0 ✓. **No se tocó ni la tolerancia ni el settle** (fuera de scope):
  el fix no toca `src/` en absoluto, así que no puede haber regresión — la corrida
  verde es la que quedó como `artifacts/aimcheck-fix1/` (canónico) y la flake quedó
  como `artifacts/aimcheck-fix1-flake/`.
- `src/` sigue sin tocarse ✓ · cero dependencias nuevas ✓ · el `vite preview` se
  cerró al terminar ✓.

---

## Fix round 2 + Task 3 — la política final, el flake de la gate y las reglas

**Status:** DONE

Las dos adjudicaciones están implementadas y verificadas ✓ y la Task 3 (las reglas y
la doc) está escrita ✓. **El objetivo de "< 50 MB" queda cumplido en régimen** ✓, no
sólo en el instante de la medición: el piso de `artifacts/` con la política final es
**~25,9 MiB** (1 `aimcheck-*` + 1 `playtest-*` + los JSON) ✓.

### Changes made (fix round 2 + Task 3)

#### F3 — la política pasa a "la última corrida de cada tipo"

- `tools/prune-artifacts.mjs:22-27` — `KEEP_RUNS` pasa de 3 a 1, con el criterio
  escrito:
  ```js
  /**
   * How many runs per type keep their screenshots. One: the LAST run of each
   * type is the current verifiable state, and the numeric history is in the
   * report.json files, which are never pruned.
   */
  const KEEP_RUNS = 1;
  ```
- `tools/prune-artifacts.mjs:7` — el encabezado del archivo: "the screenshots of the
  three most recent ones" → "the screenshots of the last run of each type" ✓.
- `tools/prune-artifacts.mjs:74-78` — el comentario del bloque de conservar:
  "The newest N runs PER TYPE" → "The **LAST** run of each type keeps its
  screenshots" ✓.

El resto de la política (F1: la excepción sin `report.json` acotada a 24 h; F2: el
top-N por tipo; la ventana de 10 min; el dry-run por defecto) queda **sin tocar** ✓.

#### F4 — el flake de la gate: esperar a que exista la bala

- `tools/aim-check.mjs:410-431` — en el bloque de los checks de rumbo, después de
  `await page.mouse.up();`:
  ```js
  // The shot has to have been processed by the game: under a saturated
  // renderer a fixed press can land between frames and the bullet does not
  // exist yet. Poll for it instead of assuming a duration is enough.
  await waitUntilChanged(
    async () => {
      const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
      return !!a && a.shotDeg !== null;
    },
    false,
    2000,
  );
  ```
  **No se tocó ninguna tolerancia ni el settle** ✓ — el arreglo es "no asumir que la
  bala existe después de un tiempo fijo" ✓. Reusa el `waitUntilChanged` que ya
  tenía el harness (`tools/aim-check.mjs:79-88`) ✓.

  *Micro-diferencia con el brief*: el brief escribe `return a && a.shotDeg !== null;`
  y yo puse `return !!a && a.shotDeg !== null;`. Motivo: `waitUntilChanged` compara
  con `!==`, y `null !== false` es `true` → la versión del brief cortaría el poll de
  inmediato si la sonda devolviera `null`. Con `!!a` el predicado es un booleano
  estricto ✓. El resto es literal ✓.

#### Task 3 — las reglas y la doc

- **T3a — `.gitignore`**: +4 líneas al final (literal ✓):
  ```gitignore
  # The OST master is a SOURCE, not a build input: it is regenerated with
  # `node tools/encode-ost.mjs`. The .opus next to it IS a build input (Vite
  # inlines it as a data: URI), so it stays versioned.
  OST/*.wav
  ```
- **T3b — `CLAUDE.md`**: en "### La gate", después del bloque de comandos, la nota de
  la política de retención (literal ✓); y en "## Las reglas (no negociables)", la
  **regla 10** (literal ✓):
  > **El master del OST no se versiona.** `OST/*.wav` (99,4 MB) es la fuente: se
  > regenera con `node tools/encode-ost.mjs`. El `breathe-rave.opus` de al lado **sí**
  > se versiona, porque el build lo inlinea como `data:` URI.
- **T3c — `README.md`**: en "## Tamaño", los dos párrafos (literal ✓) — la regla del
  master del OST y la de la poda de `artifacts/`.
- **T3d — el spec** `docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md`:
  - §3 "Criterio (número objetivo)" → el texto nuevo (conservar los PNG de la
    **última corrida de cada tipo**; ≈ 25 MB) ✓.
  - §1 "Veredicto por punto", fila 1 → `artifacts/` = 737 MB **→ ~25 MB** ✓.

- `docs/superpowers/progress.log` — +1 línea:
  `fix round 2 + task 3 (KEEP_RUNS=1, gate poll for the bullet, .gitignore/CLAUDE/README/spec) complete, <fecha>`

### Validation run and observed results (fix round 2 + Task 3)

**1. `tsc` y build** ✓

```powershell
npx tsc --noEmit        # exit 0, sin output
npx vite build          # ✓ built in 1.84s, exit 0
node --check tools/aim-check.mjs       # exit 0
node --check tools/prune-artifacts.mjs # exit 0
```

**2. El prune con la política final (F3)** ✓

```powershell
node tools/prune-artifacts.mjs        # dry-run
```

```
corridas: 77 · se conservan 2 con PNG · a podar: 40 PNG (34.2 MB)
  conserva playtest-fix1 (en curso, < 10 min)
  conserva aimcheck-fix1 (en curso, < 10 min)
cambio en dry-run: 0 bytes
```

→ **0 bytes borrados** ✓ (dry-run por defecto, segunda verificación).

```powershell
node tools/prune-artifacts.mjs --apply
```

```
corridas: 77 · se conservan 2 con PNG · a podar: 40 PNG (34.2 MB)
PESOS: bytes=26483219 (25.26 MiB) · <52.428.800: True · report.json=75
```

| Medición | Antes | Después |
|---|---:|---:|
| `artifacts/` total | 62.296.954 B (59,41 MiB) | **26.483.219 B (25,26 MiB)** ✓ **< 52.428.800** |
| `report.json` | 75 | **75** ✓ (ninguno perdido) |
| PNG | 104 | 33 |

**Efecto observable de F3** ✓: "se conservan **2** con PNG" — exactamente **1
`aimcheck-*` + 1 `playtest-*`**, la última de cada tipo ✓ (antes eran 5).

**3. El benchmark** ✓ (sin cambios, la cifra se sigue reproduciendo)

```
hideRest(400)+hideRest(700): 7.3 us/frame
presupuesto a 120 FPS:      8333 us/frame
peso:                       0.088 % del frame
a 120 FPS son 0.88 ms de CPU por segundo
```

→ 7,3 µs/frame (las corridas de esta sesión midieron 6,4–7,3 µs): dentro del ±20%
del spec ✓. El punto 3 del spec sigue sinImplementarse ✓.

**4. La gate: tres corridas seguidas de 20/20** ✓

Preview: `npx vite preview --port 4173`, URL explícita con `?capture=1` ✓.

| Corrida | Resultado | mtime del `report.json` |
|---|---|---|
| `artifacts/aimcheck-final` | **20/20** ✓ 0 errores de página | 22:14:02 |
| `artifacts/aimcheck-final-2` | **20/20** ✓ 0 errores de página | 22:15:18 |
| `artifacts/aimcheck-final-3` | **20/20** ✓ 0 errores de página | 22:16:14 |
| `artifacts/playtest-final` | **0 errores, 0 warnings** ✓ `fatal: false`, WebGL 2.0 | 22:17:09 |

Los 20 checks en verde en las tres corridas, incluidos los dos que fallaban por el
flake (**`shot heading never changes`** y **`shot heading matches aim at rest`**) ✓ —
con F4 el poll espera a que la bala exista y el check mide la bala real ✓.

**5. El prune final (después de las corridas de verificación)** ✓

```
corridas: 79 · se conservan 2 con PNG · a podar: 29 PNG (24.7 MB)
  conserva playtest-final (en curso, < 10 min)
  conserva aimcheck-final-3 (en curso, < 10 min)
  conserva aimcheck-final-2 (en curso, < 10 min)
FINAL: bytes=46695743 (44.53 MiB) · <52.428.800: True · report.json=77
```

→ **44,53 MiB < 50 MB** ✓ y 77 `report.json` **todos intactos** ✓. Los PNG de
`aimcheck-final` y `aimcheck-final-2` siguen ahí sólo porque la **ventana de 10
minutos** los protege (son la corrida en curso) ✓; cuando pasa la ventana, el
prune siguiente los poda y el árbol queda en el piso de la política.

**6. El piso en régimen, medido** ✓ (prune corrido a las 22:26, ya vencida la ventana
de 10 min de las corridas de la gate):

```
corridas: 79 · se conservan 2 con PNG · a podar: 20 PNG (20.8 MB)
PISO EN REGIMEN: bytes=25884732 (24.69 MiB) · <52.428.800: True · report.json=77
```

Quedaron **exactamente 3 carpetas con PNG** — la última de cada tipo + la carpeta
manual que sigue dentro de la ventana de 24 h de F1:

| Carpeta | Bytes |
|---|---:|
| `aimcheck-final-3` (la última `aimcheck-*`) | 10.412.956 |
| `playtest-final` (la última `playtest-*`) | 14.843.761 |
| `pause-capture-out` (dentro de la ventana de 24 h de F1) | 240.268 |
| 77 `report.json` + 35 archivos sueltos | ~387.000 |
| **Total** | **25.884.732 B (24,69 MiB)** ✓ **< 50 MB en régimen** |

Y el prune es **idempotente**: un dry-run posterior da "a podar: 0 PNG" ✓.

### El piso en régimen

Con la política final (F3 + F2 + F1) y las corridas frescas de la gate:

| Trozo | Bytes |
|---|---:|
| 1 `aimcheck-*` (la última) | ~10.413.000 |
| 1 `playtest-*` (la última) | ~14.844.000 |
| `pause-capture-out` (dentro de la ventana de 24 h de F1) | 240.268 |
| 77 `report.json` + 35 archivos sueltos en la raíz | ~387.000 |
| **Piso en régimen** | **≈ 25,9 MB** ✓ **< 50 MB** |

→ El objetivo del spec se cumple **en régimen** ✓: con la gate corriendo, el árbol se
mantiene entre ~25 MB (piso) y ~45 MB (las tres corridas frescas todavía dentro de la
ventana de 10 min) ✓, siempre por debajo de los 50 MB ✓.

### Concerns del fix round 2 + Task 3

- **La regla de `.gitignore` no se puede verificar con `git check-ignore`**: este
  proyecto **no tiene repo git** (regla 2 de `CLAUDE.md`) ✓. La regla se agregó
  literal como pide el spec ✓ y sirve para cuando el repo exista; no hay forma de
  probarla acá — queda anotado, no es un defecto.
- **`pause-capture-out` sobrevive una ronda más**: tiene ~23,4 h y la ventana de F1
  es de 24 h → el próximo prune (después de las 00:57) la podará sola ✓. Con eso el
  piso baja a ~25,6 MB.
- **F4 agrega hasta ~100 ms a la ruta de los checks de rumbo** (el poll espera al
  primer frame con bala). El criterio `shotAge < 0,3 s` del check sigueamplio ✓
  (la bala aparece en 1–2 frames) — verificado empíricamente con las tres corridas
  de 20/20 ✓.
- **El spec §5 ("Archivos tocados") quedó con las cifras de la Task 3 originales**
  (`.gitignore` +4 líneas ✓, `CLAUDE.md` +3 líneas → en realidad son +8: 4 de la
  nota de la gate + 4 de la regla 10). No lo edité: el fix sólo pedía el criterio
  del §3 y la fila 1 del §1 ✓, y tocar el resto del spec sería reshaping de alcance.
- El `.gitignore` ya cubría `artifacts/` ✓ (línea 19) → la nota de `CLAUDE.md` que
  dice "(gitignoreado)" es cierta ✓.
- `src/` sin tocar ✓ · cero dependencias nuevas ✓ · `vite preview` cerrado al
  terminar ✓.

---

## Fix round 3 — los 4 Importantes + 2 Menores de la revisión final

**Status:** DONE

Los seis cambios (F5-F10) están aplicados y verificados ✓: los scripts de npm escriben
en `artifacts/` con la raíz limpia ✓, las carpetas manuales ya no roban el slot del
último aim-check ✓, el spec volvió a coincidir con el código ✓, el poll espera a la
**bala nueva** ✓, el `stat` no puede romper la poda a medias ✓ y la ventana de "en
curso" es de 60 min ✓. La gate está verde: **`npm run aimcheck` 20/20** ✓,
**`npm run playtest` 0/0** ✓ y **tres corridas seguidas de 20/20** ✓.

El peso: se midió **24,69 MiB** en el punto de verificación del brief ✓; después de
la gate el árbol subió a **79,42 MiB** porque las corridas de la sesión están dentro
de la ventana de 60 min de F10 (no es un bug: es la regla) → la poda corrida al
vencer la ventana lo dejó en **26.597.733 B (25,37 MiB) < 50 MB** ✓, con los **80
`report.json` intactos** ✓ y **1 corrida por tipo** con sus PNG ✓.

### Changes made (fix round 3)

#### F5 — los scripts de npm escribían en la raíz (IMPORTANTE)

- `package.json:14-15` — los dos scripts pasan ahora el directorio de `artifacts/`:
  ```json
  "playtest": "node tools/playtest.mjs http://localhost:4173/?capture=1 artifacts/playtest-out",
  "aimcheck": "node tools/aim-check.mjs http://localhost:4173/?capture=1 artifacts/aimcheck-out"
  ```
  El `?capture=1` queda en la URL ✓ (sin él no hay sonda).

#### F6 — la clasificación por tipo robaba el slot del aim-check (IMPORTANTE)

- `tools/prune-artifacts.mjs:95-111` — la clasificación es explícita y **las carpetas
  manuales se quedan sin slot**:
  ```js
  // Only real runs take a slot (KEEP_RUNS per type). The manual capture
  // folders are not runs and must not steal the slot of the last
  // aim-check.
  const type = r.name.startsWith('playtest')
    ? 'playtest'
    : r.name.startsWith('aimcheck')
      ? 'aimcheck'
      : null;
  if (type) {
    const keptOfType = keptByType.get(type) ?? 0;
    if (keptOfType < KEEP_RUNS) {
      keptByType.set(type, keptOfType + 1);
      kept.push(r.name);
      if (young) skipped.push(`${r.name} (en curso, < ${MIN_AGE_MIN} min)`);
      continue;
    }
  }
  ```
  Las cuatro reglas quedan en este orden ✓:
  1. **slot** (`type !== null` y hay lugar) → se conserva ✓
  2. **en curso** (`young`) → se conserva ✓
  3. **sin `report.json` y vieja (> 24 h)** → se poda ✓
  4. **resto** → se poda ✓

#### F7 — el spec quedó con las reglas viejas (IMPORTANTE)

`docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md`:
- §3, la regla de seguridad: la excepción de "sin `report.json`" ahora dice que
  **se conserva sólo mientras es reciente (menos de 24 h)** y que pasadas las 24 h sus
  PNG se podan ✓.
- §3, la ventana de "en curso": **10 minutos → 60 minutos** ✓ (drift que F10 abrió;
  se corrige para que el spec no vuelva a contradecir el código).
- §3, el bloque del default de salida: +2 líneas con los **scripts de npm** ✓ (la
  causa de F5 documentada donde vive la política).
- §3, el criterio: ya decía "última corrida de cada tipo" ✓ (corregido en el round 2;
  verificado, no había otro con "3 más recientes").
- §5 ("Archivos tocados"): la tabla completa, **reemplazada** por la del brief (que
  refleja el diff real: `package.json` + el poll de `tools/aim-check.mjs` + las
  cifras de `CLAUDE.md` / `README.md` / el spec) ✓.
- §7 (FMEA): "los PNG de las 3 más recientes" → "los PNG de la última de cada tipo" ✓
  y "menos de 10 minutos" → "menos de 60 minutos" ✓.

#### F8 — el poll esperaba cualquier bala, no la nueva (MENOR)

- `tools/aim-check.mjs:416-427`:
  ```js
  // The shot has to have been processed by the game: under a saturated
  // renderer a fixed press can land between frames and the bullet does not
  // exist yet. Poll for it instead of assuming a duration is enough — and
  // wait for the NEW bullet (shotsFired), not for any bullet still in flight.
  await waitUntilChanged(
    async () => {
      const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
      return !!a && a.shotsFired > before.shotsFired && a.shotDeg !== null;
    },
    false,
    2000,
  );
  ```

#### F9 — `stat()` sin try/catch (MENOR)

- `tools/prune-artifacts.mjs:46-51`:
  ```js
  // A run can write a file between the readdir and the stat: skip the one
  // that vanished instead of crashing the prune half-way through.
  const s = await stat(p).catch(() => null);
  if (!s) continue;
  ```

#### F10 — la ventana de "en curso" (MENOR)

- `tools/prune-artifacts.mjs:29-30` — `const MIN_AGE_MIN = 60;` ✓. El texto de los
  mensajes ya interpolaba la constante → ahora dice "(en curso, < 60 min)" ✓
  (verificado en la salida del dry-run).

- `docs/superpowers/progress.log` — +1 línea:
  `fix round 3 (F5-F10: npm scripts, clasificacion sin slot, spec al dia, poll a la bala nueva, stat a salvo, ventana 60 min) complete, <fecha>`

### Validation run and observed results (fix round 3)

**1. `tsc` y build** ✓

```powershell
npx tsc --noEmit        # exit 0, sin output
npx vite build          # ✓ built in 1.88s, exit 0
node --check tools/prune-artifacts.mjs # exit 0
node --check tools/aim-check.mjs       # exit 0
```

**2. El prune (dry-run + apply)** ✓

```
corridas: 79 · se conservan 2 con PNG · a podar: 0 PNG (0.0 MB)
  conserva playtest-final (en curso, < 60 min)
  conserva aimcheck-final-3 (en curso, < 60 min)
cambio en dry-run: 0 bytes
```

→ **0 bytes borrados** ✓ y el mensaje ya dice **"< 60 min"** ✓ (F10 visible).

```
PESOS: bytes=25884732 (24.69 MiB) · <52.428.800: True · report.json=77
```

→ **24,69 MiB < 50 MB** ✓ en el punto de medición del brief, con los **77
`report.json` intactos** ✓.

**3. El benchmark** ✓

```
hideRest(400)+hideRest(700): 6.7 us/frame
presupuesto a 120 FPS:      8333 us/frame
peso:                       0.080 % del frame
a 120 FPS son 0.80 ms de CPU por segundo
```

→ **6,7 µs/frame**, exactamente la cifra del spec ✓.

**4. La gate con los scripts de npm (F5)** ✓

```powershell
npm run aimcheck     # -> artifacts/aimcheck-out  → 20/20, 0 errores
npm run playtest     # -> artifacts/playtest-out  → 0 errores, 0 warnings
```

| Corrida | Resultado | mtime |
|---|---|---|
| `npm run aimcheck` → `artifacts/aimcheck-out` | **20/20** ✓ 0 errores | 22:38:39 |
| `npm run playtest` → `artifacts/playtest-out` | **0 errores, 0 warnings** ✓ | 22:40:03 |
| `artifacts/aimcheck-round3` | **20/20** ✓ 0 errores | 22:40:52 |
| `artifacts/aimcheck-round3-2` | **20/20** ✓ 0 errores | 22:41:42 |
| `artifacts/aimcheck-round3-3` | **20/20** ✓ 0 errores | 22:42:38 |

→ **tres corridas seguidas de 20/20** ✓ (más la del script de npm: cuatro en total),
con el flake de la bala cerrado por F8 ✓.

**Raíz limpia** ✓ — después de los dos scripts de npm:

```
--- raiz del proyecto (debe estar limpia) ---
0
```

→ ningún `aimcheck-out/` ni `playtest-out/` en la raíz ✓ (F5 verificado: los dos
scripts escriben en `artifacts/`).

**5. El peso después de la gate** (el concern de esta ronda)

```
FINAL: bytes=83274247 (79.42 MiB) · <52.428.800: False · report.json=80
```

→ los **80 `report.json` intactos** ✓, pero el árbol subió a **79,42 MiB**: las cinco
corridas de esta sesión (y las dos de la ronda anterior) están **dentro de la ventana
de 60 min** de F10 → el prune las considera "en curso" → no las toca ✓ (es la regla,
no un bug). Una poda corrida a las **23:45** (ya vencida la ventana) las podó y dejó
el árbol en el piso de la política:

```
FINAL: bytes=26597733 (25.37 MiB) · <52.428.800: True · report.json=80
aimcheck-round3-3          10.395.242 bytes
playtest-out               15.798.411 bytes
```

→ **26.597.733 B (25,37 MiB) < 50 MB** ✓ · **80 `report.json` intactos** ✓ · una
corrida por tipo con sus PNG ✓ · y `pause-capture-out` **sí fue podada** (ya había
pasado las 24 h de F1) ✓, como se había anunciado en el round 2 ✓. Un dry-run
posterior da **"a podar: 0 PNG"** ✓ (el prune es idempotente).

### Concerns del fix round 3

1. **El peso post-gate subió a 79,42 MiB y volvió a 25,37 MiB** (resuelto ✓): es el
   precio directo de F10 — con la ventana de 60 min, una sesión que corre 5 corridas
   retiene la hora entera de PNG. El piso de la política (una corrida por tipo) sigue
   siendo ~25 MB ✓ y el estado final medido es **26.597.733 B** ✓. Lo que **no** puede
   coexistir es "la gate recién corrida" + "< 50 MB" con `MIN_AGE_MIN = 60`: si el
   objetivo tiene que medirse *con la gate recién corrida*, la ventana tendría que
   bajar (p. ej. 15 min) — **no lo toqué** (F10 fue adjudicado con 60 min ✓).
2. **F9 no es reproducible a voluntad**: la carrera entre el `readdir` y el `stat` es
   de milisegundos; el guard está en su lugar (el `stat` que falla se saltea, el
   prune no se rompe a medias) ✓ pero no hay forma de forzarla en un test — lo
   declaro como no verificado en la práctica, sólo por lectura del código.
3. **La clasificación de F6 es por prefijo**: una carpeta manual que se llame
   `aimcheck-algo` entra en el cubo *aimcheck* ✓ (mismo criterio que usa el resto
   del proyecto); las que no empiezan con `aimcheck`/`playtest` quedan sin slot ✓.
4. **El spec §6 sigue con `git check-ignore`** para verificar la regla de `OST/*.wav`
   (§6, paso 4): este proyecto **no tiene repo git** → ese paso no es ejecutable
   acá (ya anotado en el round 2).
5. `src/` sin tocar ✓ · cero dependencias nuevas ✓ · `vite preview` cerrado al
   terminar ✓.

---

## Fix wave round 4 — la guarda de null en el poll de F4 (1 línea)

**Status:** DONE

La re-revisión del round 3 dio **TODOS RESUELTOS (6/6)** ✓ con las tolerancias
intactas ✓ y el riesgo de borrado bajo ✓. Quedaba un residuo de severidad baja, y
esta es la línea que lo cierra.

### Changes made (fix wave round 4)

- `tools/aim-check.mjs:427` — el poll de F4 ya no desreferencia `before.shotsFired`
  a ciegas:
  ```diff
  -        return !!a && a.shotsFired > before.shotsFired && a.shotDeg !== null;
  +        return !!a && !!before && a.shotsFired > before.shotsFired && a.shotDeg !== null;
  ```
  El resto del harness ya usaba `!!before` ✓ — ahora el poll también.

  **Por qué importa:** si la sonda desapareciera (el juego roto), el poll tiraba un
  **TypeError** en vez de reportar un FAIL → el harness moría **sin escribir el
  `report.json`** → se perdía la evidencia de los otros 19 checks ✓. Con la guarda,
  con `before` ausente el poll nunca da por buena la bala → expira por el timeout →
  el check reporta **FAIL**, que es lo correcto ✓.

- **No se tocó nada más** ✗: ni tolerancias ✗, ni el settle ✗, ni `src/` ✗.

- `docs/superpowers/progress.log` — +1 línea:
  `fix wave round 4 (null guard on the F4 poll) complete, <fecha>`

### Validation run and observed results (fix wave round 4)

**1. `tsc` y build** ✓

```powershell
npx tsc --noEmit        # exit 0, sin output
npx vite build          # ✓ built in 1.80s, exit 0
node --check tools/aim-check.mjs # exit 0
```

**2. La gate: 20/20 en las dos corridas** ✓

Preview: `npx vite preview --port 4173`, URL explícita con `?capture=1` ✓.

| Corrida | Resultado | mtime del `report.json` |
|---|---|---|
| `artifacts/aimcheck-round4` | **20/20** ✓ 0 errores de página | 12:48:56 |
| `artifacts/aimcheck-round4-2` | **20/20** ✓ 0 errores de página | 12:49:45 |

→ los 20 checks en verde en las dos corridas ✓, incluidos los dos de rumbo de bala
(`shot heading never changes` / `shot heading matches aim at rest`) ✓.

**3. El peso de `artifacts/`** ✓ — tras la poda:

```
corridas: 83 · se conservan 2 con PNG · a podar: 10 PNG (9.9 MB)
  conserva aimcheck-round4-2 (en curso, < 60 min)
  conserva aimcheck-round4 (en curso, < 60 min)
FINAL: bytes=37009420 (35.29 MiB) · <52.428.800: True · report.json=82
aimcheck-round4            10.393.481 bytes
aimcheck-round4-2         10.408.871 bytes
playtest-out               15.798.411 bytes
```

→ **37.009.420 B (35,29 MiB) < 50 MB** ✓ con los **82 `report.json` intactos** ✓
(los dos `aimcheck-round4*` conservan sus PNG por la ventana de 60 min de F10 ✓;
`playtest-out` conserva el slot de *playtest* ✓).

### Concerns del fix wave round 4

- **Ninguno abierto** ✓. La guarda es defensiva: en el camino normal (`before`
  siempre existe) el comportamiento es idéntico ✓ — verificado por las dos corridas
  de 20/20 ✓.
- Recordatorio de la ronda 3, sin cambios: con `MIN_AGE_MIN = 60` la ventana protege
  una hora de corridas, así que el peso **post-gate** puede estar por encima de los
  50 MB hasta que la ventana venza (el piso de la política sigue siendo ~25 MB ✓).
  No se tocó `MIN_AGE_MIN` ✗ (F10 fue adjudicado con 60 min ✓).
- `src/` sin tocar ✓ · cero dependencias nuevas ✓ · `vite preview` cerrado ✓.
