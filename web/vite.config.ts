import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The engine is used from its TypeScript source (no build step), so the viewer, the Web Worker and the tests run the same code
// the server runs.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@cosmica/engine': path.resolve(__dirname, '../engine/src/index.ts'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    fs: { allow: ['..'] },
    // Docker on a Mac reports file changes late or not at all on a mounted folder; polling is slower but sure
    watch: process.env['CHOKIDAR_USEPOLLING'] ? { usePolling: true, interval: 300 } : {},
  },
  worker: { format: 'es' },
  build: { target: 'es2023', sourcemap: true },
  test: { environment: 'node', include: ['test/**/*.test.ts', 'test/**/*.test.tsx'] },
});
