# Task 5 — Fix round 1/5

Contexto común: `brief-00-common.md`. Requisitos originales: `task-5-brief.md`.
Reporte original: `task-5-report.md`.

La revisión encontró 2 cosas para arreglar y 1 que **no** hay que tocar (está al final,
marcada "NO HACER"). Aplicá los 2 cambios, re-verificá, y **agregá** una sección de fix
al final de `task-5-report.md`.

No cambies nada más. No toques `src/core/Input.ts` fuera del handler `onBlur`.

---

## F1 — Importante: `onBlur` deja el puntero "activo"

**Archivo:** `src/core/Input.ts`, handler `onBlur` (alrededor de la línea 85).

Hoy:

```ts
    const onBlur = () => {
      this.keys.clear();
      this.pointer.down = false;
      this.firing = false;
      this.laserHeld = false;
      this.shiftDownAt = -1;
      this.isBoosting = false;
    };
```

El problema: `pointerleave` no siempre dispara cuando la ventana pierde el foco (un
Alt+Tab, o cambiar de aplicación). Entonces `pointer.active` queda en `true` con las
coordenadas NDC viejas, y la nave sigue persiguiendo un puntero que ya no está — y el
cursor del SO queda oculto.

Agregá la línea:

```ts
    const onBlur = () => {
      this.keys.clear();
      this.pointer.down = false;
      // Losing focus ends pointer control too: `pointerleave` does not always
      // fire when the window is unfocused, and a stale NDC would keep the ship
      // chasing a cursor that is not there.
      this.pointer.active = false;
      this.firing = false;
      this.laserHeld = false;
      this.shiftDownAt = -1;
      this.isBoosting = false;
    };
```

---

## F2 — Menor: `dispose()` deja la clase pegada en el `<body>`

**Archivo:** `src/core/Game.ts`, método `dispose()` (alrededor de la línea 927).

Hoy empieza así:

```ts
  dispose(): void {
    this.running = false;
    for (const d of this.disposers) d();
```

Agregá la línea:

```ts
  dispose(): void {
    this.running = false;
    // The cursor-hidden class lives on <body>, which outlives the game.
    document.body.classList.remove('vh-cursor-hidden');
    for (const d of this.disposers) d();
```

---

## NO HACER — "gatear el cursor por fase"

Un revisor propuso que `syncCursorVisibility()` mirara la fase (`this.pointerOwned`) y
sólo ocultara el cursor durante el juego. **No lo hagas.**

Razón: por spec, la mira 3D es visible en **todas** las fases (incluido el título,
victoria y game-over) mientras el puntero esté sobre la página. La Task 6, que es la
siguiente, agrega esa mira en todas las fases. Con la Task 6 aplicada, el cursor del
sistema queda **siempre** reemplazado por el reticle, así que ocultarlo en todas las
fases es exactamente lo correcto. Gatear por fase dejaría el cursor del sistema
visible en los menús mientras la mira 3D también está — dos punteros a la vez.

El término "sin feedback de puntero" que menciona el revisor desaparece en la Task 6:
la mira aparece en todas las fases por diseño.

---

## Verificación (obligatoria)

```powershell
Set-Location 'F:\AI\MM\void-hunter-3d'
npx tsc --noEmit
npx vite build
```

Y el probe de la Task 5 (el script quedó en `.superpowers/trash/_trash_tmp-cursor.mjs`;
**copialo** a `tools/tmp-cursor.mjs` — el borrado está bloqueado — y corrélo):

```powershell
Copy-Item '.\.superpowers\trash\_trash_tmp-cursor.mjs' '.\tools\tmp-cursor.mjs' -Force
node .\tools\tmp-cursor.mjs
```

Los valores tienen que seguir dando:

| Momento | `vh-cursor-hidden` | `cursor` del canvas |
|---|---|---|
| Puntero sobre el canvas | `true` | `"none"` |
| Puntero fuera de la ventana | `false` | `"auto"` |

`errors` debe ser `[]`.

**Sumá una comprobación del fix de F1:** con el canvas enfocado, hacé
`page.evaluate(() => window.dispatchEvent(new Event('blur')))` y verificá que
`document.body.classList.contains('vh-cursor-hidden')` pasa a `false` (o sea, que
`pointer.active` se limpió al perder el foco). Si ese disparo sintético no funciona en
el harness, anotá en el reporte que no se pudo verificar y seguí.

Cerrá el servidor `vite preview` cuando termines.

---

## Reporte

**Agregá** al FINAL de `task-5-report.md` una sección:

```md
## Fix round 1/5

- F1 — <qué cambiaste, archivo:línea>
- F2 — <...>

### Validation after the fix
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → exit 0
- probe → <salida literal>
- blur → <salida literal>
```

**En el chat devolvé SOLO:** status, un resumen de una línea de los tests, y los concerns.
