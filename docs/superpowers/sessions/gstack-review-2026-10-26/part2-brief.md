# gstack-review — PARTE 2 (las 4 decisiones que aprobó el usuario)

**Repo:** `F:\AI\MM\void-hunter-3d`.
**Contexto:** `F:\AI\MM\void-hunter-3d\.superpowers\sdd\gstack-review-2026-10-26\candidate.md`.
**Brief de la wave anterior (ya aplicada):** `fix-brief.md`.

Cuatro cambios que el usuario aprobó explícitamente. Aplicá los 4 + los 4 checks nuevos.

**Archivos a tocar:** `src/core/Input.ts`, `src/main.ts`, `src/render/Crosshair.ts`,
`src/core/Game.ts`, `tools/aim-check.mjs`, `README.md`. Nada más.

---

# P1 — El dash con Shift vuelve a funcionar  (1 línea)

**Archivo:** `src/core/Input.ts`, handler `onKeyDown` (alrededor de la línea 64).

Hoy:

```ts
      if (k === 'Shift') {
        if (!this.shiftDownAt) this.shiftDownAt = performance.now() / 1000;
      }
```

`shiftDownAt` arranca en **-1** (el sentinel de "no apretado", que usan `onKeyUp` y
`onBlur`) y `!(-1)` es `false` → la marca de tiempo **nunca** se guarda →
`consumeDash()` devuelve siempre `false` → **el dash y la propulsion nunca funcionan**,
aunque el README los documente.

Reemplazá por:

```ts
      if (k === 'Shift') {
        // `-1` is the "not pressed" sentinel (onKeyUp and onBlur reset it), so
        // the guard has to be `< 0`: `!(-1)` is false, the timestamp was never
        // recorded, and the dash silently never fired.
        if (this.shiftDownAt < 0) this.shiftDownAt = performance.now() / 1000;
      }
```

> **No toques** `consumeDash()`: su lógica (`held >= PLAYER_CLICK_VS_HOLD_THRESHOLD_S`
> → propulsion, `held > 0.02` → dash) es la que el README documenta.

---

# P2 — Gatear el hook de debug con `?capture=1`

**Archivo:** `src/main.ts`, al final de `boot()`.

Hoy la sonda de test viaja en el artefacto que abre el jugador:

```ts
  // Expose for the playtest harness / debugging.
  (window as unknown as { voidHunter: Game }).voidHunter = game;
```

Reemplazá por:

```ts
  // Expose for the playtest harness / debugging — but only when the harness
  // asks for it. The artifact the player opens by double-click has no reason
  // to carry a test surface.
  if (new URLSearchParams(window.location.search).has('capture')) {
    (window as unknown as { voidHunter: Game }).voidHunter = game;
  }
```

**Consecuencia que hay que arreglar en el mismo change:** el harness tiene que pedir la
sonda siempre, también en la corrida contra `file://`.

- En `tools/aim-check.mjs`, la URL de `file://` tiene que llevar el flag. Buscá dónde
  el harness arma la URL del single-file y sumale `?capture=1` (un query en una URL
  `file://` funciona ✓).
- En `README.md`, la sección "Verificación" tiene el comando con la URL `file://`:
  sumale `?capture=1` ✓.
- Verificá con `Select-String` que **ninguna** invocación del harness quede sin el flag.

---

# P3 — El crosshair usa el rojo de la paleta

**Archivo:** `src/render/Crosshair.ts` (+ `src/render/FieldRenderer.ts` si hace falta).

El reticle está pintado con un `'#ff3b3b'` hardcodeado, fuera de la paleta del juego. La
paleta tiene la entrada correcta: `PALETTE.r` = `[255, 60, 40]` ("danger red / hit
flash") ✓ — o sea, **sigue siendo rojo** ✓ (que es lo que pidió el usuario), pero ahora
sale del mismo lugar que el resto de los colores ✓.

**a)** En `src/render/Crosshair.ts`, importá la paleta:

```ts
import { css, PALETTE } from '../core/palette';
```

y reemplazá las dos apariciones del color hardcodeado:

```diff
-  g.strokeStyle = '#ff3b3b';
-  g.fillStyle = '#ff3b3b';
+  // The palette's danger red, so the reticle belongs to the same palette as
+  // every other colour in the game (and stays red when the theme rotates).
+  const reticle = css(PALETTE.r);
+  g.strokeStyle = reticle;
+  g.fillStyle = reticle;
```

> `css(rgb)` devuelve `rgb(255, 60, 40)` ✓ y el canvas lo acepta ✓.

