import * as THREE from 'three';

/** 所有貼圖皆以 Canvas 程序化繪製,不需下載任何美術檔。 */
const KAI = '"DFKai-SB","BiauKai","Kaiti TC","KaiTi",serif';
export const SANS = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';

function seeded(s: number) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
export function make(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void, repeat = false, seed = 7): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h, seeded(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const cache = new Map<string, THREE.CanvasTexture>();
export const memo = (k: string, f: () => THREE.CanvasTexture) => { let t = cache.get(k); if (!t) cache.set(k, (t = f())); return t; };

export const wood = () => memo('wood', () => make(1024, 1024, (g, w, h, r) => {
  g.fillStyle = '#c08a50'; g.fillRect(0, 0, w, h);
  const planks = 4, ph = h / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph, tone = r();
    g.fillStyle = `rgba(${tone > 0.5 ? '232,178,112' : '146,92,44'},${0.1 + r() * 0.16})`; g.fillRect(0, y0, w, ph);
    g.save(); g.beginPath(); g.rect(0, y0, w, ph); g.clip();
    // 年輪紋:週期函數讓左右可無縫接續
    const k1 = r() * 6.28, k2 = r() * 6.28, knotX = r() * w, knotY = y0 + ph * (0.3 + r() * 0.4), knot = p % 2 === 0;
    for (let i = -6; i < 74; i++) {
      const base = y0 + (i / 68) * ph;
      g.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const a = (x / w) * Math.PI * 2;
        let y = base + Math.sin(a + k1) * 7 + Math.sin(a * 3 + k2 + i * 0.05) * 2.4;
        if (knot) { const dx = (x - knotX) / 90, dy = (base - knotY) / 34; y += (Math.sign(dy) || 1) * 17 * Math.exp(-dx * dx - dy * dy); }
        if (x) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.strokeStyle = `rgba(${r() > 0.35 ? '104,60,24' : '240,196,136'},${0.06 + r() * 0.2})`; g.lineWidth = 0.6 + r() * 2.2; g.stroke();
    }
    if (knot) { g.fillStyle = 'rgba(84,44,18,.55)'; g.beginPath(); g.ellipse(knotX, knotY, 17, 8, 0.1, 0, 7); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(60,32,12,.6)'; g.fillRect(0, y0, w, 2.5); g.fillStyle = 'rgba(255,224,170,.25)'; g.fillRect(0, y0 + 2.5, w, 1.5);
  }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(70,38,14,${r() * 0.16})`; g.fillRect(r() * w, r() * h, 4 + r() * 26, 1); }
  for (let i = 0; i < 26; i++) { // 使用刮痕
    g.strokeStyle = `rgba(${r() > 0.5 ? '250,218,164' : '76,42,16'},${0.14 + r() * 0.24})`; g.lineWidth = 0.7 + r() * 1.5;
    const x = r() * w, y = r() * h, a = r() * 6.28, l = 20 + r() * 110; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 6, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
}, true));

/** 桌面塗鴉(透明底):中線、刻字、立可白、墨漬 */
export const doodles = () => memo('doodles', () => make(2048, 1365, (g, w, h, r) => {
  const u = w / 48;
  g.lineCap = 'round'; g.lineJoin = 'round';
  // 「三八線」
  g.strokeStyle = 'rgba(38,46,96,.55)'; g.lineWidth = 5; g.setLineDash([30, 16]); g.beginPath(); g.moveTo(w / 2 + 4, 0); g.lineTo(w / 2 - 6, h); g.stroke(); g.setLineDash([]);
  const carve = (t: string, x: number, y: number, s: number, a: number) => { g.save(); g.translate(x * u, y * u); g.rotate(a); g.font = `${s * u}px ${KAI}`; g.fillStyle = 'rgba(255,220,164,.4)'; g.fillText(t, 1.6, 2.4); g.fillStyle = 'rgba(58,28,10,.72)'; g.fillText(t, 0, 0); g.restore(); };
  carve('早', 7, 9, 2.2, -0.08); carve('忍', 38.5, 27, 2, 0.12);
  g.save(); g.translate(30 * u, 5.6 * u); g.rotate(-0.12); g.font = `700 ${1.1 * u}px ${SANS}`; g.fillStyle = 'rgba(250,250,244,.86)'; g.fillText('超線打手', 0, 0); g.restore();
  // 井字遊戲
  g.save(); g.translate(13 * u, 22.4 * u); g.rotate(0.2); g.strokeStyle = 'rgba(50,52,62,.55)'; g.lineWidth = 4; const q = 1.1 * u;
  for (const k of [1, 2]) { g.beginPath(); g.moveTo(k * q, 0); g.lineTo(k * q, 3 * q); g.moveTo(0, k * q); g.lineTo(3 * q, k * q); g.stroke(); }
  const X = (i: number, j: number) => { g.beginPath(); g.moveTo((i + 0.25) * q, (j + 0.25) * q); g.lineTo((i + 0.75) * q, (j + 0.75) * q); g.moveTo((i + 0.75) * q, (j + 0.25) * q); g.lineTo((i + 0.25) * q, (j + 0.75) * q); g.stroke(); };
  X(1, 1); X(0, 0); X(2, 0); for (const [i, j] of [[2, 2], [0, 2]]) { g.beginPath(); g.arc((i + 0.5) * q, (j + 0.5) * q, q * 0.3, 0, 7); g.stroke(); } g.restore();
  // 杯印、墨點、橡皮擦屑
  g.strokeStyle = 'rgba(92,52,20,.22)'; g.lineWidth = 11; g.beginPath(); g.arc(35 * u, 12 * u, 2.5 * u, 0.4, 6); g.stroke();
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(28,44,110,${0.3 + r() * 0.4})`; g.beginPath(); g.arc(20 * u + (r() - 0.5) * 3 * u, 28 * u + (r() - 0.5) * 2 * u, 1 + r() * r() * 16, 0, 7); g.fill(); }
  for (let i = 0; i < 150; i++) { g.strokeStyle = r() > 0.5 ? 'rgba(240,226,220,.75)' : 'rgba(120,118,124,.6)'; g.lineWidth = 2 + r() * 2.5; const x = (r() > 0.5 ? 12.6 : 35.4) * u + (r() - 0.5) * 9 * u, y = (r() > 0.5 ? 17 : 15) * u + (r() - 0.5) * 7 * u, a = r() * 6.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); g.stroke(); }
}));

