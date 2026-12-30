import { defineConfig } from 'vite';
/** 把 Node 伺服器打包成單一檔案 dist-server/server.js */
export default defineConfig({ publicDir: false, build: { ssr: 'server/node/server.ts', outDir: 'dist-server', emptyOutDir: true, target: 'node22' } });
