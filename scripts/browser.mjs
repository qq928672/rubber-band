/** 以本機 Chrome 開多個互相隔離的瀏覽器環境(各自獨立 storage),供實測使用。 */
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
const CH = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
export const launch = () => puppeteer.launch({ executablePath: CH, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], protocolTimeout: 60000 });
export async function phone(b, url, { w = 844, h = 390, dpr = 2, touch = true } = {}) {
  const c = await b.createBrowserContext(), p = await c.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  await p.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: touch, hasTouch: touch, isLandscape: true }); await p.goto(url, { waitUntil: 'load' }); return p;
}
export const click = (p, t) => p.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent === t || x.ariaLabel === t) && !x.disabled); if (!b) throw new Error('找不到按鈕 ' + t); b.click(); }, t);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 簡易自動駕駛:朝最近敵人瞄準並蓄力射擊,走真正的輸入路徑 */
export const autopilot = (p) => p.evaluate(() => {
  const R = window.__rf, I = R.input, read = I.read.bind(I); let t = 0;
  I.read = () => {
    const l = read(), s = R.session; if (!s || !I.enabled) return l; t++;
    const f = s.frame, me = f.players[s.me]; let b = null, d = 1e9; for (const q of f.players) if (q.id !== s.me && q.alive) { const k = Math.hypot(q.x - me.x, q.z - me.z); if (k < d) { d = k; b = q; } }
    if (b) { const y = Math.atan2(-(b.x + b.vx * d / 36 - me.x), -(b.z + b.vz * d / 36 - me.z)), e = Math.atan2(Math.sin(y - I.yaw), Math.cos(y - I.yaw)); I.yaw += Math.max(-.12, Math.min(.12, e * .2)); I.pitch += (-.4 / Math.max(d, 1) + d * .0015 - I.pitch) * .2; }
    const it = f.items.filter((i) => i.air <= 0.5 && i.y < 1).sort((p, q) => Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(q.x - me.x, q.z - me.z))[0]; let mx = Math.sin(t / 40), mz = d > 7 ? 1 : -.3;
    if (it && t % 200 < 150) { const dx = it.x - me.x, dz = it.z - me.z, l = Math.hypot(dx, dz) || 1, s = Math.sin(I.yaw), c = Math.cos(I.yaw); mx = (dx * c - dz * s) / l; mz = (-dx * s - dz * c) / l; }
    return { mx, mz, yaw: I.yaw, pitch: I.pitch, btn: (t % 62 < 44 ? 1 : 0) | (t % 300 > 296 ? 2 : 0) };
  };
});
