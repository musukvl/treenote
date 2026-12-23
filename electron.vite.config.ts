import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {},
  // Sandboxed preloads can only require Electron. Bundle all other imports.
  preload: { build: { externalizeDeps: false } },
  renderer: {},
});
