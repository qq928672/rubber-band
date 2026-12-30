/** 由 client/public/icon.svg 產生 PNG 圖示(Android 安裝與 iPhone 主畫面需要)。改圖示後執行:node scripts/icons.mjs */
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';
const svg = readFileSync('client/public/icon.svg', 'utf8'), square = svg.replace(' rx="28"', ''), b = await launch();
// maskable 會被裁成圓形,圖案縮到中間 80% 的安全區
for (const [name, size, src, k] of [['icon-192', 192, svg, 1], ['icon-512', 512, svg, 1], ['icon-180', 180, square, 1], ['icon-mask', 512, square, 0.8]]) {
  const p = await b.newPage(); await p.setViewport({ width: size, height: size });
  await p.setContent(`<body style="margin:0;background:${k < 1 ? '#2f5a48' : 'transparent'};display:grid;place-items:center;height:100vh"><div style="width:${size * k}px;height:${size * k}px">${src}</div>`);
  await p.screenshot({ path: `client/public/${name}.png`, omitBackground: true }); await p.close();
}
await b.close();
