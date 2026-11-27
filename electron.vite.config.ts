import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Preloads build to out/preload/*.mjs (ESM), so every BrowserWindow uses sandbox: false.
export default defineConfig({
  main: { build: { rollupOptions: { input: { index: resolve('src/main/index.ts') } } } },
  preload: { build: { rollupOptions: { input: { engine: resolve('src/preload/engine.ts') } } } },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    build: { rollupOptions: { input: { engine: resolve('src/renderer/engine/index.html') } } },
    worker: { format: 'es' },
  },
});
