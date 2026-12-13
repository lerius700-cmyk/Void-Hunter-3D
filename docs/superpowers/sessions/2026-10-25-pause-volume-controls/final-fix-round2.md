# Fix wave final — round 2 (4 cambios)

Contexto común: `brief-00-common.md`. Brief de la wave: `final-fix-brief.md`.
Reporte: `final-fix-report.md`.

La re-revisión de la wave dio **TODOS RESUELTOS (11/11)** — sin tocar ninguna tolerancia
del harness — pero encontró 4 cosas. Aplicá las 4 y re-verificá.

**Archivos a tocar:** `src/ui/hud.css`, `tools/aim-check.mjs`, el spec. Nada más.

---

## R1 — El media query de ventana baja es CSS INERTE  (MEDIA)

**Archivo:** `src/ui/hud.css`.

Acabás de agregar el bloque de volúmenes al media query `@media (max-height: 420px)`
(alrededor de la línea 600-610). Pero las **reglas base** de `.vh-hud__vols`,
`.vh-hud__vol`, `.vh-hud__vol-label`, `.vh-hud__vol-btn` y `.vh-hud__vol-val` están
**DESPUÉS** en el archivo (alrededor de las líneas 649-703) y tienen **la misma
especificidad** → en CSS gana la que viene último → **las reglas del media query no se
aplican nunca**.

Hoy el encaje en una ventana baja funciona igual (porque `cqw` escala con el ancho del
contenedor), pero el media query es código muerto que promete una adaptación que no
hace.

**El fix:** mové el bloque `@media (max-height: 420px)` **entero** al **final** del
archivo, después de las reglas base de los volúmenes. No cambies su contenido.

> Ojo: el media query ya existía antes de esta feature (con `.vh-hud__legend` y
> `.vh-hud__lede`). Si lo movés entero al final, esas dos reglas también pasan a ir
> después — eso es lo correcto (antes también estaban anuladas por las reglas base,
> que se agregaron después).

Verificá con `Select-String` que las reglas base de `.vh-hud__vols` quedan **antes**
que el media query en el archivo.

---

## R2 — El harness no prueba que los botones de EFECTOS y MASTER muevan algo

**Archivo:** `tools/aim-check.mjs`, el bloque del check de volúmenes.

Hoy el check hace la ida y la vuelta de cada fila (`+` y luego `−`) y **sólo mira el
valor final**. Si los dos botones de EFECTOS estuvieran muertos, la ida y la vuelta
dejaría el valor igual (85%) y el check seguiría **verde**. Sólo la fila de MÚSICA
queda probada de verdad (por el 95% que se deja).

**El fix:** assertar también el valor **intermedio**, después del `+` de cada fila.

El loop actual es:

```js
  for (const key of ['music', 'sfx', 'master']) {
    await clickVol(key, '1');
    await sleep(250);
    await clickVol(key, '-1');
    await sleep(250);
  }
```

Reemplazalo por:

```js
  // Every row goes up one step and comes back down one step — and the value
  // after the "+" is asserted too: a round trip that never moved would leave
  // the same value and look green.
  const up = {};
  for (const key of ['music', 'sfx', 'master']) {
    await clickVol(key, '1');
    await sleep(250);
    up[key] = (await readVol())[key];
    await clickVol(key, '-1');
    await sleep(250);
  }
```

Y agregá al cuerpo del `check(...)` (después de la aserción de `vol1`):

```js
      up.music === '95%' &&
      up.sfx === '90%' &&
      up.master === '85%' &&
```

Y al detalle (la parte del `check` que arma el texto), agregá los valores intermedios:

```js
    `paused=${phasePaused} resumed=${phaseResumed}; ` +
      `up ${up.music}/${up.sfx}/${up.master} → ` +
      `after ${vol1.music}/${vol1.sfx}/${vol1.master} → ${vol2.music}; stored=${JSON.stringify(stored1)}`,
```

> Ojo: el check ya deja la MÚSICA en 95% al final (para la prueba del reload). Con el
> loop de arriba, la MÚSICA también pasa por 95% en su `+` → el `up.music === '95%'` es
> consistente con `vol2.music === '95%'` ✓.

---

## R3 — El check del reload no prueba que la página se haya recargado

**Archivo:** `tools/aim-check.mjs`, el check `the volume mix survives a reload`.

Si el `page.reload()` fallara en silencio (o no ocurriera), la lectura posterior
devolvería el valor **en memoria** (0.95) y el check seguiría verde — sin probar nada.

**El fix:** marcá la página antes de recargar y comprobá que el marcador desapareció.

```js
  // ---- The mix survives a reload.
  //
  // The music volume was left at 95%, which is not the default: if it comes
  // back at 95% after a reload, it came from the persisted mix. The marker
  // proves the page really reloaded — otherwise this would just read the
  // in-memory value and pass without testing anything.
  await page.evaluate(() => {
    window.__vhReloadMarker = 1;
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await sleep(1200);
  const afterReload = await readMix();
  const markerGone = await page.evaluate(() => window.__vhReloadMarker === undefined);
  check(
    'the volume mix survives a reload',
    !!afterReload && Math.abs(afterReload.musicVolume - 0.95) < 1e-6 && markerGone,
    afterReload ? `musicVolume=${afterReload.musicVolume} reloaded=${markerGone}` : 'no audio probe',
  );
```

---

## R4 — El spec describe un harness que ya no existe

**Archivo:** `docs/superpowers/specs/2026-10-25-pause-volume-controls-design.md`.

Dos lugares quedaron desfasados:

1. **§6.1, punto 5** dice (aproximadamente) que tras el click en `+` se asserta que el
   `localStorage` quedó en `0.95`. El harness **no** asserta eso: al final de la ronda
   de botones el valor vuelve a 0.9 y el storage se lee en 0.9/0.85/0.8. El 0.95 del
   storage lo asserta el check **del reload** (el valor que se deja antes de recargar).
   Corregí el punto 5 para que diga la verdad.
2. **§8, la tabla de archivos tocados**, sigue diciendo que el harness pasa de
   **"(12 → 13)"**. Ahora pasa de 12 a **15**. Corregí ese número.

Revisá el §6.1 completo de arriba abajo y dejalo describiendo **exactamente** lo que
hace el harness hoy (los seis botones, los valores intermedios, las dos fases, las
ganancias aplicadas, el reload con el marcador, y el conteo final de checks).

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Con el preview arriba (4173 si está libre, si no 4174):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-volumes-wave2
```

**Criterio: 15/15**, y **tres corridas seguidas** limpias (el flake lo cerró el round 1:
no lo rompas).

El detalle de la fila de los volúmenes tiene que mostrar los valores intermedios
(`up 95%/90%/85%`).

Después:

```powershell
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html" aimcheck-volumes-wave2-single
```

**Criterio:** 15/15 contra `file://` · `npm run verify` OK · el tamaño del HTML en bytes.

Cerrá el servidor `vite preview` cuando termines.

---

## Reporte

**Agregá** al final de `final-fix-report.md` una sección `## Fix wave round 2` con los 4
cambios (archivo:línea) y la evidencia de la verificación.

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
