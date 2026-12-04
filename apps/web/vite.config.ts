import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// radio-kit is installed from its release tag; a local link beside this repository still works (file:../radio-kit).
const allow = [fileURLToPath(new URL('../..', import.meta.url)), fileURLToPath(new URL('../../../radio-kit', import.meta.url))];

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  // The linked radio-kit has its own node_modules: use one React.
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    chunkSizeWarningLimit: 600,
  },
  worker: { format: 'es' },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow },
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
  },
});
