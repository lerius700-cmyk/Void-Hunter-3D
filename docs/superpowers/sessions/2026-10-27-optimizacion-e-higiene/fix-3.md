# Fix round 3 — los 4 Importantes + 2 Menores de la revisión final

Contexto compartido: `brief-00-common.md`. Briefs: `task-1-brief.md`, `task-2-brief.md`,
`task-3-brief.md`. Reporte: `tasks-1-2-report.md`.

La revisión final de la wave dio: **calidad APROBADA** ✓, spec RECHAZADO por drift
documental + 1 desviación de comportamiento ✓. El riesgo de borrado es **bajo** ✓
(el `rm` sólo toca `.png` dentro de `artifacts/`, nunca un `report.json`, nunca un
directorio ✓, dry-run por defecto ✓) — salvo por el Importante 2 ✓.

Son 6 cambios. Aplicá todos y re-verificá.

---

## F5 — Los scripts de npm siguen escribiendo en la raíz  (IMPORTANTE)

**Archivo:** `package.json` (líneas ~14-15).

Los defaults de los harnesses ahora apuntan a `artifacts/` ✓, pero los scripts de npm
**pasan el directorio explícito** ✗ → ese argumento pisa el default ✗ → `npm run aimcheck`
sigue escribiendo `aimcheck-out/` en la raíz ✗ (contra el objetivo del spec §3 ✓ y
contra el README ✓).

Cambiá los dos scripts para que apunten a `artifacts/`:

```json
    "aimcheck": "node tools/aim-check.mjs http://localhost:4173/?capture=1 artifacts/aimcheck-out",
    "playtest": "node tools/playtest.mjs http://localhost:4173/?capture=1 artifacts/playtest-out",
```

> Ojo: el `?capture=1` tiene que quedar en la URL ✓ (sin él no hay sonda ✗).

## F6 — La clasificación por tipo roba el slot a las corridas de aim-check  (IMPORTANTE)

**Archivo:** `tools/prune-artifacts.mjs`, la línea de clasificación (~92).

Hoy:

```js
    const type = r.name.startsWith('playtest') ? 'playtest' : 'aimcheck';
```

**Toda** carpeta que no empieza con `playtest` cae en el cubo *aimcheck* ✓ → incluidas
las carpetas manuales (`pause-capture-out`, `boom-out`, … ✗) → con `KEEP_RUNS = 1` el
slot se lo lleva **la más reciente** ✓ → una captura manual nueva hace que el prune
borre los PNG de la **última corrida de aim-check** ✗, rompiendo la promesa central del
spec §3 ✓.

**El fix:** clasificar explícitamente y dejar el resto **sin slot** ✓ (las carpetas
manuales no compiten con las corridas ✓).

```js
    // Only the real runs take a slot: the manual capture folders (boom-out,
    // pause-capture-out, …) are not runs and must not take the slot of the
    // last aim-check.
    const type = r.name.startsWith('playtest')
      ? 'playtest'
      : r.name.startsWith('aimcheck')
        ? 'aimcheck'
        : null;
```

Y en el loop, el branch de "conservar" tiene que usar ese `type` ✓: si `type === null`
✗ → la carpeta no tiene slot ✓ → cae al prune ✓ (o al skip por ser manual ✗ hmm).

**El bloque conservado** queda así (reemplazá el que hoy empieza con
`const type = r.name.startsWith('playtest')`):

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

> Ojo con el orden: la comprobación de `young` (la corrida en curso ✗) tiene que quedar
> **antes** del slot ✗ hmm ✗ no ✗: si la carpeta es manual (`type === null` ✗) y es
> joven ✗ → el skip por "en curso" ✓ la protege ✓. Dejá el `if (young) { skipped.push(...); continue; }`
> tal como está ✓ (después del bloque del slot ✗ → hmm ✗).
>
> Revisá el orden final de las cuatro condiciones para que se lean así:
> **1)** `type !== null` y hay slot → se conserva ✓ · **2)** `young` → se conserva
> (en curso) ✓ · **3)** sin `report.json` y vieja → se poda ✓ · **4)** resto → se poda ✓.
> Si el orden te queda más limpio con otra forma, hacelo — pero **las cuatro reglas
> tienen que quedar** ✓.

## F7 — El spec quedó con las reglas viejas  (IMPORTANTE)

**Archivo:** `docs/superpowers/specs/2026-10-27-optimizacion-e-higiene-design.md`.

Dos lugares del §3 y uno del §7 contradicen el código ✓:

1. **§3**, la línea de "Qué se conserva, siempre": dice que las corridas **sin**
   `report.json` se conservan ✗ — el código las poda a las 24 h ✓ (F1 ✗).
   Corregí esa línea para que diga que la excepción de 24 h es lo que corre ✓.
