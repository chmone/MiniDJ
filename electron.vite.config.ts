import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Preloads build to out/preload/*.mjs (ESM), so every BrowserWindow uses sandbox: false.
export default defineConfig({
  main: { build: { rollupOptions: { input: { index: resolve('src/main/index.ts') } } } },
  preload: { build: { rollupOptions: { input: { engine: resolve('src/preload/engine.ts'), ui: resolve('src/preload/ui.ts') } } } },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    build: { rollupOptions: { input: { engine: resolve('src/renderer/engine/index.html'), hud: resolve('src/renderer/hud/index.html'), guide: resolve('src/renderer/guide/index.html'), settings: resolve('src/renderer/settings/index.html') } } },
    worker: { format: 'es' },
  },
});