**b)** Si el archivo importa la paleta de otra forma, no dupliques el import ✓.

---

# P4 — Los 4 checks que faltaban

**Archivo:** `tools/aim-check.mjs`.

Ya hay 16 checks. Este change los lleva a **20**. Todos al final del `main()`, después
del check `no page errors after the reload` ✓ (en ese orden, porque cada uno depende
del estado que dejó el anterior).

## P4a — Un `localStorage` corrupto cae a los defaults

```js
  // ---- A corrupt persisted mix must fall back to the defaults.
  await page.evaluate(() => localStorage.setItem('vh3d.volumes', '{"music":"nope","sfx":'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await waitUntilChanged(
    async () => {
      const a = await readMix();
      return !!a && Math.abs(a.musicVolume - 0.9) < 1e-6;
    },
    false,
  );
  const corruptMix = await readMix();
  check(
    'a corrupt persisted mix falls back to the defaults',
    !!corruptMix &&
      Math.abs(corruptMix.musicVolume - 0.9) < 1e-6 &&
      Math.abs(corruptMix.sfxVolume - 0.85) < 1e-6 &&
      Math.abs(corruptMix.masterVolume - 0.8) < 1e-6,
    corruptMix
      ? `music=${corruptMix.musicVolume} sfx=${corruptMix.sfxVolume} master=${corruptMix.masterVolume}`
      : 'no audio probe',
  );
```

## P4b — Perder el foco o salir de la ventana corta el control del puntero

```js
  // ---- Losing focus or leaving the window ends pointer control.
  const cursorHeld = await page.evaluate(() => document.body.classList.contains('vh-cursor-hidden'));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await sleep(200);
  const cursorAfterBlur = await page.evaluate(() => document.body.classList.contains('vh-cursor-hidden'));
  await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerleave')));
  await sleep(200);
  const cursorAfterLeave = await page.evaluate(() => document.body.classList.contains('vh-cursor-hidden'));
  check(
    'losing focus or leaving the window ends pointer control',
    cursorHeld === true && cursorAfterBlur === false && cursorAfterLeave === false,
    `held=${cursorHeld} afterBlur=${cursorAfterBlur} afterLeave=${cursorAfterLeave}`,
  );
```

> Este check necesita el juego **corriendo** con el puntero sobre la página: por eso va
> después del reanudar ✓. Después del `blur` el puntero queda inactivo → el resto del
> harness que dependa del puntero (el crosshair) tiene que **volver a mover el mouse**
> antes de seguir ✓ — agregá un `await page.mouse.move(...)` al final de este check para
> dejar el puntero activo de nuevo ✓.

## P4c — El puntero fuera del canvas se clampea al borde

```js
  // ---- The pointer outside the canvas clamps to its edge.
  await page.mouse.move(box.x - 40, box.y + box.height / 2);
  await sleep(300);
  const clamped = await page.evaluate(() => window.voidHunter?.debug?.crosshair?.() ?? null);
  check(
    'the pointer clamps to the canvas edge',
    !!clamped &&
      clamped.x >= -2 &&
      clamped.x <= box.width + 2 &&
      clamped.y >= -2 &&
      clamped.y <= box.height + 2,
    clamped
      ? `x=${clamped.x.toFixed(1)} y=${clamped.y.toFixed(1)} (canvas ${box.width}x${box.height})`
      : 'no crosshair probe',
  );
```

> El NDC clampeado a [-1,1] es lo que hace que esto funcione: sin el clamp, el punto
> proyectado caería fuera del frustum y la mira desaparecería ✓.

## P4d — El aim **pega**, no interpola

```js
  // ---- The aim snaps: the first value it takes is already the final one.
  // With the old smoothing the aim would pass through intermediate angles, and
  // the first value it took would differ from the settled one.
  const readAimDeg = async () =>
    (await page.evaluate(() => window.voidHunter?.debug?.aim?.() ?? null))?.aimDeg ?? null;
  const aimBefore = await readAimDeg();
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.24, { steps: 1 });
  const aimFirst = await waitUntilChanged(readAimDeg, aimBefore, 2000);
  await sleep(500);
  const aimSettled = await readAimDeg();
  check(
    'the aim snaps instead of easing',
    aimFirst !== null && aimSettled !== null && Math.abs(angDiff(aimFirst, aimSettled)) < 0.5,
    `first=${aimFirst === null ? 'n/a' : aimFirst.toFixed(2)}° settled=${aimSettled === null ? 'n/a' : aimSettled.toFixed(2)}°`,
  );
```

