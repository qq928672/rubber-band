import type * as THREE from 'three';
import { SANS, make, memo } from './textures';

type G = CanvasRenderingContext2D;
const grad = (g: G, x0: number, y0: number, x1: number, y1: number, ...c: string[]) => { const q = g.createLinearGradient(x0, y0, x1, y1); c.forEach((s, i) => q.addColorStop(i / (c.length - 1), s)); return q; };

/** 洗手台檯面:淺色磨石子 */
export const terrazzo = () => memo('tz', () => make(1024, 1024, (g, w, h, r) => {
  g.fillStyle = '#bccdc9'; g.fillRect(0, 0, w, h); const col = ['#5fa6aa', '#e98a76', '#efe9da', '#94aeac', '#dcae58', '#417f8a', '#ffffff'];
  for (let i = 0; i < 1500; i++) {
    const x = r() * w, y = r() * h, s = 2 + r() * r() * 17, n = 4 + Math.floor(r() * 3), a = r() * 6.28; g.fillStyle = col[Math.floor(r() * col.length)]; g.globalAlpha = 0.35 + r() * 0.5;
    const pts = Array.from({ length: n }, (_, k) => { const b = a + (k / n) * 6.28 + (r() - 0.5) * 0.6, q = s * (0.6 + r() * 0.5); return [Math.cos(b) * q, Math.sin(b) * q]; });
    // 靠邊的碎石在對側補畫一次,重複鋪貼時看不到接縫
    for (const ox of x < 24 ? [0, w] : x > w - 24 ? [0, -w] : [0]) for (const oy of y < 24 ? [0, h] : y > h - 24 ? [0, -h] : [0]) { g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(x + ox + px, y + oy + py) : g.moveTo(x + ox + px, y + oy + py))); g.closePath(); g.fill(); }
  }
  g.globalAlpha = 1;
}, true));

/** 泡沫水灘:中間透明的水、邊緣一圈細泡沫(透明底) */
export const foam = () => memo('foam', () => make(512, 512, (g, w, _h, r) => {
  const c = w / 2; g.translate(c, c); const R = (a: number) => c * (0.84 + 0.05 * Math.sin(a * 3 + 1) + 0.045 * Math.sin(a * 5 + 2.2) + 0.02 * Math.sin(a * 9));
  const path = (k: number) => { g.beginPath(); for (let i = 0; i <= 90; i++) { const a = (i / 90) * 6.2832; g.lineTo(Math.cos(a) * R(a) * k, Math.sin(a) * R(a) * k); } g.closePath(); };
  path(1); const q = g.createRadialGradient(0, 0, 10, 0, 0, c * 0.9); q.addColorStop(0, 'rgba(120,205,222,.34)'); q.addColorStop(0.75, 'rgba(150,222,234,.42)'); q.addColorStop(1, 'rgba(235,252,255,.7)'); g.fillStyle = q; g.fill();
  g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.ellipse(-c * 0.28, -c * 0.34, c * 0.26, c * 0.07, -0.5, 0, 7); g.fill();
  for (let i = 0; i < 620; i++) { const a = r() * 6.2832, d = R(a) * (1 - r() * r() * 0.34), s = 2 + r() * r() * 15; g.fillStyle = `rgba(255,255,255,${0.35 + r() * 0.4})`; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, s, 0, 7); g.fill(); g.strokeStyle = 'rgba(122,190,205,.5)'; g.lineWidth = 1; g.stroke(); }
}));

/** 毛巾側面:一層層對摺的邊與織帶 */
export const towelSide = (i: number) => memo(`tw${i}`, () => make(256, 128, (g, w, h, r) => {
  const [a, b, c] = [['#ec7f66', '#dc6048', '#ffe9da'], ['#4fb0b4', '#33959b', '#e8f7f4'], ['#efd193', '#dcb668', '#fffaf0'], ['#7c90cc', '#6076b6', '#eef1ff']][i % 4]; g.fillStyle = a; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 2600; k++) { g.fillStyle = r() > 0.5 ? b : c; g.globalAlpha = 0.1 + r() * 0.2; g.fillRect(r() * w, r() * h, 1 + r() * 2, 2 + r() * 3); } g.globalAlpha = 1;
  g.fillStyle = c; g.globalAlpha = 0.75; g.fillRect(0, h * 0.4, w, h * 0.07); g.fillRect(0, h * 0.54, w, h * 0.07); g.globalAlpha = 1;
}, true));

export const spongeTex = () => memo('spg', () => make(256, 256, (g, w, h, r) => { g.fillStyle = '#f6cf57'; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { const s = 2 + r() * r() * 13, x = r() * w, y = r() * h; g.fillStyle = 'rgba(190,136,28,.62)'; g.beginPath(); g.ellipse(x, y, s, s * (0.6 + r() * 0.4), r() * 3, 0, 7); g.fill(); g.fillStyle = 'rgba(255,232,150,.5)'; g.beginPath(); g.ellipse(x + s * 0.2, y + s * 0.4, s * 0.8, s * 0.3, 0, 0, 7); g.fill(); } }, true));

