import { defineConfig } from 'vite';

/**
 * The game has to run from a bare double-click, which means `file://` — and
 * browsers refuse to load ES modules over `file://` (CORS). So the
 * single-file build drops to an IIFE bundle with dynamic imports inlined:
 * one classic <script>, no module graph, no server, no fetch.
 */
const SINGLE_FILE = process.env.SINGLE_FILE === '1';

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    // Nothing to load at runtime: inline whatever a future asset slips in.
    // The OST inlines as a data URI: the Opus is 6.3 MB and base64 pushes it
    // to 8.8 MB, so the budget has to cover that with room to spare. It is a
    // budget, not a policy: a bigger asset stays an external file and
    // `tools/single-file.mjs` fails loudly instead of silently growing the
    // bundle.
    assetsInlineLimit: 12_000_000,
    cssCodeSplit: false,
    // The OST Opus rides along inside the bundle as a data URI, which puts the
    // JS chunk at ~9 MB. The warning is noise for an intentional size.
    chunkSizeWarningLimit: 12000,
    rollupOptions: SINGLE_FILE
      ? {
          output: {
            format: 'iife',
            inlineDynamicImports: true,
            entryFileNames: 'app.js',
            assetFileNames: 'app.[ext]',
          },
        }
      : {
          output: {
            manualChunks: {
              three: ['three'],
            },
          },
        },
  },
  server: {
    port: 5173,
    host: true,
  },
});
