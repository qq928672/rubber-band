import * as THREE from 'three';
import { BOMB, rushScale } from '../../../shared/config';
import type { GameEvent } from '../../../shared/sim';
import type { Frame } from '../net/session';
import type { Character } from './character';
import type { Fx } from './fx';
import type { Quality } from './palette';

const canvas = (w: number, h: number, f: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
/** 立體感炸彈:球面明暗、暖色反光、金屬蓋與麻繩引信 */
const bombTex = () => canvas(256, 256, (g) => {
  const x = 116, y = 152, r = 82;
  g.lineCap = 'round'; g.strokeStyle = '#5b3a1c'; g.lineWidth = 13; g.beginPath(); g.moveTo(158, 82); g.bezierCurveTo(166, 40, 196, 66, 206, 42); g.stroke(); g.strokeStyle = '#d3a468'; g.lineWidth = 7; g.stroke();
  g.save(); g.translate(x, y); g.rotate(0.52); const cap = g.createLinearGradient(-24, 0, 24, 0); cap.addColorStop(0, '#3b3f4c'); cap.addColorStop(0.35, '#9aa1b4'); cap.addColorStop(1, '#23262f'); g.fillStyle = cap; g.beginPath(); g.roundRect(-25, -r - 14, 50, 30, 7); g.fill(); g.restore();
  const b = g.createRadialGradient(x - 30, y - 34, 6, x, y, r); b.addColorStop(0, '#7d86a0'); b.addColorStop(0.28, '#3e4456'); b.addColorStop(0.72, '#191b24'); b.addColorStop(1, '#0c0d12'); g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  const w = g.createRadialGradient(x + 34, y + 44, 10, x + 20, y + 30, 74); w.addColorStop(0, 'rgba(255,96,48,.5)'); w.addColorStop(1, 'rgba(255,96,48,0)'); g.save(); g.beginPath(); g.arc(x, y, r - 1, 0, 7); g.clip(); g.fillStyle = w; g.fillRect(0, 0, 256, 256); g.restore();
  g.save(); g.translate(x - 32, y - 36); g.rotate(-0.7); g.fillStyle = 'rgba(255,255,255,.88)'; g.beginPath(); g.ellipse(0, 0, 21, 10, 0, 0, 7); g.fill(); g.restore(); g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(x - 54, y - 6, 5.5, 0, 7); g.fill();
});
const FUSE = { x: 0.305, y: 0.336 };
const flare = () => canvas(128, 128, (g) => { const s = g.createRadialGradient(64, 64, 0, 64, 64, 62); s.addColorStop(0, '#fffbe6'); s.addColorStop(0.16, '#ffe27a'); s.addColorStop(0.42, 'rgba(255,130,30,.55)'); s.addColorStop(1, 'rgba(255,70,0,0)'); g.fillStyle = s; g.fillRect(0, 0, 128, 128); g.translate(64, 64); g.fillStyle = 'rgba(255,240,180,.95)'; for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(-3.5, 0); g.lineTo(0, i % 2 ? 34 : 58); g.lineTo(3.5, 0); g.fill(); } });
const ringTex = () => canvas(256, 256, (g) => { const s = g.createRadialGradient(128, 128, 40, 128, 128, 126); s.addColorStop(0, 'rgba(255,255,255,.1)'); s.addColorStop(0.62, 'rgba(255,255,255,.2)'); s.addColorStop(0.76, 'rgba(255,255,255,1)'); s.addColorStop(0.84, 'rgba(255,255,255,.85)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = s; g.fillRect(0, 0, 256, 256); });
/** 卡通煙團:一朵有明暗的雲 */
const puffTex = () => canvas(192, 192, (g) => { const c = [[96, 104, 58], [58, 86, 36], [134, 84, 38], [76, 58, 34], [118, 54, 32], [56, 122, 32], [138, 124, 32]]; g.fillStyle = '#b8b0a8'; for (const [x, y, r] of c) { g.beginPath(); g.arc(x, y + 5, r, 0, 7); g.fill(); } g.fillStyle = '#fff'; for (const [x, y, r] of c) { g.beginPath(); g.arc(x - 3, y - 4, r * 0.9, 0, 7); g.fill(); } });
const starTex = () => canvas(64, 64, (g) => { g.translate(32, 33); g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283 - Math.PI / 2, r = i % 2 ? 12 : 28; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = '#b5651a'; g.stroke(); g.fillStyle = '#ffd84d'; g.fill(); });
const numTex = (n: number) => canvas(128, 160, (g) => { g.font = 'italic 800 150px "Barlow Condensed",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(60,0,0,.85)'; g.shadowBlur = 14; g.fillStyle = '#ff5a3c'; g.fillText(String(n), 62, 86); g.shadowBlur = 0; g.fillStyle = '#fff4e2'; g.fillText(String(n), 60, 83); });

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
interface Puff { s: THREE.Sprite; t: number; d: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; hot: boolean }

/** 警示強度 0~1 與脈衝頻率:倒數越短越強、越快;未公開倒數時維持平穩,不透露剩餘時間 */
export const heat = (left: number): { k: number; hz: number; alarm: boolean } => (left < 0 ? { k: 0.3, hz: 0.8, alarm: false } : { k: 0.5 + 0.5 * (1 - left / BOMB.revealSeconds), hz: 1.5 + (BOMB.revealSeconds - left) * 0.75, alarm: left <= BOMB.alarmSeconds });

/** 危急加速的強度 0~1,供氣流、殘影與速度線共用;平時只有一點點 */
export const rushK = (left: number): number => { const N = BOMB.rush, top = N[N.length - 1][1]; return (rushScale(left) - 1) / (top - 1); };

/** 炸彈傳遞的場景特效。全部由客戶端依狀態產生,不經網路逐格同步。 */
export class BombFx {
  private icon: THREE.Sprite; private spark: THREE.Sprite; private num: THREE.Sprite; private nums: THREE.Texture[] = []; private ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; private wave: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private puffs: Puff[] = []; private stars: THREE.Sprite[] = []; private dizzy = -1; private dizzyT = 0;
  private phase = 0; private emit = 0; private trail = 0; private gust = 0; private pop = 0; private fly = 1; private from = -1; private last = -1; private fx: Fx; private R = new THREE.Vector3(); private U = new THREE.Vector3(); private P = new THREE.Vector3();

  constructor(scene: THREE.Scene, fx: Fx, q: Quality) {
    this.fx = fx; const sp = (m: THREE.Texture, order: number, add = false) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: m, transparent: true, depthWrite: false, fog: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending })); s.renderOrder = order; s.visible = false; scene.add(s); return s; };
    this.icon = sp(bombTex(), 12); this.spark = sp(flare(), 13, true); this.num = sp(numTex(5), 14);
    for (let i = 0; i <= 5; i++) this.nums.push(numTex(i));
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), tex = ringTex(), mk = () => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: 0xff2a14, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2 })); m.renderOrder = 4; m.visible = false; scene.add(m); return m; };
    this.ring = mk(); this.wave = mk();
    const pt = puffTex(), n = Math.round((q === 'low' ? 8 : 14) * clamp(BOMB.fx, 0.3, 1.5)); for (let i = 0; i < n; i++) this.puffs.push({ s: sp(pt, 8), t: 1, d: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, hot: false });
    const st = starTex(); for (let i = 0; i < 3; i++) this.stars.push(sp(st, 11));
  }
  reset(): void { this.last = this.from = this.dizzy = -1; this.fly = 1; for (const s of [this.icon, this.spark, this.num, this.ring, this.wave, ...this.stars, ...this.puffs.map((p) => p.s)]) s.visible = false; for (const p of this.puffs) p.t = p.d; }

  onEvent(e: GameEvent, f: Frame, chars: Character[], hideId: number): void {
    if (e.e === 'slap') { chars[e.v]?.onSlap(); return; }
    if (e.e === 'pass') {
      const a = f.players[e.f], b = f.players[e.v]; this.from = e.f; this.fly = 0; chars[e.v]?.onHit((b.x - a.x) * 2, (b.z - a.z) * 2, 0.35);
      if (e.v !== hideId && e.f !== hideId) this.fx.ring((a.x + b.x) / 2, Math.max(a.y, b.y) + 1.1, (a.z + b.z) / 2, this.P.set(b.x - a.x, 0.01, b.z - a.z), 1.1, 0.26, 0xfff0c8, 0.85);
      this.fx.pass((a.x + b.x) / 2, Math.max(a.y, b.y) + 1.1, (a.z + b.z) / 2); return;
    }
    if (e.e !== 'boom') return;
    chars[e.v]?.onBoom(e.d[0], e.d[1], e.l <= 0); const [x, y, z] = e.p, near = e.v === hideId; this.fx.boom(x, y, z);
    this.puffs.forEach((p, i) => { const a = (i / this.puffs.length) * 6.283 * 2 + Math.random(), r = i < 4 ? 0.9 : 2.6 + Math.random() * 2; Object.assign(p, { t: -i * 0.012, d: 0.75 + Math.random() * 0.55, x: x + Math.cos(a) * 0.25, y: y + 0.8, z: z + Math.sin(a) * 0.25, vx: Math.cos(a) * r, vy: 1.2 + Math.random() * 2.2, vz: Math.sin(a) * r, size: (near ? 0.9 : 1.15) + Math.random() * 0.8, hot: i % 3 === 0 }); });
    if (e.l > 0) { this.dizzy = e.v; this.dizzyT = 0; }
  }

  update(dt: number, f: Frame, chars: Character[], cam: THREE.Camera, time: number, hideId: number, through: boolean, clear: (d: number) => number = () => 1): void {
    const b = f.bomb, id = b?.holder ?? -1, h = id >= 0 ? f.players[id] : null, show = !!h && h.alive; this.R.set(1, 0, 0).applyQuaternion(cam.quaternion); this.U.set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (id !== this.last) { if (this.last < 0 && id >= 0) { this.pop = 0; this.fly = 1; } this.last = id; }
    this.pop += dt; this.fly = Math.min(1, this.fly + dt / 0.26); const H = heat(b?.left ?? -1); this.phase = (this.phase + dt * H.hz) % 1; const beat = 0.5 + 0.5 * Math.cos(this.phase * 6.283);
    for (const c of chars) { c.lives = b ? b.lives[c.team] ?? 0 : -1; c.rush = show && c.team === id && b!.left >= 0 ? rushK(b!.left) : 0; c.glow = show && c.team === id ? (0.4 + 0.6 * H.k) * (0.55 + 0.45 * beat) : 0; }
    const vis = show && id !== hideId; this.icon.visible = this.spark.visible = vis; this.ring.visible = this.wave.visible = vis;
    if (vis && h) {
      const y = chars[id].groundY, d0 = cam.position.distanceTo(this.P.set(h.x, y + 2.2, h.z)), tag = clamp(d0 * 0.105, 0.9, 4.2), s0 = clamp(d0 * 0.115, 0.7, 3.6), born = this.pop < 0.3 ? 1 - Math.pow(1 - this.pop / 0.3, 3) * Math.cos(this.pop * 16) : 1, s = s0 * born * (1 + 0.05 * Math.sin(time * 3.1) + (H.alarm ? 0.09 : 0.03 * H.k) * beat);
      this.P.set(h.x, y + 1.98 + tag * 0.2 + s0 * 0.5 + Math.sin(time * 2.3) * 0.045, h.z);
      // 傳遞瞬間:圖示從原持有者頭上以短弧線飛來;持有狀態早已更新,不等動畫
      if (this.fly < 1 && this.from >= 0) { const a = f.players[this.from], k = this.fly * this.fly * (3 - 2 * this.fly), ya = this.from === hideId ? cam.position.y - 0.2 : chars[this.from].groundY + 2.3; this.P.set(a.x + (this.P.x - a.x) * k, ya + (this.P.y - ya) * k + Math.sin(k * Math.PI) * 1.1, a.z + (this.P.z - a.z) * k); }
      const j = H.alarm ? 0.045 * s : 0; this.icon.position.copy(this.P).addScaledVector(this.R, Math.sin(time * 71) * j).addScaledVector(this.U, Math.cos(time * 57) * j); this.icon.scale.set(s, s, 1); const roll = Math.sin(time * 2.6) * 0.07 + (H.alarm ? Math.sin(time * 48) * 0.1 : 0) + (1 - this.fly) * 5; this.icon.material.rotation = roll; this.icon.material.color.setRGB(1, 1 - H.k * 0.35 * beat, 1 - H.k * 0.4 * beat);
      const cr = Math.cos(roll), sr = Math.sin(roll), fx = (FUSE.x * cr - FUSE.y * sr) * s, fy = (FUSE.x * sr + FUSE.y * cr) * s, fl = 0.75 + Math.random() * 0.5; this.spark.position.copy(this.icon.position).addScaledVector(this.R, fx).addScaledVector(this.U, fy); this.spark.scale.setScalar(s * 0.52 * fl * (0.85 + H.k * 0.4)); this.spark.material.rotation = time * 9 + Math.random();
      const n = b!.left >= 0 ? Math.ceil(b!.left - 1e-3) : 0; this.num.visible = n > 0; if (n > 0) { const m = this.num.material; if (m.map !== this.nums[n]) { m.map = this.nums[n]; } const fr = 1 - (n - b!.left), sn = s0 * (0.98 + Math.max(0, fr - 0.75) * 1.5); this.num.position.copy(this.P).addScaledVector(this.R, -s0 * 0.86); this.num.scale.set(sn * 0.8, sn, 1); }
      const op = Math.max(0.12, clear(d0)); for (const m of [this.icon.material, this.spark.material, this.num.material]) { m.depthTest = !through; m.opacity = op; }
      // 腳底光圈:內圈穩定脈衝、外圈隨節拍擴散
      const base = 1.75 + 0.18 * beat; this.ring.position.set(h.x, y + 0.045, h.z); this.ring.scale.setScalar(base); this.ring.material.opacity = (0.42 + 0.5 * H.k) * (0.62 + 0.38 * beat); this.wave.position.set(h.x, y + 0.04, h.z); this.wave.scale.setScalar(base * (1 + this.phase * 0.75)); this.wave.material.opacity = (0.3 + 0.35 * H.k) * (1 - this.phase) ** 1.5;
      // 引信火花與跑動時的煙,固定頻率、不隨幀率暴增
      this.emit += dt * (5 + 9 * H.k) * BOMB.fx; while (this.emit > 1) { this.emit--; const p = this.spark.position; this.fx.fuse(p.x, p.y, p.z); }
      if (Math.hypot(h.vx, h.vz) > 2.5) { this.trail += dt * 7 * BOMB.fx; while (this.trail > 1) { this.trail--; this.fx.soot(h.x, y, h.z); } const rk = rushK(b!.left); this.gust += dt * (4 + 16 * rk) * BOMB.fx; while (this.gust > 1) { this.gust--; this.fx.wind(h.x, y, h.z, h.vx, h.vz, rk); } }
    } else this.num.visible = false;

    for (const p of this.puffs) if (p.t < p.d) {
      p.t += dt; if (p.t < 0) continue; const u = p.t / p.d, k = Math.exp(-3.2 * dt); p.vx *= k; p.vz *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const s = p.size * (0.35 + 1.15 * (1 - (1 - Math.min(1, u * 1.6)) ** 3)); p.s.visible = u < 1; p.s.position.set(p.x, p.y, p.z); p.s.scale.set(s, s, 1); p.s.material.rotation = p.size * 9 + u * 0.7;
      const hot = p.hot ? Math.max(0, 1 - u * 3.2) : Math.max(0, 0.6 - u * 3); p.s.material.color.setRGB(0.42 + 0.58 * hot, 0.38 + 0.3 * hot, 0.36 - 0.18 * hot); p.s.material.opacity = Math.min(1, (1 - u) * 2.2) * 0.95;
    }
    if (this.dizzy >= 0) { this.dizzyT += dt; const c = chars[this.dizzy], t = this.dizzyT, on = t > 0.55 && t < BOMB.boomSeconds + 0.35 && this.dizzy !== hideId; if (t > BOMB.boomSeconds + 0.35) this.dizzy = -1; c.headAt(this.P); this.stars.forEach((s, i) => { s.visible = on; const a = time * 4.2 + i * 2.094; s.position.set(this.P.x + Math.cos(a) * 0.42, this.P.y + 0.46 + Math.sin(a * 2) * 0.04, this.P.z + Math.sin(a) * 0.42); const z = 0.24 * Math.min(1, (t - 0.55) * 6); s.scale.set(z, z, 1); s.material.rotation = a; }); }
  }
}
