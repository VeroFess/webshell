import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      },
      '/ws/control': {
        target: 'ws://127.0.0.1:3000',
        ws: true
      },
      '/ws/term': {
        target: 'ws://127.0.0.1:3000',
        ws: true
      }
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 4173
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true
  }
});
