import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, 'client');
export default defineConfig({
  root,
  build: {
    outDir: resolve(import.meta.dirname, 'dist'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 900,
    rollupOptions: { input: { index: resolve(root, 'index.html'), play: resolve(root, 'play.html'), spectate: resolve(root, 'spectate.html') } },
  },
  server: { host: true, port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
  plugins: [{
    name: 'clean-routes',
    configureServer(s) { s.middlewares.use((q, _r, n) => { if (q.url) q.url = q.url.replace(/^\/(play|spectate)(?=$|\?)/, '/$1.html'); n(); }); },
  }],
});