2. **§3**, el criterio: "conservar los PNG de las **3 corridas más recientes**" ✗ — ahora
   es **1 por tipo** ✓ (F3 ✗).
3. **§7** (fuera de alcance): "**Los PNG de las 3 más recientes**" ✗ → "los PNG de la
   última de cada tipo" ✓.

Y **§5 ("Archivos tocados")**: las cifras no coinciden con el diff real ✗. Corregí la
tabla completa ✓ con lo que realmente cambió ✓:

| Archivo | Qué cambia |
|---|---|
| `tools/prune-artifacts.mjs` | **nuevo** — el script de poda (dry-run por defecto) |
| `tools/bench-hiderest.mjs` | **nuevo** — el micro-benchmark |
| `tools/aim-check.mjs` | 1 línea (el default de salida) + el poll que espera a la bala nueva (F4) |
| `tools/playtest.mjs` | 1 línea (el default de salida) |
| `package.json` | 2 scripts: la salida a `artifacts/` (F5) |
| `.gitignore` | +4 líneas (el bloque de `OST/*.wav`) |
| `CLAUDE.md` | +7 líneas (la nota de la política en "La gate" + la regla 10) |
| `README.md` | +5 líneas (el master no se versiona + la nota de la poda) |
| el spec | las reglas del §3 y las cifras del §5 |
| `docs/superpowers/progress.log` | 1 línea por task y por fix round |

## F8 — El poll de la gate espera cualquier bala, no la nueva  (MENOR)

**Archivo:** `tools/aim-check.mjs`, el poll que agregaste en F4.

Hoy esperás a que exista **alguna** bala ✗ → si queda una bala vieja en vuelo, el poll
sale de inmediato ✗ y el check vuelve a fallar con `fresh=false` ✗.

Esperá a la bala **nueva** ✓ (el probe ya expone `shotsFired` ✓):

```js
  await waitUntilChanged(
    async () => {
      const a = await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null);
      return !!a && a.shotsFired > before.shotsFired && a.shotDeg !== null;
    },
    false,
    2000,
  );
```

> `before` es la lectura que ya hacés antes del press ✓ (tiene `shotsFired` ✓).

## F9 — `stat()` sin try/catch  (MENOR)

**Archivo:** `tools/prune-artifacts.mjs`, el `collect`/`filesOf`.

Si una corrida escribe un archivo entre el `readdir` y el `stat` ✗, el `stat` lanza ✗ y
el script revienta a mitad de la poda ✗ (dejando la poda a medias ✗).

Envolvé el `stat` en un try/catch y **salteá** el archivo que disappeared ✓:

```js
    const s = await stat(p).catch(() => null);
    if (!s) continue;
```

## F10 — La detección de "en curso" por mtime  (MENOR)

**Archivo:** `tools/prune-artifacts.mjs`.

Una corrida trabada (más de 10 minutos ✗) puede ser podada en vivo ✗. La ventana de
10 minutos es una heurística ✗ → subila a **60 minutos** ✓ (una corrida de verificación
no dura una hora ✗) y ajustá el mensaje ✓.

```js
/** A run younger than this is considered in progress and is never pruned. */
const MIN_AGE_MIN = 60;
```

Y el texto de los mensajes que dicen "(en curso, < N min)" ✓ → que use el valor ✓ (ya
lo hace ✗ hmm ✗ → revisalo ✓).

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
node tools/prune-artifacts.mjs            # dry-run: no borra nada
node tools/prune-artifacts.mjs --apply
(Get-ChildItem artifacts -Recurse -File | Measure-Object Length -Sum).Sum
(Get-ChildItem artifacts -Recurse -Filter 'report.json' | Measure-Object).Count
node tools/bench-hiderest.mjs
```

Esperado:
- El peso de `artifacts/` **< 52.428.800 bytes (50 MB)** ✓ (~25 MB ✓).
- **Ningún `report.json` perdido** ✓.
- El dry-run no borra nada ✓.
- El benchmark: ~6,7-7,3 µs/frame ✓.
- `tsc` y `build` limpios ✓.

Y **con los scripts de npm** (que ahora escriben en `artifacts/` ✓):

```powershell
npm run aimcheck
npm run playtest
```

Esperado: **20/20** ✓ y **0 errores, 0 warnings** ✓ — y **que la raíz quede limpia**
✓ (que no aparezca ningún `aimcheck-out/` ni `playtest-out/` en la raíz ✗).

Y la gate tres veces seguidas, para confirmar que el flake no volvió ✓:

```powershell
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-round3
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-round3-2
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-round3-3
```

**Tres corridas seguidas de 20/20** ✓.

## Reporte

**Agregá** al final de `tasks-1-2-report.md` una sección `## Fix round 3` con F5-F10 y la
evidencia ✓.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
