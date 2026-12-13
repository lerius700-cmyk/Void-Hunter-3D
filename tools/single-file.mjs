/**
 * Build the game into ONE self-contained .html.
 *
 * Runs the vite build itself (so SINGLE_FILE=1 is set without needing
 * cross-env) and then folds dist/index.html into a single file.
 *
 * Why this exists: the player is not going to run `npm run dev`. They double
 * click a file. Everything the game needs — shaders, audio, geometry, fonts
 * (system stack only) — is already procedural, so once the JS and CSS are
 * inlined there is genuinely nothing left to fetch.
 *
 * Usage:
 *   node tools/single-file.mjs
 */
import { readFile, writeFile, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'void-hunter-3d.html');

/**
 * A classic <script> body is parsed as HTML first, so a literal `</script>`
 * anywhere in the JS would close the tag early. Nothing in the game contains
 * one today (the GLSL is all template strings), but escaping it is free and
 * turns a future shader into a five-minute mystery instead of a silent break.
 */
function guard(js) {
  return js.replace(/<\/script/gi, '<\\/script');
}

/**
 * `String.replace(search, replacement)` gives `$&`, `$'` and `` $` `` special
 * meaning in the replacement — and a 700 KB three.js bundle definitely
 * contains those sequences. Passing a *function* as the replacement makes the
 * text literal. Every inline below uses this.
 */
const literal = (text) => () => text;

function runVite() {
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const r = spawnSync(process.execPath, [vite, 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, SINGLE_FILE: '1' },
  });
  if (r.status !== 0) throw new Error(`vite build failed (exit ${r.status})`);
}

async function fold() {
  const htmlPath = path.join(DIST, 'index.html');
  let html = await readFile(htmlPath, 'utf8');

  // ---- CSS.
  const cssLinks = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*>/g)];
  for (const [tag] of cssLinks) {
    const href = /href="([^"]+)"/.exec(tag)?.[1];
    if (!href) continue;
    const css = await readFile(path.join(DIST, href), 'utf8');
    html = html.replace(tag, literal(`<style>\n${css}\n</style>`));
  }

  // ---- JS. The single-file build emits exactly one classic script.
  const scriptTags = [...html.matchAll(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g)];
  if (scriptTags.length !== 1) {
    throw new Error(
      `expected 1 external script, found ${scriptTags.length} — ` +
        'did the build emit a single IIFE bundle?',
    );
  }
  const [fullTag, src] = scriptTags[0];
  const js = await readFile(path.join(DIST, src), 'utf8');
  html = html.replace(fullTag, literal(`<script>\n${guard(js)}\n</script>`));

  /*
   * `type="module"` is implicitly deferred: the browser holds it until the
   * document is parsed. Inlining it as a CLASSIC script throws that away — it
   * would run inside <head>, before <div id="app"> exists, and the first
   * appendChild blows up on null. `defer` does not apply to inline scripts, so
   * the only way to keep the deferral is to physically move the tag to the end
   * of <body>.
   */
  const inlined = /<script>\n[\s\S]*?\n<\/script>/.exec(html);
  if (inlined) {
    html = html
      .replace(inlined[0], literal(''))
      .replace(/<\/body>/, literal(`${inlined[0]}\n  </body>`));
  }

  // ---- Nothing may still point at a file on disk.
  const leftovers = [...html.matchAll(/(?:src|href)="(?!#|data:)([^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => !u.startsWith('http'));
  if (leftovers.length) {
    throw new Error(`still references external files: ${leftovers.join(', ')}`);
  }

  await writeFile(OUT, html, 'utf8');
  const { size } = await stat(OUT);
  console.log(`\nsingle-file build -> ${OUT}`);
  console.log(`  ${(size / 1024).toFixed(0)} KB · 0 external references`);
}

async function main() {
  runVite();
  await fold();
}

main().catch((e) => {
  console.error('SINGLE-FILE BUILD FAILED:', e.message);
  process.exitCode = 1;
});
