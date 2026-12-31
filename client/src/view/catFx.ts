import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameEvent } from '../../../shared/sim';
import type { Frame } from '../net/session';
import type { Character } from './character';
import type { Fx } from './fx';

const FUR = 0xf2a950, CREAM = 0xfff1dc, STRIPE = 0xc9752c, PINK = 0xf29b96, DARK = 0x2a1c18, GOLD = 0xffc93c;

function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  q.setAttribute('color', new THREE.BufferAttribute(a, 3)); q.deleteAttribute('uv'); return q;
}
/** 貼在頭套表面的小零件:用水平、垂直角度定位(正面為 -Z) */
const R = 0.455, CY = 0.055;
const on = (g: THREE.BufferGeometry, yaw: number, pitch: number, out = 0) => g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')).multiply(new THREE.Matrix4().makeTranslation(0, 0, -(R + out)))).translate(0, CY, 0);
const oval = (rx: number, ry: number, rz: number, c: number, yaw: number, pitch: number, out = 0, roll = 0) => paint(on(new THREE.SphereGeometry(1, 14, 10).scale(rx, ry, rz).rotateZ(roll), yaw, pitch, out), c);

/** 貓咪頭套:圓滾滾的布偶頭,項圈是玩家顏色。原點與角色頭部相同。 */
export function catHood(team: number): THREE.BufferGeometry {
  const ear = (s: number) => [
    paint(new THREE.ConeGeometry(0.17, 0.3, 14).scale(1, 1, 0.55).rotateZ(-s * 0.42).translate(s * 0.27, CY + 0.45, 0.02), FUR),
    paint(new THREE.ConeGeometry(0.1, 0.2, 14).scale(1, 1, 0.4).rotateZ(-s * 0.42).translate(s * 0.265, CY + 0.435, -0.055), PINK),
  ];
  const whisker = (s: number, k: number) => paint(on(new THREE.CylinderGeometry(0.006, 0.006, 0.24, 5).rotateZ(Math.PI / 2 + s * k * 0.22).translate(s * 0.1, 0, 0.03), -s * 0.62, -0.17 - k * 0.09, 0.03), DARK);
  return mergeGeometries([
    paint(new THREE.SphereGeometry(R, 28, 20).scale(1.06, 0.98, 1).translate(0, CY, 0), FUR), ...ear(-1), ...ear(1),
    // 口鼻、鼻子、嘴
    oval(0.115, 0.095, 0.05, CREAM, 0.2, -0.27, -0.005), oval(0.115, 0.095, 0.05, CREAM, -0.2, -0.27, -0.005), oval(0.1, 0.06, 0.045, CREAM, 0, -0.42, -0.01),
    oval(0.042, 0.03, 0.03, PINK, 0, -0.16, 0.035), oval(0.007, 0.034, 0.012, DARK, 0, -0.27, 0.036),
    // 大眼睛與反光
    oval(0.074, 0.1, 0.026, DARK, 0.44, 0.06, -0.002), oval(0.074, 0.1, 0.026, DARK, -0.44, 0.06, -0.002), oval(0.026, 0.032, 0.012, 0xffffff, 0.39, 0.14, 0.02), oval(0.026, 0.032, 0.012, 0xffffff, -0.49, 0.14, 0.02),
    // 額頭與臉頰的虎斑
    oval(0.02, 0.085, 0.014, STRIPE, 0, 0.72), oval(0.018, 0.065, 0.014, STRIPE, 0.2, 0.7, 0, 0.12), oval(0.018, 0.065, 0.014, STRIPE, -0.2, 0.7, 0, -0.12), oval(0.075, 0.018, 0.014, STRIPE, 1.22, 0.0), oval(0.075, 0.018, 0.014, STRIPE, -1.22, 0.0), oval(0.065, 0.017, 0.014, STRIPE, 1.25, -0.2), oval(0.065, 0.017, 0.014, STRIPE, -1.25, -0.2),
    whisker(1, 0), whisker(1, 1), whisker(-1, 0), whisker(-1, 1),
    // 項圈與鈴鐺
    paint(new THREE.TorusGeometry(0.27, 0.045, 8, 28).rotateX(Math.PI / 2).translate(0, -0.33, 0), team), paint(new THREE.SphereGeometry(0.062, 14, 10).translate(0, -0.37, -0.29), GOLD), paint(new THREE.BoxGeometry(0.07, 0.012, 0.03).translate(0, -0.385, -0.34), DARK),
  ])!;
}

/** 貓咪感染的場景效果:變身的毛球、撲擊時的腳邊氣流 */
export class CatFx {
  private fx: Fx; private t = 0;
  constructor(fx: Fx) { this.fx = fx; }
  onEvent(e: GameEvent, f: Frame, chars: Character[], hideId: number): void {
    if (e.e === 'turn') { const p = f.players[e.v], q = e.f >= 0 ? f.players[e.f] : null; if (q) chars[e.v]?.onHit((p.x - q.x) * 2, (p.z - q.z) * 2, 0.35); if (e.v !== hideId) this.fx.fluff(p.x, p.y + 1, p.z); }
    if (e.e === 'round') { const p = f.players[e.v]; if (p) this.fx.fluff(p.x, p.y + 1, p.z); }
  }
  update(dt: number, f: Frame, chars: Character[], hideId: number): void {
    const c = f.cat; for (const h of chars) { h.bare = !!c || !!f.bomb; h.cat = !!c?.cats[h.team]; }
    if (!c || c.stage !== 'hunt') return; this.t += dt * 6; const n = Math.floor(this.t); this.t -= n;
    for (const p of f.players) if (c.cats[p.id] && p.id !== hideId && p.alive && Math.hypot(p.vx, p.vz) > 4) for (let i = 0; i < n; i++) this.fx.wind(p.x, p.y, p.z, p.vx, p.vz, 0.5);
  }
}