/** 透明直尺:刻度與數字。u = 每公分像素 */
export const ruler = (units: number, ink: string) => memo(`ruler${Math.round(units)}${ink}`, () => make(1024, 192, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.fillStyle = ink; g.strokeStyle = ink;
  const n = Math.max(6, Math.round(units * 1.25)), s = w / n;
  g.font = `600 36px "Barlow Condensed",${SANS}`; g.textAlign = 'center';
  for (let i = 0; i <= n * 10; i++) { const x = (i / 10) * s, L = i % 10 === 0 ? 58 : i % 5 === 0 ? 42 : 27; g.globalAlpha = 0.85; g.fillRect(x - 1, 0, i % 10 ? 1.6 : 3, L); if (i % 10 === 0 && i && i < n * 10) g.fillText(String(i / 10), x, 96); }
  g.globalAlpha = 0.5; g.fillRect(0, h - 30, w, 2.5); g.globalAlpha = 0.9;
}));

export const eraserSleeve = (i: number) => memo(`es${i}`, () => make(512, 256, (g, w, h) => {
  const c = i ? ['#1f5fae', '#f4f1e6', '#d8412f'] : ['#1d7a5a', '#f4f1e6', '#1b2c4a'];
  c.forEach((x, k) => { g.fillStyle = x; g.fillRect(0, (k * h) / 3, w, h / 3 + 1); });
  g.fillStyle = c[2]; g.font = `italic 800 76px "Barlow Condensed",${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SOFT 橡皮擦', w / 2, h / 2 + 3);
}));

export const notebook = (i: number) => memo(`nb${i}`, () => make(768, 512, (g, w, h) => {
  const c = ['#4e8f6d', '#4c76a8', '#c2705a', '#c79a45'][i % 4], t = ['國語作業簿', '數學作業簿', '生字練習簿', '聯絡簿'][i % 4];
  g.fillStyle = c; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.08)'; for (let x = -h; x < w; x += 26) { g.save(); g.translate(x, 0); g.rotate(0.6); g.fillRect(0, -100, 9, h * 2); g.restore(); }
  g.fillStyle = '#f6f0dd'; g.fillRect(w * 0.18, h * 0.15, w * 0.64, h * 0.32); g.fillStyle = '#2b2b2b'; g.font = `700 84px ${KAI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, h * 0.32);
  g.font = `38px ${KAI}`; g.textAlign = 'left'; g.fillStyle = '#fbf7ea'; g.strokeStyle = '#fbf7ea'; g.lineWidth = 3;
  ['三年二班', '姓名'].forEach((s, k) => { const y = h * (0.64 + k * 0.17); g.fillText(s, w * 0.25, y); g.beginPath(); g.moveTo(w * 0.47, y + 20); g.lineTo(w * 0.77, y + 20); g.stroke(); });
}));
export const pages = () => memo('pages', () => make(64, 256, (g, w, h, r) => { g.fillStyle = '#efe6cf'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 3) { g.fillStyle = `rgba(120,96,60,${0.1 + r() * 0.22})`; g.fillRect(0, y, w, 1); } }, true));

