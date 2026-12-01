import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The listener page, built on its own with relative paths into out/listen (index.html and assets/), which the
// stream server reads once and serves from memory. hls.js becomes a lazily loaded chunk in out/listen/assets.
export default defineConfig({
  root: resolve('src/renderer/listen'),
  base: './',
  publicDir: false,
  build: { outDir: resolve('out/listen'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, modulePreload: { polyfill: false }, reportCompressedSize: false },
});
