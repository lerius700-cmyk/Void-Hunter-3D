# Especificación — Optimización e higiene de `void-hunter-3d`

**Fecha:** 2026-10-26 · **Estado:** propuesta para revisión
**Plan que la implementará:** (a crear) `docs/superpowers/plans/2026-10-27-optimizacion-e-higiene.md`
**Ledger del plan:** `docs/superpowers/sessions/2026-10-27-optimizacion-e-higiene/progress.md`

**Contexto.** La revisión pre-landing (gstack) del 2026-10-26 dejó el proyecto con la
gate en verde (20/20) y el mix, la puntería y la pausa resueltos. Quedaron tres puntos
abiertos: el peso de los artefactos de verificación, el `.gitignore` incompleto y una
optimización propuesta sobre el hot path de render que **la medición demuestra que no
vale la pena**. Este spec los cierra: dos se hacen (con un número objetivo y reglas
literales) y uno se rechaza (con la medición como ancla, para que no se reintente).

---

## 1. Veredicto por punto

| # | Punto | Veredicto | Cifra que lo sostiene |
|---|---|---|---|
| 1 | `artifacts/` = 737 MB → ~25 MB | **Se hace** | 851 PNG = 736,9 MB (**99,9%** del peso) vs. 70 `report.json` = 0,24 MB |
| 2 | `.gitignore` no cubre `OST/*.wav` | **Se hace** | el master pesa **99,4 MB**; el `.opus` que el build consume, 6,27 MB |
| 3 | `hideRest` escribe 1.100 matrices/frame | **NO se hace** | **6,7 µs/frame = 0,08%** del presupuesto de 120 FPS |

---

## 2. La medición del `hideRest`

**Método.** Micro-benchmark de 5.000 iteraciones sobre un `THREE.InstancedMesh` real
(400 + 700 instancias), replicando el patrón exacto de `hideRest` de
`src/render/FieldRenderer.ts:649-652` (`makeScale(0,0,0)` una vez + `setMatrixAt` por
instancia). Corre en Node con la misma versión de Three.js que el proyecto.

**Comando:** `node tools/bench-hiderest.mjs` (la herramienta queda permanente, §5).

**Resultado medido:**

```
hideRest(400)+hideRest(700): 6.7 us/frame
presupuesto a 120 FPS:      8333 us/frame
peso:                       0.080 % del frame
a 120 FPS son 0.80 ms de CPU por segundo
```

**Conclusión.** Estacionar 1.100 instancias cuesta **6,7 µs** por frame, no los
~0,5 ms que se estimaban a ojo. V8 vectoriza la copia de 16 floats y el
`Float32Array` de backing es contiguo: es una copia secuencial de 70 KB, no un
`Object3D.updateMatrixWorld` por instancia. El costo dominante del pool **no** es la
CPU: es la subida del buffer entero a la GPU (`instanceMatrix.needsUpdate = true` →
70 KB/frame → 8,4 MB/s), que ocurre con o sin esta optimización y es irrelevante para
un bus PCIe.

**El *high-water mark* no se implementa.** Se documenta acá, y la medición queda como
herramienta, para que el punto no vuelva a abrirse.

---

## 3. Política de retención de `artifacts/`

**Qué se conserva, siempre:**
- Todos los `report.json` (0,24 MB en total): son la evidencia numérica de la gate —
  los 20 checks con su detalle. El ledger de cada plan cita estos números, no los PNG.
- Los archivos de la última corrida de cada tipo (`aimcheck-*` y `playtest-*`): son el
  estado actual verificable.

**Qué se poda:**
- Los PNG de las corridas viejas. Son el 99,9% del peso y son evidencia *visual* de
  corridas que los ledgers ya resumen.