export const exam = (i: number) => memo(`ex${i}`, () => make(768, 420, (g, w, h, r) => {
  g.fillStyle = '#f7f2e4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4a4a52'; g.fillStyle = '#33333b'; g.lineWidth = 2; g.strokeRect(20, 18, w - 40, h - 36);
  g.font = `700 34px ${KAI}`; g.fillText(i ? '第二次月考 國語科' : '第一次月考 數學科', 40, 62);
  g.font = `22px ${KAI}`; for (let k = 0; k < 9; k++) for (let c = 0; c < 2; c++) { const x = 40 + c * 350, y = 104 + k * 34; g.fillText(`(  )${k + 1 + c * 9}.`, x, y); g.fillStyle = `rgba(51,51,59,${0.55 + r() * 0.2})`; for (let q = 0; q < 9; q++) g.fillRect(x + 76 + q * 24, y - 15, 15 + r() * 6, 14); g.fillStyle = '#33333b'; }
  g.strokeStyle = 'rgba(208,40,32,.9)'; g.fillStyle = 'rgba(208,40,32,.9)'; g.lineWidth = 6; g.lineCap = 'round';
  for (let k = 0; k < 9; k++) if (r() > 0.4) { const x = 46 + (k % 2) * 350, y = 92 + k * 34; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 10, y + 12); g.lineTo(x + 34, y - 20); g.stroke(); }
  g.save(); g.translate(w - 190, 128); g.rotate(-0.14); g.font = `italic 800 130px "Barlow Condensed",${KAI}`; g.fillText(i ? '100' : '59', 0, 0); g.beginPath(); g.moveTo(-6, 18); g.lineTo(150, 12); g.moveTo(2, 32); g.lineTo(144, 26); g.stroke(); g.restore();
}));

export const pencilWrap = (i: number) => memo(`pw${i}`, () => make(512, 64, (g, w, h) => { const c = ['#e7b321', '#2f6fb3', '#c6402f'][i % 3]; g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, 0, w, 6); g.fillStyle = i % 3 ? '#f7e9b8' : '#1e4a33'; g.font = `700 34px "Barlow Condensed",sans-serif`; g.textBaseline = 'middle'; g.fillText('SCHOOL DAYS  2B', 60, h / 2 + 2); }));
export const pencilcase = () => memo('pc', () => make(1024, 420, (g, w, h) => {
  const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#3f7fa8'); s.addColorStop(1, '#285a80'); g.fillStyle = s; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f2c14b'; g.beginPath(); g.arc(w * 0.78, h * 0.5, 104, 0, 7); g.fill(); g.fillStyle = '#e8694a'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 40) g.lineTo(x, h * 0.72 + Math.sin(x / 92) * 26); g.lineTo(w, h); g.fill();
  g.fillStyle = '#f6f1e2'; g.font = `italic 800 128px "Barlow Condensed",${SANS}`; g.textBaseline = 'middle'; g.fillText('RUBBER FIGHT', 60, h * 0.42);
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 6; g.strokeRect(16, 16, w - 32, h - 32);
}));
export const label = (key: string, bg: string, fg: string, lines: [string, number][]) => memo(`lb${key}`, () => make(512, 512, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; let y = h / 2 - ((lines.length - 1) * 66); for (const [t, s] of lines) { g.font = `800 ${s}px "Barlow Condensed",${SANS}`; g.fillText(t, w / 2, y); y += 132; } }));