/** 瓶身標籤:虛構品牌 */
export const bottle = (key: string, bg: string, band: string, ink: string, title: string, sub: string) => memo(`bt${key}`, () => make(1024, 512, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (const x of [w * 0.25, w * 0.75]) {
    g.fillStyle = band; g.beginPath(); g.roundRect(x - 190, h * 0.16, 380, h * 0.68, 46); g.fill(); g.textAlign = 'center'; g.fillStyle = ink; g.font = `800 112px ${SANS}`; g.fillText(title, x, h * 0.54, 330); g.font = `600 44px ${SANS}`; g.fillText(sub, x, h * 0.71, 320);
    g.strokeStyle = ink; g.lineWidth = 5; g.globalAlpha = 0.55; for (const [dx, dy, s] of [[-52, 0, 20], [0, -10, 28], [54, 4, 16]]) { g.beginPath(); g.arc(x + dx, h * 0.27 + dy, s, 0, 7); g.stroke(); } g.globalAlpha = 1;
  }
}));

export const paste = (i: number) => memo(`ps${i}`, () => make(1024, 256, (g, w, h) => {
  g.fillStyle = '#f7fbfa'; g.fillRect(0, 0, w, h); const c = i ? '#e8604c' : '#1fa38f'; g.fillStyle = c; g.beginPath(); g.moveTo(0, h * 0.7); g.bezierCurveTo(w * 0.3, h * 0.2, w * 0.6, h * 1.1, w, h * 0.45); g.lineTo(w, h); g.lineTo(0, h); g.fill(); g.fillStyle = i ? '#ffc34d' : '#8fdcc9'; g.fillRect(0, h * 0.93, w, h * 0.07);
  g.fillStyle = c; g.font = `800 120px ${SANS}`; g.textAlign = 'center'; g.fillText(i ? '草莓牙膏' : '薄荷牙膏', w * 0.52, h * 0.52);
}));

export const brushTop = () => memo('brt', () => make(1024, 96, (g, w, h) => {
  g.fillStyle = '#2fb7a6'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4fbf8'; g.fillRect(0, h * 0.42, w, h * 0.16); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, 0, w, h * 0.08);
  g.fillStyle = '#1c8f83'; for (let x = 120; x < w * 0.5; x += 34) { g.beginPath(); g.ellipse(x, h * 0.24, 9, 11, 0, 0, 7); g.ellipse(x, h * 0.78, 9, 11, 0, 0, 7); g.fill(); }
}));
export const swirl = () => memo('swl', () => make(256, 256, (g, w) => { const c = w / 2; g.fillStyle = '#f7efe0'; g.fillRect(0, 0, w, w); g.strokeStyle = '#e0a893'; g.lineWidth = 9; g.beginPath(); for (let i = 0; i < 260; i++) { const a = i * 0.12, d = 4 + i * 0.46; g.lineTo(c + Math.cos(a) * d, c + Math.sin(a) * d); } g.stroke(); }));
/** 金屬反光:球面材質貼圖,不需要環境貼圖就有鍍鉻質感 */
export const chrome = () => memo('chr', () => make(256, 256, (g, w) => {
  g.fillStyle = grad(g, 0, 0, 0, w, '#ffffff', '#eaf6f8', '#a9c3ca', '#51707a', '#8fb0b7', '#dcecee', '#9db5ba'); g.fillRect(0, 0, w, w); g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.ellipse(w * 0.34, w * 0.25, w * 0.13, w * 0.06, -0.5, 0, 7); g.fill();
}));