> `angDiff` ya existe en el harness ✓. El mouse tiene que haber vuelto a estar sobre el
> canvas (el check anterior lo dejó afuera) → el `page.mouse.move` de este check lo
> devuelve ✓.

---

# El check de los píxeles del reticle

El especialista de testing señaló que el check del crosshair compara el **centro
proyectado**, no los píxeles dibujados: una textura en blanco pasaría el check.

Leer los píxeles de la pantalla desde el harness exigiría un decodificador de PNG que el
proyecto no tiene, y la canvas WebGL no conserva el buffer de dibujo. Lo que **sí** es
verificable sin decodificador: que la **textura** del reticle tenga contenido (no sea
un canvas en blanco) y que el sprite esté visible y en pantalla.

**a) En `src/render/Crosshair.ts`**, agregá un método que cuente los píxeles opacos de la
textura (se calcula una sola vez, al construir el reticle):

```ts
  /**
   * How many pixels of the reticle texture are actually painted. A blank
   * texture would still project to the right screen position, so the harness
   * needs to know there is something to see.
   */
  get opaquePixels(): number {
    return this.paintedPixels;
  }
```

y calcúlalo en el constructor, leyendo el canvas que ya se usa para pintar la textura:

```ts
    const ctx = g.getContext('2d');
    let painted = 0;
    if (ctx) {
      const data = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1;
    }
    this.paintedPixels = painted;
```

(declarando `private paintedPixels = 0;` como campo de la clase).

**b) En `src/core/Game.ts`**, en el probe `crosshair:`, sumá el campo:

```diff
       crosshair: (): { x: number; y: number; visible: boolean; painted: number } => {
         const sp = this.field.crosshair.object;
         const v = this._v2.set(sp.position.x, sp.position.y, sp.position.z).project(this.rig.camera);
         const r = this.canvas.getBoundingClientRect();
         return {
           x: (v.x * 0.5 + 0.5) * r.width,
           y: (-v.y * 0.5 + 0.5) * r.height,
           visible: sp.visible,
+          painted: this.field.crosshair.opaquePixels,
         };
       },
```

**c) En `tools/aim-check.mjs`**, en el check `crosshair tracks the mouse`, sumá la
condición de los píxeles:

```js
      !!ch &&
      ch.visible &&
      chErr < 3 &&
      ch.painted > 200 &&
```

> Un reticle de 128×128 con 4 brazos de 7 px tiene del orden de 700-900 píxeles
> pintados; 200 es un piso holgado ✓.

**Anotá en el reporte** que el check prueba la textura y la posición, **no** los píxeles
de la pantalla (haría falta un decodificador de PNG), y por qué.

---

# Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Con el preview arriba (4173 si está libre, si no 4174):

```powershell
node tools/aim-check.mjs "http://localhost:<PUERTO>/?capture=1" aimcheck-p2
```

**Criterio: 20/20** (16 + los 4 nuevos: el storage corrupto, el blur/leave, el clamp y
el snap del aim ✓ — el del crosshair es una condición dentro de un check existente, no
un check nuevo ✓).

**Corré el aim-check TRES veces seguidas**: los checks nuevos tocan el timing y el
estado del puntero (el `blur` apaga el control del puntero y hay que reactivarlo).

```powershell
node tools/playtest.mjs "http://localhost:<PUERTO>/?capture=1" playtest-p2
npm run single
npm run verify
node tools/aim-check.mjs "file:///F:/AI/MM/void-hunter-3d/void-hunter-3d.html?capture=1" aimcheck-p2-single
```

**Criterio:** playtest **0 errores, 0 warnings** · `npm run verify` OK · aim-check
**20/20** contra `file://` (**con el `?capture=1`**, que es lo nuevo) · el tamaño del
HTML en bytes.

Cerrá el servidor `vite preview` cuando termines.

---

# Reporte

Escribí el reporte en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\gstack-review-2026-10-26\part2-report.md`
con:
- los 5 cambios (P1-P4 + el del crosshair) y los 4 checks nuevos, con archivo:línea,
- la evidencia (las tres corridas de 20/20, el playtest, el verify, el tamaño del HTML),
- **la limitación del check de los píxeles** (textura, no pantalla), y
- qué quedó SIN aplicar (el layout de los popups del HUD y el `hideRest` de las balas:
  ambos sin cobertura automática → quedan como deuda declarada).

En el chat devolvé SOLO: status, resumen de una línea de los tests, y concerns.
