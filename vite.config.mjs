import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// LiteConvert renderer build configuration.
// The renderer is built with relative base so it can be loaded from file:// in Electron.
export default defineConfig({
  plugins: [react()],
  base: './',
  root: fileURLToPath(new URL('./', import.meta.url)),
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url))
    }
  },
  build: {
    outDir: 'dist/renderer',
    emptyOutDir: true,
    target: 'es2021',
    chunkSizeWarningLimit: 1200
  },
  server: {
    port: 5173,
    strictPort: true
  }
});
