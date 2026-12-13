# Task 5 — Cursor del SO oculto + la mira 3D lo reemplaza

**Status:** DONE

## Changes made
- `src/core/Input.ts:116` — se agregó el handler `onPointerLeave`, que limpia `this.pointer.active` cuando el puntero abandona la página.
- `src/core/Input.ts:130` — se registró `document.addEventListener('pointerleave', onPointerLeave)` después de `el.addEventListener('contextmenu', onContext)`.
- `src/core/Input.ts:141` — se agregó el detach correspondiente `() => document.removeEventListener('pointerleave', onPointerLeave)` al final de `this.detach.push(...)`.
- `src/core/Game.ts:91` — se agregó el campo privado `cursorHidden`.
- `src/core/Game.ts:350` — `render()` llama a `this.syncCursorVisibility()` inmediatamente después de `const t = this.clockT;`.
- `src/core/Game.ts:375` — se agregó `syncCursorVisibility()`, que alterna la clase `vh-cursor-hidden` en `document.body` solo cuando el estado cambia.
- `src/ui/hud.css:619` — se agregaron al final del archivo las reglas `body.vh-cursor-hidden`, `body.vh-cursor-hidden .vh-canvas { cursor: none; }` y la red de seguridad `body.vh-cursor-hidden .vh-hud__toggle { cursor: pointer; }`.
- `docs/superpowers/progress.log` — se registró `task 5 hidden os cursor complete, 2026-10-25T04:34:17`.
- `.superpowers/trash/_trash_tmp-cursor.mjs` — el script temporal del probe quedó movido al trash (no se borró ningún archivo).

## Validation run and observed results
- `npx tsc --noEmit` → exit 0, sin output.
- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 47 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                   2.08 kB │ gzip:     1.09 kB
  dist/assets/style-DzhldWQY.css   15.28 kB │ gzip:     3.60 kB
  dist/assets/three-7bhRIAot.js   490.46 kB │ gzip:   126.11 kB
  dist/assets/index-Dolu0-f7.js 8,995.28 kB │ gzip: 6,656.76 kB
  ✓ built in 1.97s
  ```
- `node tools/tmp-cursor.mjs 'http://localhost:4173/?capture=1'` → probe PASS:
  ```json
  {
    "over": {
      "hidden": true,
      "cursor": "none"
    },
    "outside": {
      "hidden": false,
      "cursor": "auto"
    },
    "leaveMode": "natural page.mouse.move(-5, -5)",
    "errors": []
  }
  ```
  El `pointerleave` se produjo de forma natural con `page.mouse.move(-5, -5)`; no fue necesario disparar un evento sintético.
- Preview server: arrancado en `http://localhost:4173/?capture=1` y cerrado al terminar (el proceso que escuchaba en 4173 fue detenido).

## Assumptions
- `none`

## Blockers / remaining risks
- none

## Fix round 1/5

- F1 — `src/core/Input.ts:88-91` — el handler `onBlur` ahora limpia `this.pointer.active` (con el comentario explicativo), de modo que perder el foco de la ventana también termina el control del puntero aunque `pointerleave` no dispare.
- F2 — `src/core/Game.ts:929-930` — `dispose()` ahora quita la clase `vh-cursor-hidden` de `document.body`, porque el `<body>` sobrevive al juego.

### Validation after the fix
- `npx tsc --noEmit` → exit 0, sin output
- `npx vite build` → exit 0:
  ```
  vite v5.4.21 building for production...
  transforming...
  ✓ 47 modules transformed.
  rendering chunks...
  computing gzip size...
  dist/index.html                   2.08 kB │ gzip:     1.09 kB
  dist/assets/style-DzhldWQY.css   15.28 kB │ gzip:     3.60 kB
  dist/assets/three-7bhRIAot.js   490.46 kB │ gzip:   126.11 kB
  dist/assets/index-i3_YjbUb.js 8,995.36 kB │ gzip: 6,656.78 kB
  ✓ built in 1.98s
  ```
- probe → PASS (script temporal copiado desde `.superpowers/trash/_trash_tmp-cursor.mjs` a `tools/tmp-cursor.mjs`, ejecutado y devuelto al trash):
  ```json
  {
    "over": {
      "hidden": true,
      "cursor": "none"
    },
    "outside": {
      "hidden": false,
      "cursor": "auto"
    },
    "leaveMode": "natural page.mouse.move(-5, -5)",
    "errors": []
  }
  ```
- blur → PASS, el disparo sintético `window.dispatchEvent(new Event('blur'))` limpió la clase:
  ```json
  {
    "beforeBlur": {
      "hidden": true,
      "cursor": "none"
    },
    "afterBlur": {
      "hidden": false,
      "cursor": "auto"
    }
  }
  ```
- Preview server: `http://localhost:4173/?capture=1`, cerrado al terminar (proceso que escuchaba en 4173 detenido).
- No se aplicó el gateo del cursor por fase, según lo indicado en `task-5-fix-1.md`.
