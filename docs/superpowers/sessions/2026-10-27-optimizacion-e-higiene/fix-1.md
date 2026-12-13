# Fix round 1 — la poda: dos reglas que el spec no cumplió

Contexto compartido: `brief-00-common.md`. Briefs: `task-1-brief.md`, `task-2-brief.md`.
Reporte: `tasks-1-2-report.md`.

El trabajo está bien hecho ✓ (el benchmark mide 6,4-6,8 µs/frame ✓, la poda bajó
737,3 MB → 64,68 MB ✓, los 70 `report.json` intactos ✓, la gate 20/20 ✓, el playtest 0/0 ✓).
Pero la revisión detectó que **dos reglas del spec no se cumplieron** y el objetivo de
peso quedó sin alcanzar (64,68 MB vs. los 50 MB del spec ✓). Tu diagnóstico fue
correcto ✓ — la aritmética del spec no contaba las 9 carpetas sin `report.json` ✓.

Acá van las dos correcciones, ya adjudicadas.

---

## F1 — La excepción "sin report.json" tiene que estar acotada en el tiempo

**Archivo:** `tools/prune-artifacts.mjs`.

Hoy la regla dice: si una corrida no tiene `report.json`, **se conserva siempre**. La
escribió el spec pensando en *una corrida que murió a mitad* ✓ — pero el efecto real es
otra cosa: en `artifacts/` hay **9 carpetas de capturas manuales** del 3 al 25 de
octubre (`boom-out`, `thin-out`, `bigger-laser-out`, `homing-out`, `arwing-out`,
`vtail-out`, `bump-out`, `thin-hull-out`, `pause-capture-out`) que **no son corridas
fallidas**: son capturas a mano de sesiones viejas, sin evidencia numérica, y son
**30,19 MB** ✓.

**La corrección:** la excepción se acota a las corridas **recientes** ✓ (las que están
en juego hoy). Una corrida sin `report.json` de hace tres semanas no es evidencia de
nada: su sesión ya terminó y su ledger ya la résumé ✓.

Agregá la constante, junto a `MIN_AGE_MIN`:

```js
/** A run without a report.json is evidence of a failure — but only while it
 *  is recent. The old manual-capture folders in here are from finished
 *  sessions: their ledgers already summarised them. */
const NO_REPORT_MAX_AGE_H = 24;
```

Y en el loop, donde hoy está la regla de "sin report.json", reemplazá la condición por
la versión acotada (el `skipped.push` queda igual, con el texto nuevo):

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

**Ojo:** ese `continue` está **después** del bloque de "las 3 más recientes" ✓ → las
corridas recientes sin `report.json` ya están protegidas por el top-3 ✓ → la regla
nueva sólo aplica a las viejas ✓.

Y actualizá el texto del `skipped.push` (el que decía "corrida fallida, se conserva") al
nuevo wording ✓ (va en el `else` de arriba ✓).

## F2 — El top-3 tiene que ser por TIPO, no global

**Archivo:** `tools/prune-artifacts.mjs`.

El spec promete conservar "la última corrida de **cada** tipo (`aimcheck-*` y
`playtest-*`)" ✓ — pero la implementación ordena todo por mtime y se queda con las 3 más
recientes **en general** ✗. En la corrida real las 3 fueron tres `aimcheck-*` ✓ y
**ningún `playtest-*` conservó sus PNG** ✗ — o sea, las capturas del playtest (la
evidencia visual del juego funcionando ✓) se podaron ✗.

**La corrección:** el top-N es **por tipo** ✓ (el prefijo del nombre de la carpeta ✓).

Reemplazá el `const kept = [];` y la lógica del loop por esto:

```js
  // The newest N runs PER TYPE: the aim-check runs and the playtest runs are
  // different evidence (numeric vs. visual) and either one can be the most
  // recent one.
  const KEPT_PER_TYPE = new Map();
  ...
```

Con el loop, el conteo por tipo queda así (reemplazá el `if (kept.length < KEEP_RUNS)`
por esta versión):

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

Y declará `const keptByType = new Map();` junto a `const kept = [];` ✓.

El reporte final imprime las conservadas ✓ (el `kept` sigue siendo un array de nombres ✓).

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
node tools/prune-artifacts.mjs            # dry-run: no borra nada
node tools/prune-artifacts.mjs --apply
(Get-ChildItem artifacts -Recurse -File | Measure-Object Length -Sum).Sum
(Get-ChildItem artifacts -Recurse -Filter 'report.json' | Measure-Object).Count
```

**Criterio:**
- El peso queda **< 52.428.800 bytes (50 MB)** ✓ (con las dos correcciones: las 9
  carpetas viejas se podan ✓ → ~35 MB ✓).
- Los **`report.json` siguen siendo 70** ✓ (o más, si en el meantime corrieron más
  corridas ✓ — pero **ninguno se pierde** ✓).
- El dry-run no borra nada ✓.

Y la gate, porque el script cambió:

```powershell
npx tsc --noEmit
npx vite build
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-fix1
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-fix1
```

Esperado: 0 errores · 0 errores · **20/20** ✓ · playtest **0 errores, 0 warnings** ✓.

> Ojo: corré la poda **después** de las corridas de verificación ✓ (si no, la poda
> puede borrar las capturas de la corrida que acabás de hacer ✓ — que es justamente lo
> que el MIN_AGE_MIN protege ✓, pero mejor el orden ✓).

## Reporte

**Agregá** al final de `tasks-1-2-report.md` una sección `## Fix round 1` con F1, F2 y la
evidencia ✓.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
