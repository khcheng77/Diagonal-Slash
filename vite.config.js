import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // 相對路徑：部署到 GitHub Pages 子路徑（/Diagonal-Slash/）也能載入
  server: {
    host: true, // 允許同網段手機連線測試
  },
  build: {
    target: 'es2022', // main.js 使用 top-level await（載入模型）
    // 主程式（含 three.js）約 600 kB；Rapier（含 wasm）約 4.3 MB，但它是動態載入的獨立 chunk，不影響首次顯示
    chunkSizeWarningLimit: 4500,
  },
});