**Criterio (número objetivo):** conservar los PNG de la **última corrida de cada tipo**
(`aimcheck-*` y `playtest-*`) y podar los de las anteriores. Peso objetivo: **< 50 MB
en régimen** (1 `aimcheck-*` de ~10 MB + 1 `playtest-*` de ~15 MB + 0,24 MB de JSON
≈ 25 MB, medido: 24,69 MiB). **El pico transitorio es ~80 MB**: la ventana de 60 minutos
protege las corridas recientes, así que una sesión de verificación deja varias corridas
vivas hasta que la poda corre. El disco no crece: es una sierra entre 25 y 80 MB, no una
tendencia.

**Dónde vive la política (dos lugares, para que no viva en el chat):**
1. `tools/prune-artifacts.mjs` — el script que la aplica.
2. `CLAUDE.md` — una línea en la sección "La gate", que es donde ya vive el resto de
   las reglas de verificación.

**Cómo se ejecuta:**
```powershell
node tools/prune-artifacts.mjs            # dry-run: dice qué va a borrar, no borra
node tools/prune-artifacts.mjs --apply    # borra
```

**Reglas de seguridad del script (obligatorias):**
- **Dry-run por defecto.** Sin `--apply` no borra nada ✓.
- **Nunca toca una corrida en curso**: ignora cualquier directorio cuyo último
  `report.json` o PNG tenga menos de **60 minutos** de antigüedad ✓.
- **Nunca borra un `report.json`** ✓ (sólo PNG ✓).
- **Nunca borra un directorio sin PNG** ✓ (o sea, no toca `artifacts/` a secas ✓).
- Si un directorio no tiene `report.json` (una corrida que murió a mitad), **se conserva
  sólo mientras es reciente** (menos de **24 h**) y se reporta: es evidencia de un fallo,
  no basura ✓. Pasadas las 24 h su sesión ya terminó y su ledger ya la resume → sus PNG
  se podan ✓.

**El default de los harnesses también cambia** (una línea en cada uno), para que la raíz
no vuelva a ensuciarse por accidente:
- `tools/aim-check.mjs:32` → `?? 'aimcheck-out'` → `?? 'artifacts/aimcheck-out'`
- `tools/playtest.mjs:19` → `?? 'playtest-out'` → `?? 'artifacts/playtest-out'`

Y los **scripts de npm** pasan el mismo directorio explícito (si no, ese argumento
pisaría el default y volverían a escribir en la raíz):
- `package.json` → `"aimcheck": "... artifacts/aimcheck-out"`
- `package.json` → `"playtest": "... artifacts/playtest-out"`

Por eso las reglas `aimcheck-*/` y `playtest-*/` del `.gitignore` **se quedan** (son la
red de seguridad para alguien que pase un directorio de nivel raíz) ✓ — no se borran.

---

## 4. Reglas de `.gitignore`

**Línea a agregar** (al final del archivo):

```gitignore
# The OST master is a SOURCE, not a build input: it is regenerated with
# `node tools/encode-ost.mjs`. The .opus next to it IS a build input (Vite
# inlines it as a data: URI), so it stays versioned.
OST/*.wav
```

**Por qué el master afuera y el `.opus` adentro:** `breathe-rave.opus` es lo que
`src/audio/TrackPlayer.ts` importa y lo que Vite inlinea como `data:` URI → sin él el
build falla ✓. `breathe Rave 4K Premaster.wav` (99,4 MB) es la fuente de la que
`tools/encode-ost.mjs` genera el `.opus` → se regenera, no se versiona ✓.

**Nota:** el `.gitignore` no es una garantía (alguien puede subir el WAV a mano). Por
eso la regla del `.wav` va **acompañada** en `CLAUDE.md` y en el README: *"el master
se regenera con `node tools/encode-ost.mjs`"* ✓.

**Y nada más se toca en `.gitignore`:** `artifacts/`, `node_modules/`, `dist/` y
`.superpowers/` ya están ✓.

---

## 5. Archivos tocados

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

**No se toca `src/`** ✗. En particular **no** se toca `FieldRenderer.ts`: el punto 3
queda documentado, no implementado ✓.

---

## 6. Verificación

Cada comando, con su salida esperada:

```powershell
# 1. el dry-run no borra nada y lista lo que podaría borrar
node tools/prune-artifacts.mjs
# esperado: "N PNG en M directorios · X MB" y "dry-run: no se borró nada"

# 2. la poda real deja el peso objetivo
node tools/prune-artifacts.mjs --apply
(Get-ChildItem artifacts -Recurse -File | Measure-Object Length -Sum).Sum
# esperado: < 52.428.800 bytes (50 MB)

# 3. la evidencia numérica sigue ahí
Get-ChildItem artifacts -Recurse -Filter 'report.json' | Measure-Object
# esperado: 70 archivos (o más), 0 MB borrados

# 4. el WAV está ignorado y el .opus no
git check-ignore -v 'OST/breathe Rave  4K Premaster.wav'   # esperado: la regla nueva
git check-ignore -v 'OST/breathe-rave.opus'                # esperado: sin salida (NO ignorado)

# 5. la medición se reproduce
node tools/bench-hiderest.mjs
# esperado: ~6.7 us/frame, 0.08% del frame a 120 FPS

# 6. la gate sigue verde (el proyecto no cambió de código, pero la gate es la puerta)
npx tsc --noEmit                    # 0 errores
npx vite build                      # 0 errores
node tools/aim-check.mjs "http://localhost:4173/?capture=1" artifacts/aimcheck-post-poda
# esperado: 20/20 checks passed
node tools/playtest.mjs "http://localhost:4173/?capture=1" artifacts/playtest-post-poda
# esperado: 0 errores, 0 warnings
```

**La gate se corre igual aunque no se toque `src/`**: es la confirmación de que la
limpieza no rompió nada (los harnesses escriben en `artifacts/` ✓ → y el script de poda
no debe borrar la corrida en curso ✓ → los dos se validan juntos ✓).

---

## 7. Riesgos (FMEA)

| Modo de falla | Prob. | Impacto | Mitigación |
|---|---|---|---|
| Podar PNGs de una corrida que el ledger todavía referencia | media | el spec/ledger queda citando capturas que ya no existen | la poda conserva **todas** las corridas con `report.json` y los PNG de la última de cada tipo; el ledger cita los `report.json`, no los PNG ✓ |
| El script de poda borra la corrida que se está corriendo ahora | baja | se pierde la evidencia de la corrida en curso | **dry-run por defecto** + se ignoran los directorios con archivos de menos de 60 minutos ✓ |
| `OST/*.wav` ignorado y alguien lo sube a mano después | baja | 99,4 MB en el repo | el `.gitignore` no es garantía: la regla "el master se regenera con `tools/encode-ost.mjs`" va en `CLAUDE.md` y en el README ✓ |
| "Optimizar" el `hideRest` y tocar el hot path por 0,08% | alta | regresión invisible en el render de balas, sin cobertura que la detecte | la medición queda escrita en el spec y el benchmark queda como herramienta permanente ✓ |

---

## 8. Fuera de alcance

- **`src/` en general** ✗ — no se toca. El punto 3 queda documentado, no implementado ✓.
- **El `.opus` y el WAV master** ✗ — no se borran ni se mueven: el primero lo necesita
  el build, el segundo es la fuente para re-codificar ✓.
- **Los `report.json`** ✗ — no se podan nunca ✓ (son la evidencia, 0,24 MB ✓).
- **El `.synapse` y el `CONTEXT.md`** ✗ — no se podan nunca (son el estado de la
  sesión ✓).
- **`.superpowers/`** ✗ — sigue siendo scratch gitignoreado ✓ (el historial durable
  ya está en `docs/superpowers/sessions/` ✓).
- **La calidad de audio del Opus** ✗ — el master tiene contenido real arriba de 18 kHz
  (pico −21 dB) → 128k es el piso aceptable ✓ (decidido en el plan del 2026-10-24 ✓).
- **La RAM de los 148 MB del AudioBuffer** ✗ — es el precio de tener la pista completa
  de 6:02 en memoria ✓; un 3,5% en un móvil de 4 GB ✓.
- **Una política de retención para `node_modules/` o `dist/`** ✗ — se regeneran con
  `npm install` / `npm run single` ✓.