const tiles = (g: G, w: number, h: number, a: string, b: string, r: () => number, s = 40) => { g.fillStyle = '#d3e6e4'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { g.fillStyle = y >= h * 0.62 ? b : a; g.globalAlpha = 0.82 + r() * 0.18; g.fillRect(x + 1.5, y + 1.5, s - 3, s - 3); g.fillStyle = '#fff'; g.globalAlpha = 0.22; g.fillRect(x + 4, y + 4, s - 12, 3); } g.globalAlpha = 1; };
/** 四面牆:鏡子、窗戶、浴簾、毛巾架 */
export const bathWall = (i: number): THREE.CanvasTexture => memo(`bwl${i}`, () => make(1024, 512, (g, w, h, r) => {
  tiles(g, w, h, '#7fbcbf', '#2f7f88', r); g.fillStyle = '#ef7f66'; g.fillRect(0, h * 0.605, w, 9);
  if (i === 0) {
    g.fillStyle = 'rgba(40,80,88,.22)'; g.beginPath(); g.roundRect(222, 42, 592, 262, 40); g.fill(); g.fillStyle = '#f6efe2'; g.beginPath(); g.roundRect(216, 32, 592, 262, 40); g.fill(); g.save(); g.beginPath(); g.roundRect(232, 48, 560, 230, 28); g.clip(); g.fillStyle = grad(g, 232, 48, 792, 278, '#c9e8ea', '#7fbac3', '#abd9dd', '#5f9fab'); g.fillRect(232, 48, 560, 230);
    g.fillStyle = 'rgba(255,255,255,.45)'; for (const [x, k] of [[330, 60], [420, 22], [640, 40]]) { g.beginPath(); g.moveTo(x, 48); g.lineTo(x + k, 48); g.lineTo(x + k - 120, 278); g.lineTo(x - 120, 278); g.fill(); } g.restore();
    for (let x = 270; x < 790; x += 80) { const q = g.createRadialGradient(x, 18, 2, x, 18, 26); q.addColorStop(0, '#fffdf0'); q.addColorStop(0.4, '#fff0c0'); q.addColorStop(1, 'rgba(255,240,192,0)'); g.fillStyle = q; g.fillRect(x - 26, 0, 52, 46); }
  } else if (i === 1) {
    g.fillStyle = '#f6efe2'; g.fillRect(286, 28, 452, 268); for (const x of [304, 520]) { g.fillStyle = grad(g, 0, 40, 0, 284, '#a9dcf2', '#dff3f5', '#fff3d2'); g.fillRect(x, 44, 200, 236); g.fillStyle = 'rgba(255,255,255,.8)'; for (const [cx, cy, s] of [[60, 70, 26], [92, 64, 34], [126, 74, 24]]) { g.beginPath(); g.arc(x + cx, 40 + cy, s, 0, 7); g.fill(); } g.fillStyle = '#86bf8f'; g.beginPath(); g.arc(x + 40, 292, 46, 0, 7); g.arc(x + 120, 300, 62, 0, 7); g.save(); g.clip(); g.fillRect(x, 44, 200, 236); g.restore(); }
    g.fillStyle = '#e3d6bf'; g.fillRect(270, 290, 484, 16); g.fillStyle = '#d9765f'; g.fillRect(800, 250, 54, 50); g.fillStyle = '#5da06f'; for (let k = 0; k < 9; k++) { g.save(); g.translate(827, 252); g.rotate(-1.2 + k * 0.3); g.beginPath(); g.ellipse(0, -44, 9, 44, 0, 0, 7); g.fill(); g.restore(); }
  } else if (i === 2) {
    g.fillStyle = '#9fb8bc'; g.fillRect(60, 22, 904, 9); for (let x = 90; x < 940; x += 34) { g.fillStyle = grad(g, x, 0, x + 34, 0, '#f3cf9f', '#fbe3bd', '#d9ad78'); g.fillRect(x, 30, 34, 350); } g.fillStyle = '#e8705a'; for (let y = 74; y < 360; y += 64) for (let x = 122 + ((y / 64) % 2 > 1 ? 34 : 0); x < 930; x += 68) { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); }
    g.fillStyle = '#fbfdfc'; g.beginPath(); g.roundRect(40, 372, 944, 140, 30); g.fill(); g.fillStyle = 'rgba(120,170,176,.3)'; g.fillRect(40, 410, 944, 6);
  } else {
    g.fillStyle = '#c99a66'; g.fillRect(110, 40, 230, 472); g.fillStyle = '#b5854f'; g.fillRect(134, 66, 182, 170); g.fillRect(134, 262, 182, 220); g.fillStyle = '#f1d58c'; g.beginPath(); g.arc(312, 262, 11, 0, 7); g.fill();
    g.fillStyle = '#8fa9ae'; g.fillRect(470, 92, 430, 10); for (const [x, c, d] of [[500, '#f2a08c', '#fff1e6'], [640, '#f6e6c4', '#e8b98a'], [780, '#8fcfd0', '#f3fbf8']]) { g.fillStyle = c as string; g.fillRect(x as number, 90, 104, 190); g.fillStyle = d as string; g.fillRect(x as number, 236, 104, 10); g.fillRect(x as number, 254, 104, 6); g.fillStyle = 'rgba(30,60,60,.1)'; g.fillRect((x as number) + 66, 90, 10, 190); }
  }
}));
/** 衛生紙壓花 */
export const quilt = () => memo('qlt', () => make(128, 128, (g, w) => { g.fillStyle = '#fbf8f1'; g.fillRect(0, 0, w, w); g.strokeStyle = 'rgba(176,164,140,.5)'; g.lineWidth = 3; for (const k of [-1, 0, 1]) { g.beginPath(); g.moveTo(k * w, 0); g.lineTo(k * w + w, w); g.moveTo(k * w + w, 0); g.lineTo(k * w, w); g.stroke(); } g.fillStyle = 'rgba(190,178,152,.45)'; g.beginPath(); g.arc(w / 2, 14, 7, 0, 7); g.arc(w / 2, w - 14, 7, 0, 7); g.fill(); }, true));
