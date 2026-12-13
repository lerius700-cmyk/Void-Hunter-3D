/**
 * Ambient module declarations for non-code assets.
 *
 * Vite resolves an asset import to its URL — or, when the file is under
 * `build.assetsInlineLimit`, to a `data:` URI. That limit is set to 100 MB in
 * `vite.config.ts` precisely so the OST Opus can ride along inside the
 * single-file build with zero external references.
 */
declare module '*.mp3' {
  const url: string;
  export default url;
}

/**
 * The OST is Opus: at 128 kbps it holds more of the source's bandwidth than
 * MP3 at the same rate, which matters because the master is a 24-bit file with
 * real content past 18 kHz.
 */
declare module '*.opus' {
  const url: string;
  export default url;
}
