import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@outdeck/deck-model': repo('packages/deck-model/src/index.ts'),
      '@outdeck/design-model': repo('packages/design-model/src/index.ts'),
      '@outdeck/design-renderer': repo('design-renderer/web/renderer.ts'),
      '@outdeck/engine': repo('engine/web/engine.ts'),
    },
  },
  server: {
    fs: { allow: [repo('')] },
    proxy: {
      '/api': { target: process.env.VITE_API_ORIGIN || 'http://127.0.0.1:8084', changeOrigin: true },
      '/health': { target: process.env.VITE_API_ORIGIN || 'http://127.0.0.1:8084', changeOrigin: true },
    },
  },
});