export const dictTop = (i: number) => memo(`dt${i}`, () => make(768, 560, (g, w, h) => { g.fillStyle = i ? '#7c2430' : '#23406b'; g.fillRect(0, 0, w, h); g.strokeStyle = '#d9b25c'; g.lineWidth = 7; g.strokeRect(26, 26, w - 52, h - 52); g.lineWidth = 2; g.strokeRect(42, 42, w - 84, h - 84); g.fillStyle = '#e4c06a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 132px ${KAI}`; g.fillText('國語辭典', w / 2, h * 0.46); g.font = `40px ${KAI}`; g.fillText('修訂本', w / 2, h * 0.7); }));
export const dictSpine = (i: number) => memo(`ds${i}`, () => make(768, 420, (g, w, h) => { g.fillStyle = i ? '#7c2430' : '#23406b'; g.fillRect(0, 0, w, h); g.fillStyle = '#d9b25c'; for (const x of [40, 58, w - 64, w - 46]) g.fillRect(x, 0, 7, h); g.fillStyle = '#e4c06a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 170px ${KAI}`; g.fillText('國語辭典', w / 2, h / 2); }));
export const woodRuler = () => memo('wr', () => make(1024, 240, (g, w, h) => { g.fillStyle = '#e9c98d'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 9) { g.fillStyle = 'rgba(150,98,40,.13)'; g.fillRect(0, y, w, 3); } g.fillStyle = '#5b3513'; g.textAlign = 'center'; g.font = `600 44px "Barlow Condensed",sans-serif`; for (let i = 0; i <= 80; i++) { const x = (i / 80) * w; g.fillRect(x, 0, 2.4, i % 10 ? (i % 5 ? 26 : 40) : 58); if (i % 10 === 0 && i && i < 80) g.fillText(String(i / 10), x, 104); } }));

// ---- 教室遠景:刻意畫得柔和,像景深外的背景 ----
export const blackboard = () => memo('bb', () => make(1024, 512, (g, w, h, r) => {
  g.fillStyle = '#e2d8bf'; g.fillRect(0, 0, w, h); g.fillStyle = '#8fa88f'; g.fillRect(0, h * 0.72, w, h * 0.28);
  g.fillStyle = '#7a5330'; g.fillRect(150, 90, 724, 262); g.fillStyle = '#2f5a48'; g.fillRect(162, 102, 700, 238);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(220,235,225,${r() * 0.05})`; g.fillRect(162 + r() * 560, 102 + r() * 190, 90 + r() * 90, 14 + r() * 34); }
  g.fillStyle = 'rgba(244,244,232,.86)'; g.font = `92px ${KAI}`; g.textAlign = 'center'; g.fillText('放學後別走', 512, 238);
  g.textAlign = 'left'; g.font = `30px ${KAI}`; g.fillText('值日生', 790, 150); g.fillText('阿原', 800, 190); g.fillText('小尺', 800, 226); g.fillStyle = 'rgba(248,214,120,.86)'; g.fillText('十二月卅日', 180, 142);
  g.fillStyle = '#c8a878'; g.fillRect(162, 340, 700, 10); g.fillStyle = '#f0ead6'; g.beginPath(); g.arc(512, 48, 28, 0, 7); g.fill(); g.strokeStyle = '#333'; g.lineWidth = 4; g.beginPath(); g.moveTo(512, 48); g.lineTo(512, 30); g.moveTo(512, 48); g.lineTo(526, 54); g.stroke();
}));
export const windows = () => memo('win', () => make(1024, 512, (g, w, h) => {
  g.fillStyle = '#e6dcc4'; g.fillRect(0, 0, w, h); g.fillStyle = '#8fa88f'; g.fillRect(0, h * 0.72, w, h * 0.28);
  for (let i = 0; i < 4; i++) {
    const x = 36 + i * 246, y = 70, ww = 214, hh = 280, s = g.createLinearGradient(0, y, 0, y + hh); s.addColorStop(0, '#ffd08a'); s.addColorStop(0.55, '#ffe9bd'); s.addColorStop(1, '#ffb879'); g.fillStyle = s; g.fillRect(x, y, ww, hh);
    g.fillStyle = 'rgba(120,120,96,.5)'; for (let k = 0; k < 5; k++) { const bw = 38 + ((k * 37 + i * 53) % 30), bh = 40 + ((k * 61 + i * 29) % 70); g.fillRect(x + k * 43, y + hh - bh, bw, bh); }
    g.strokeStyle = '#b9c3bb'; g.lineWidth = 9; g.strokeRect(x, y, ww, hh); g.beginPath(); g.moveTo(x + ww / 2, y); g.lineTo(x + ww / 2, y + hh); g.stroke();
  }
}));
export const backWall = () => memo('bw', () => make(1024, 512, (g, w, h, r) => {
  g.fillStyle = '#dfd4ba'; g.fillRect(0, 0, w, h); g.fillStyle = '#8fa88f'; g.fillRect(0, h * 0.72, w, h * 0.28); g.fillStyle = '#6d9a7f'; g.fillRect(130, 90, 764, 236);
  const c = ['#f3ead2', '#f2c9b0', '#cfe0ea', '#f4e2a0']; for (let i = 0; i < 16; i++) { g.save(); g.translate(180 + (i % 8) * 90, 150 + Math.floor(i / 8) * 104); g.rotate((r() - 0.5) * 0.14); g.fillStyle = c[Math.floor(r() * 4)]; g.fillRect(-34, -38, 68, 78); g.fillStyle = ['#d8583f', '#3b75b8', '#4b9a62'][i % 3]; g.beginPath(); g.arc(0, -6, 17, 0, 7); g.fill(); g.restore(); }
}));

/** 柔和圓點(粒子、影子共用) */
export const softDot = () => memo('dot', () => make(64, 64, (g) => { const s = g.createRadialGradient(32, 32, 0, 32, 32, 32); s.addColorStop(0, '#fff'); s.addColorStop(0.35, 'rgba(255,255,255,.75)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = s; g.fillRect(0, 0, 64, 64); }));
