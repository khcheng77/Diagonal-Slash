import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // 相對路徑：部署到 GitHub Pages 子路徑（/Diagonal-Slash/）也能載入
  server: {
    host: true, // 允許同網段手機連線測試
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800, // three.js 本身約 500 kB
  },
});
