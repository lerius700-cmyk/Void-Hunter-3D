/**
 * Sanity check: is the shipped HTML still a single self-contained file?
 *
 * Cheap insurance after any code change. A stray asset — a font, a favicon,
 * a texture someone forgot about — silently turns the double-click build back
 * into something that only works next to its source tree, and the failure
 * mode on another machine is a blank page with no obvious cause.
 *
 * Usage:  node tools/verify-single.mjs
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'void-hunter-3d.html');

let html;
let size;
try {
  html = await readFile(FILE, 'utf8');
  ({ size } = await stat(FILE));
} catch {
  console.error(`no existe ${FILE} — corré \`npm run single\` primero`);
  process.exit(1);
}

const scripts = [...html.matchAll(/<script\b/g)].length;
const styles = [...html.matchAll(/<style\b/g)].length;
const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
// A <link> is fine as long as its href is a data: URI — the inline SVG
// favicon is exactly that. What breaks the single-file promise is a <link>
// pointing at a file on disk.
const linksToFiles = links.filter((l) => !/href="data:/i.test(l));

// Anything src/href that is not an anchor, a data: URI or an http(s) URL
// would make the file read from disk at runtime.
const external = [...html.matchAll(/(?:src|href)="(?!#|data:|https?:)[^"]+"/g)].map(
  (m) => m[0],
);

console.log(`archivo      ${(size / 1024).toFixed(0)} KB`);
console.log(`<script>     ${scripts}`);
console.log(`<style>      ${styles}`);
console.log(`<link>       ${links.length}${linksToFiles.length ? ' (con href a archivo)' : ' (inline)'}`);
console.log(`externos     ${external.length}${external.length ? ': ' + external.join(', ') : ''}`);

const problems = [];
if (external.length) problems.push('tiene referencias a archivos externos');
if (scripts !== 1) problems.push(`esperaba 1 <script>, hay ${scripts}`);
if (linksToFiles.length) problems.push(`esperaba 0 <link> a archivo, hay ${linksToFiles.length}`);
if (size < 300_000) problems.push('el bundle se ve truncado');

if (problems.length) {
  console.error('\nFALLA — ' + problems.join('; '));
  process.exit(1);
}
console.log('\nOK — autocontenido');
