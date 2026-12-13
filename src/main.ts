/**
 * VOID HUNTER 3D — entry point.
 *
 * Boots the game, wires first-gesture audio unlock, and fails loudly (but
 * gracefully) if WebGL is unavailable.
 */
import { Game } from './core/Game';
import './ui/hud.css';

const container = document.getElementById('app');

function fatal(msg: string, detail?: string): void {
  const box = document.createElement('div');
  box.className = 'vh-fatal';
  box.innerHTML =
    `<h1>VOID HUNTER</h1><p>${msg}</p>` +
    (detail ? `<pre>${detail.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] as string)}</pre>` : '');
  document.body.appendChild(box);
  console.error('[void-hunter-3d]', msg, detail ?? '');
}

function hasWebGL2(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

async function boot(): Promise<void> {
  if (!container) {
    fatal('Missing #app root element.');
    return;
  }
  if (!hasWebGL2()) {
    fatal(
      'This game needs WebGL 2. Try a current Chrome, Edge, Firefox or Safari, and make sure hardware acceleration is enabled.',
    );
    return;
  }

  let game: Game;
  try {
    game = new Game(container);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? (err.stack ?? '') : '';
    fatal('Failed to initialize the renderer.', `${msg}\n${stack}`);
    return;
  }

  await game.start();

  // Expose for the playtest harness / debugging — but only when the harness
  // asks for it. The artifact the player opens by double-click has no reason
  // to carry a test surface.
  if (new URLSearchParams(window.location.search).has('capture')) {
    (window as unknown as { voidHunter: Game }).voidHunter = game;
  }
}

void boot();
