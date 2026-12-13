# Task 5 — Cursor del SO oculto + la mira 3D lo reemplaza

**Contexto:** `brief-00-common.md` (leelo primero). Esta task esconde el cursor del
sistema operativo mientras el puntero está sobre la página (la mira 3D, que llega en la
Task 6, pasa a ser el indicador) y hace que el puntero deje de "controlar" la nave cuando
sale de la ventana.

**Scope:** `src/core/Input.ts`, `src/core/Game.ts`, `src/ui/hud.css`.
**Fuera de scope:** cualquier otro archivo.

---

## Step 1 — `pointerleave` limpia `pointer.active`

**Archivo:** `src/core/Input.ts`, dentro del método que registra los listeners (el bloque
`window.addEventListener(...)` / `this.detach.push(...)`, alrededor de las líneas
115-135).

Agregá el handler **junto a los demás handlers** (después de `const onContext = ...`):

```ts
    const onPointerLeave = () => {
      // Leaving the window ends pointer control: the ship stops chasing a cursor
      // that is not there, and the crosshair disappears with it.
      this.pointer.active = false;
    };
```

Registralo **después** de `el.addEventListener('contextmenu', onContext);`:

```ts
    document.addEventListener('pointerleave', onPointerLeave);
```

Y agregá su `detach` al array `this.detach.push(...)` (al final de la lista, para que
el orden del array siga el orden de los `addEventListener`):

```ts
      () => document.removeEventListener('pointerleave', onPointerLeave),
```

> **Por qué el `detach` es obligatorio (no es opcional como en el plan original):** el
> resto de listeners de esta clase se desmontan en `this.detach`. Un listener sin su
> `detach` sobrevive al `detach()` del `Input` y sigue escribiendo en `this.pointer` de
> una instancia liberada. Es el mismo patrón que el resto del archivo.

---

## Step 2 — La clase en `<body>` que oculta el cursor

**Archivo:** `src/core/Game.ts`.

**a) El campo.** Agregá un campo privado junto a los otros flags privados de la clase
(por ejemplo cerca de `private cursorHidden = false;` — ponelo donde encaje con el
estilo del archivo, pero NO dentro del constructor ni como variable local):

```ts
  /** True while the OS cursor is hidden and the spatial crosshair is shown. */
  private cursorHidden = false;
```

**b) El método.** Agregá este método a la clase `Game` (cerca de `render()`):

```ts
  /**
   * Hide the OS cursor while the pointer is inside the page and show the
   * spatial crosshair instead. The class is only touched on change — writing
   * `style.cursor` every frame is a DOM mutation per frame for nothing.
   */
  private syncCursorVisibility(): void {
    const want = this.input.pointer.active;
    if (want === this.cursorHidden) return;
    this.cursorHidden = want;
    document.body.classList.toggle('vh-cursor-hidden', want);
  }
```

**c) La llamada.** En `private render(dt: number): void`, la PRIMERA línea después de
`const t = this.clockT;`:

```ts
  private render(dt: number): void {
    const t = this.clockT;
    this.syncCursorVisibility();
```

(La Task 6 va a agregar dos líneas más en este mismo método, cerca de esta. No las
agregues vos.)

---

## Step 3 — El CSS

**Archivo:** `src/ui/hud.css`, al final del archivo:

```css
/*
 * The OS cursor is hidden while the pointer is over the game; a spatial
 * crosshair marks the aim point instead (see src/render/Crosshair.ts).
 * The HUD's own buttons keep a visible cursor — a control you cannot
 * identify is a control you will not press.
 */
body.vh-cursor-hidden,
body.vh-cursor-hidden .vh-canvas {
  cursor: none;
}

body.vh-cursor-hidden .vh-hud__toggle {
  cursor: pointer;
}
```

> La regla `.vh-hud__toggle { cursor: pointer; }` ya existe más arriba en el archivo.
> La de acá es una red de seguridad: si algún día el botón pierde su `cursor`, esta
> regla lo repone mientras el resto de la página está sin cursor.

---

## Step 4 — Typecheck y build

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Esperado: 0 errores, sin output en tsc.

---

## Step 5 — Verificación con el probe (OBLIGATORIA)

1. Comprobá el puerto 4173; si está ocupado usá 4174.
2. Arrancá `npx vite preview --port <PUERTO>` en background.
3. Escribí un script Playwright (`tools/tmp-cursor.mjs`, ESM, `import { launchChromium }
from './browser.mjs'` — ojo: el import relativo es `'./browser.mjs'` porque el archivo
vive en `tools/`) que:
   - cargue `http://localhost:<PUERTO>/?capture=1`;
   - espere el canvas;
   - mueva el mouse **sobre el canvas**;
   - espere ~500 ms;
   - lea `document.body.classList.contains('vh-cursor-hidden')` y
     `getComputedStyle(document.querySelector('canvas')).cursor`;
   - **saque el mouse de la ventana** (probá `page.mouse.move(-5, -5)`; si eso no
     dispara `pointerleave`, probá `page.evaluate(() => document.dispatchEvent(new
     PointerEvent('pointerleave')))` — en ese caso anotá que lo disparaste a mano);
   - espere ~500 ms y vuelva a leer `document.body.classList.contains(...)`;
   - cierre.

**Criterios de aceptación:**

| Momento | `body.classList.contains('vh-cursor-hidden')` | `getComputedStyle(canvas).cursor` |
|---|---|---|
| Puntero sobre el canvas | `true` | `"none"` |
| Puntero fuera de la ventana | `false` | (el valor normal, p. ej. `"default"`) |

- `errors` (si capturás `pageerror` / `console.error`) tiene que ser `[]`.
- Si el `pointerleave` no se puede disparar de forma natural en el harness, **no lo
  fuerces a mano y declares verde**: reportá lo que mediste y si el `false` posterior
  vino de un evento sintético. El evento real lo dispara el navegador cuando el
  puntero sale de la ventana.

**No borres el script** — movélo a `.superpowers/trash/` con prefijo `_trash_` (el borrado
está bloqueado).

---

## Step 6 — Registrar el progreso

```powershell
Add-Content -Encoding UTF8 -Path 'F:\AI\MM\void-hunter-3d\docs\superpowers\progress.log' -Value "task 5 hidden os cursor complete, $(Get-Date -Format s)"
```

---

## Reporte

Escribí el reporte completo en
`F:\AI\MM\void-hunter-3d\.superpowers\sdd\2026-10-24-ost-loop-volumes-crosshair\task-5-report.md`
con la estructura del brief-00. En el chat devolvé sólo: status, resumen de una línea de
los tests, y concerns.

**Criterio de "done":** tsc limpio, vite build limpio, y el probe con la clase
`vh-cursor-hidden` presente con el puntero sobre el canvas y ausente con el puntero
fuera.
