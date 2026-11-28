import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true, // 允許同網段手機連線測試
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800, // three.js 本身約 500 kB
  },
});
