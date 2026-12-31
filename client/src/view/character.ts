import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BandMesh } from './bandMesh';
import { BOMB } from '../../../shared/config';
import { catHood } from './catFx';
import { TEAM, TEAM_CSS, type Quality } from './palette';
import { TIP_X, TIP_Y, slingGeometry } from './sling';
import { softDot } from './textures';
import type { PV } from '../net/session';

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3)); q.deleteAttribute('uv');
  return q;
}
const SKIN = 0xf3c79e, HAIR = 0x33261f, NAVY = 0x2b3550, WHITE = 0xf7f3e8;
const SLING = 2.5, THIGH = 0.25, SHIN = 0.25, UARM = 0.225, FARM = 0.235;

/** 肢段幾何:沿 +Y、以中點為原點、長度為 1(由 IK 縮放) */
function parts(team: number) {
  const seg = (r0: number, r1: number, c: number) => paint(new THREE.CylinderGeometry(r1, r0, 1, 9), c);
  const ball = (r: number, c: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, d = 14) => paint(new THREE.SphereGeometry(r, d, Math.max(8, d - 4)).scale(sx, sy, sz).translate(x, y, z), c);
  const head = mergeGeometries([
    ball(0.36, SKIN, 0, 0, 0, 1, 0.96, 0.97, 22),
    paint(new THREE.SphereGeometry(0.385, 22, 12, 0, 7, 0, Math.PI * 0.47).rotateX(0.42).translate(0, 0.01, 0.02), HAIR),
    ball(0.09, HAIR, 0.04, 0.38, 0.0, 0.8, 1.3, 0.8, 8),
    paint(new THREE.TorusGeometry(0.363, 0.036, 6, 26).rotateX(Math.PI / 2 - 0.12).translate(0, 0.085, 0), team),
    paint(new THREE.BoxGeometry(0.09, 0.05, 0.17).rotateY(0.4).rotateX(-0.35).translate(0.08, 0.05, 0.42), team),
    paint(new THREE.BoxGeometry(0.08, 0.05, 0.2).rotateY(-0.35).rotateX(-0.6).translate(-0.05, 0, 0.42), team),
    ball(0.042, 0x231b18, -0.125, -0.035, -0.325, 0.85, 1.35, 0.5, 8), ball(0.042, 0x231b18, 0.125, -0.035, -0.325, 0.85, 1.35, 0.5, 8),
    ball(0.05, 0xef9f86, -0.215, -0.125, -0.265, 1, 0.6, 0.5, 8), ball(0.05, 0xef9f86, 0.215, -0.125, -0.265, 1, 0.6, 0.5, 8),
  ])!;
  const torso = mergeGeometries([
    paint(new THREE.CapsuleGeometry(0.185, 0.2, 5, 14).scale(1.06, 1, 0.84).translate(0, 0.23, 0), team),
    paint(new THREE.CylinderGeometry(0.188, 0.2, 0.17, 14).scale(1.05, 1, 0.86).translate(0, 0.03, 0), NAVY),
    paint(new THREE.TorusGeometry(0.1, 0.03, 6, 14).rotateX(Math.PI / 2).translate(0, 0.42, 0), WHITE),
    paint(new THREE.BoxGeometry(0.09, 0.1, 0.02).translate(-0.085, 0.29, -0.155), WHITE),
  ])!;
  const S = slingGeometry(SLING, 7);
  return {
    head, torso, sling: mergeGeometries([paint(S.wood, 0xa8683a), paint(S.wrap, team)])!,
    uarm: mergeGeometries([seg(0.062, 0.07, team), ball(0.07, team, 0, -0.5, 0, 1, 0.3, 1, 8)])!, farm: seg(0.046, 0.052, SKIN),
    thigh: seg(0.075, 0.09, NAVY), shin: mergeGeometries([seg(0.05, 0.06, SKIN), paint(new THREE.CylinderGeometry(0.056, 0.056, 0.34, 9).translate(0, 0.33, 0), WHITE)])!,
    hand: mergeGeometries([ball(0.068, SKIN, 0, 0, 0, 1, 1.05, 0.85, 10), ball(0.026, SKIN, 0, 0.06, -0.035, 0.8, 1.7, 0.8, 7)])!,
    shoe: mergeGeometries([paint(new THREE.SphereGeometry(0.1, 12, 7, 0, 7, 0, Math.PI / 2).scale(0.8, 0.95, 1.4).translate(0, -0.035, -0.045), team), paint(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 12).scale(0.82, 1, 1.42).translate(0, -0.04, -0.045), WHITE)])!,
  };
}

/** 沿法線外擴的背面描邊 */
const hull = () => new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: 'void main(){vec4 m=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);m.xyz+=n*clamp(-m.z*.006,.022,.12);gl_Position=projectionMatrix*m;}', fragmentShader: 'uniform float a;void main(){gl_FragColor=vec4(1.,.2,.12,a);\n#include <colorspace_fragment>\n}' });

interface Leg { side: number; foot: THREE.Vector3 }

/** 觀眾與其他玩家看到的 Q 版角色。所有動作由狀態即時計算,不使用預錄動畫。 */
export class Character {
  readonly root = new THREE.Group();
  readonly tag: THREE.Sprite;
  private inner = new THREE.Group();
  private mat: THREE.Material & { opacity: number };
  private m: Record<string, THREE.Mesh> = {};
  private list: THREE.Mesh[] = [];
  private band: BandMesh;
  private blob: THREE.Mesh; private flat = true;
  private hipYaw = 0; private phase = 0; private moveW = 0; private lean = new THREE.Vector2(); private lv = new THREE.Vector2(); private acc = new THREE.Vector2();
  private chargeW = 0; private recoil = 9; private flinch = new THREE.Vector3(); private flinchV = new THREE.Vector3(); private squash = 0;
  private koT = -1; private koDir = new THREE.Vector2(0, 1); private roll = -1; private rollDir = new THREE.Vector2(0, 1); private spawnT = 9; private tumble = 0; private fresh = true; private gy = 0;
  private legs: Leg[] = [{ side: -1, foot: V() }, { side: 1, foot: V() }];
  private ghosts: { g: THREE.Group; m: THREE.MeshBasicMaterial; t: number; a: number }[] = []; private ghostClock = 0;
  private tagKey = ''; private ctx: CanvasRenderingContext2D;
  readonly headPos = V();
  /** 炸彈傳遞:剩餘生命(-1 = 其他模式)、紅色描邊強度 */
  lives = -1; glow = 0;
  /** 空手的模式(不拿彈弓、名牌不顯示血量)、是否戴著貓咪頭套、危急加速的殘影強度 0~1 */
  bare = false; cat = false; rush = 0; private hood: THREE.Mesh | null = null; private hoodT = 0; private q: Quality;
  /** 沾到墨水的程度與煙霧中名牌的可見度,由 JamFx 設定 */
  ink = 0; fade = 1; private soot = 0; private daze = -1; private slapT = 9; private hull: { g: THREE.Group; m: THREE.ShaderMaterial } | null = null;
  get groundY(): number { return this.gy; }
  headAt(o: THREE.Vector3): void { this.m.head.getWorldPosition(o); }
  onSlap(): void { this.slapT = 0; }
  /** 被炸飛:翻一圈、躺平、頭暈爬起來,全身焦黑到恢復為止 */
  onBoom(dx: number, dz: number, out: boolean): void { this.onKo(dx, dz); this.soot = 1; this.squash = 1; this.roll = -1; if (!out) this.daze = 0; }
  /** 命中停頓:只凍結本機畫面上的這個角色,之後平滑追上真實位置 */
  private stop = 0; private off = V();

  readonly team: number;

  constructor(team: number, q: Quality) {
    this.team = team; this.q = q;
    const P = parts(TEAM[team]);
    this.mat = q === 'low' ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
    const mk = (k: string, g: THREE.BufferGeometry) => { const o = new THREE.Mesh(g, this.mat); o.castShadow = q === 'high'; o.frustumCulled = false; this.m[k] = o; this.list.push(o); this.inner.add(o); };
    mk('head', P.head); mk('torso', P.torso); mk('sling', P.sling);
    for (const s of ['L', 'R']) { mk('ua' + s, P.uarm); mk('fa' + s, P.farm); mk('ha' + s, P.hand); mk('th' + s, P.thigh); mk('sh' + s, P.shin); mk('fo' + s, P.shoe); }
    this.band = new BandMesh(new THREE.MeshLambertMaterial({ color: new THREE.Color(TEAM[team]).lerp(new THREE.Color(0xd9b06a), 0.35), emissive: 0x1a120a }));
    this.inner.add(this.band.mesh); this.root.add(this.inner); this.root.rotation.order = 'YXZ';
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDot(), color: 0x1c0f05, transparent: true, opacity: 0.5, depthWrite: false }));
    this.flat = q !== 'high';
    const c = document.createElement('canvas'); c.width = 256; c.height = 72; this.ctx = c.getContext('2d')!;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); this.tag.renderOrder = 10;
  }
  addTo(s: THREE.Scene): void { s.add(this.root, this.blob, this.tag); }

  // ---- 事件 ----
  onShot(): void { this.recoil = 0; }
  onHit(kx: number, kz: number, power: number): void { this.stop = 0.035 + power * 0.045; this.flinchV.x += kx * 0.9; this.flinchV.z += kz * 0.9; this.squash = 0.6 + power * 0.4; }
  onKo(dx: number, dz: number): void { this.koDir.set(dx, dz); if (this.koDir.lengthSq() < 0.1) this.koDir.set(Math.sin(this.hipYaw), Math.cos(this.hipYaw)); }
  onDodge(dx: number, dz: number): void { this.roll = 0; this.rollDir.set(dx, dz).normalize(); this.ghostClock = 0; }
  onSpawn(): void { this.stop = 0; this.off.set(0, 0, 0); this.spawnT = 0; this.koT = -1; this.fresh = true; this.tumble = 0; this.roll = -1; }
  reset(): void { this.onSpawn(); this.spawnT = 9; this.soot = 0; this.daze = -1; this.glow = 0; this.ink = 0; this.fade = 1; this.lives = -1; this.bare = this.cat = false; this.rush = this.hoodT = 0; if (this.hull) this.hull.g.visible = false; }

  update(dt: number, p: PV, time: number, camera: THREE.Camera, tagThrough: boolean, hidden: boolean, ghost = false): void {
    if (this.stop > 0 && !hidden) { this.stop -= dt; if (this.stop > 0) return; this.off.set(this.root.position.x - p.x, 0, this.root.position.z - p.z); if (this.off.lengthSq() > 4) this.off.set(0, 0, 0); }
    this.off.multiplyScalar(Math.exp(-22 * dt));
    const vx = p.vx, vz = p.vz;
    if (this.fresh || Math.abs(p.y - this.gy) > 1.3) this.gy = p.y; else this.gy += (p.y - this.gy) * damp(17, dt);
    if (this.fresh) { this.hipYaw = p.yaw; this.lv.set(vx, vz); this.fresh = false; }
    // ---- 狀態權重 ----
    if (!p.alive && this.koT < 0) this.koT = 0;
    if (p.alive && this.koT >= 0) { this.koT = -1; if (this.spawnT > 1) this.spawnT = 0; }
    if (this.koT >= 0) this.koT += dt;
    this.spawnT += dt; this.recoil += dt;
    if (p.falling) this.tumble += dt; else if (p.alive) this.tumble = 0;
    const roll = this.roll >= 0 ? (this.roll += dt / 0.36) : -1; if (roll >= 1) this.roll = -1;
    this.slapT += dt; if (this.daze >= 0 && (this.daze += dt) > BOMB.boomSeconds) this.daze = -1;
    if (this.daze < 0 && p.alive && this.soot > 0) this.soot = Math.max(0, this.soot - dt * 3);
    (this.mat as THREE.MeshLambertMaterial).color.setRGB(1 - this.soot * 0.84, 1 - this.soot * 0.87, 1 - this.soot * 0.89); if (this.ink > 0) (this.mat as THREE.MeshLambertMaterial).color.lerp(INK, this.ink * 0.72);
    const grounded = p.alive && !p.falling && this.daze < 0;
    this.chargeW += ((grounded && p.charging ? 1 : 0) - this.chargeW) * damp(16, dt);
    const speed = Math.hypot(vx, vz), walking = grounded && roll < 0 ? speed : 0;
    this.moveW += (smooth(walking / 2.2) - this.moveW) * damp(14, dt);

    // ---- 朝向:髖部跟隨移動方向,上身始終對準瞄準方向 ----
    let twist = 0;
    if (walking > 0.6) { let a = wrap(Math.atan2(-vx, -vz) - p.yaw); if (Math.abs(a) > 1.75) a = wrap(a + Math.PI); twist = clamp(a * 0.62, -0.95, 0.95); }
    if (p.alive) this.hipYaw += wrap(p.yaw + twist - this.hipYaw) * damp(walking > 0.6 ? 13 : 8, dt);
    const chest = clamp(wrap(p.yaw - this.hipYaw), -1.25, 1.25);
    const cy = Math.cos(this.hipYaw), sy = Math.sin(this.hipYaw);
    const loc = (x: number, z: number): [number, number] => [x * cy - z * sy, x * sy + z * cy];

    // 加減速造成的重心變化(起步前傾、急停後仰)
    if (dt > 0) { this.acc.set((vx - this.lv.x) / dt, (vz - this.lv.y) / dt).clampLength(0, 60); this.lv.set(vx, vz); }
    this.lean.lerp(this.acc, damp(9, dt));
    const [ax, az] = loc(this.lean.x, this.lean.y), [lx, lz] = loc(vx, vz);
    this.flinchV.addScaledVector(this.flinch, -170 * dt); this.flinchV.multiplyScalar(Math.exp(-13 * dt)); this.flinch.addScaledVector(this.flinchV, dt); this.flinch.clampLength(0, 0.9);
    const [fx, fz] = loc(this.flinch.x, this.flinch.z);
    this.squash *= Math.exp(-9 * dt);

    // ---- 根節點 ----
    this.blob.visible = this.flat || ghost; const body = !hidden && !ghost; this.root.visible = body && this.koT < 1.9; this.tag.visible = body && p.alive && !p.falling;
    this.root.position.set(p.x + this.off.x, this.gy, p.z + this.off.z); this.root.rotation.set(0, this.hipYaw, 0);
    const pop = this.spawnT < 0.5 ? 0.3 + 0.7 * (1 - Math.pow(1 - this.spawnT / 0.5, 3) * Math.cos(this.spawnT * 14)) : 1;
    const sq = 1 - this.squash * 0.14 * Math.cos((1 - this.squash) * 20);
    this.root.scale.set(pop / Math.sqrt(sq), pop * sq, pop / Math.sqrt(sq));
    this.inner.position.set(0, 0, 0); this.inner.quaternion.identity();
    let tuck = 0, limp = 0;
    if (roll >= 0 && roll < 1) {
      const [rx, rz] = loc(this.rollDir.x, this.rollDir.y), ang = smooth(roll) * Math.PI * 2, h = 0.52; tuck = Math.sin(Math.min(1, roll * 1.15) * Math.PI);
      this.inner.quaternion.setFromAxisAngle(t0.set(rz, 0, -rx).normalize(), ang);
      this.inner.position.copy(t1.set(0, -h, 0).applyQuaternion(this.inner.quaternion)); this.inner.position.y += h + tuck * 0.06;
    }
    if (this.koT >= 0) {
      const t = clamp(this.koT / 0.62, 0, 1), k = t < 0.72 ? Math.pow(t / 0.72, 2.1) : 1 - Math.sin(((t - 0.72) / 0.28) * Math.PI) * 0.09, [rx, rz] = loc(this.koDir.x, this.koDir.y);
      this.inner.quaternion.setFromAxisAngle(t0.set(rz, 0, -rx).normalize(), k * 1.5); this.inner.position.y = 0.13 * k + Math.sin(Math.min(1, t * 1.3) * Math.PI) * 0.2; limp = k;
    }
    if (this.daze >= 0) {
      const t = this.daze, up = BOMB.boomSeconds - 0.95, k = t < up ? smooth(t / 0.62) : 1 - smooth((t - up) / 0.6), air = t < 0.62 ? Math.sin((t / 0.62) * Math.PI) : 0, [rx, rz] = loc(this.koDir.x, this.koDir.y), h = 0.6 * air;
      this.inner.quaternion.setFromAxisAngle(t0.set(rz, 0, -rx).normalize(), k * 1.5 + (t < 0.62 ? smooth(t / 0.62) * Math.PI * 2 : 0));
      if (t > up) this.inner.quaternion.multiply(qS.setFromAxisAngle(t1.set(0, 0, 1), Math.sin(t * 13) * 0.2 * (1 - k)));
      this.inner.position.copy(t1.set(0, -h, 0).applyQuaternion(this.inner.quaternion)); this.inner.position.y += h + 0.13 * k; limp = k;
    }
    if (this.tumble > 0) { const [rx, rz] = loc(vx, vz); this.inner.quaternion.setFromAxisAngle(t0.set(rz || 1, 0.2, -rx).normalize(), this.tumble * 6.5); limp = 1; }

    // ---- 步態:支撐腳以地面速度後移,因此不會滑步 ----
    const run = smooth((speed - 1.5) / 4), duty = 0.62 - 0.24 * run, stride = 0.26 + 0.5 * run;
    this.phase = (this.phase + (walking * dt * duty) / stride) % 1;
    const w = this.moveW, dl = speed > 0.05 ? 1 / speed : 0, mx = lx * dl, mz = lz * dl;
    const breathe = Math.sin(time * 2.1 + this.team) * (1 - w);
    const bob = w * (Math.cos(this.phase * Math.PI * 4) * 0.028 * (0.5 + run)), pelvisY = 0.475 + bob - run * w * 0.02 + breathe * 0.006 - tuck * 0.05 - this.chargeW * 0.035 - clamp(Math.hypot(ax, az) * 0.0012, 0, 0.05);
    const pelvis = t2.set(clamp(ax * 0.0012, -0.05, 0.05) + breathe * 0.006, pelvisY, clamp(az * 0.0012, -0.05, 0.05));
    for (let i = 0; i < 2; i++) {
      const L = this.legs[i], q = (this.phase + (i ? 0.5 : 0)) % 1; let s: number, up = 0;
      if (q < duty) s = 0.5 - q / duty; else { const u = (q - duty) / (1 - duty); s = -0.5 + smooth(u); up = Math.sin(u * Math.PI) * (0.1 + 0.12 * run); }
      const spread = 0.1 + this.chargeW * 0.06 * (1 - w), front = this.chargeW * 0.11 * -L.side * (1 - w) * -1;
      L.foot.set(L.side * spread + mx * s * stride * w, 0.055 + up * w, mz * s * stride * w + front);
      if (tuck > 0) { L.foot.lerp(t0.set(L.side * 0.1, 0.36, -0.22), tuck); }
      if (limp > 0) L.foot.lerp(t0.set(L.side * 0.17, 0.05 + Math.sin(this.koT * 9 + i * 2) * 0.09 * Math.exp(-Math.max(0, this.koT) * 3), 0.05 * L.side), limp);
      const hip = t3.set(L.side * 0.095, 0, 0).applyAxisAngle(UP, chest * 0.15).add(pelvis);
      this.limb(hip, L.foot, THIGH, SHIN, t4.set(L.side * 0.12, 0, -1), i ? 'thR' : 'thL', i ? 'shR' : 'shL');
      const f = this.m[i ? 'foR' : 'foL']; f.position.copy(L.foot); f.rotation.set(up * w * -2.2 * (q > duty + (1 - duty) * 0.5 ? -0.6 : 1), clamp(Math.atan2(-mx, Math.abs(mz) + 0.4) * 0.5 * w, -0.5, 0.5), 0);
    }

    // ---- 軀幹 ----
    const kick = Math.exp(-this.recoil * 11) * Math.cos(this.recoil * 17), pull = this.chargeW * (0.35 + 0.65 * p.charge);
    const pitchLean = -0.1 * run * w * clamp(-mz, -0.4, 1) + pull * 0.2 + kick * 0.2 + clamp(az * 0.0075, -0.3, 0.34) + fz * 0.9 - tuck * 0.9 + limp * 0.12 + p.pitch * 0.18;
    const rollLean = clamp(-ax * 0.006, -0.22, 0.22) - fx * 0.9 - mx * 0.07 * w;
    e0.set(pitchLean, chest * (1 - limp) + pull * -0.32 + Math.sin(this.phase * Math.PI * 2) * 0.11 * w * (1 - this.chargeW), rollLean, 'YXZ');
    qT.setFromEuler(e0);
    const T = this.m.torso; T.position.copy(pelvis); T.quaternion.copy(qT); T.scale.setScalar(1 + breathe * 0.012);
    // 頭:反向補償身體傾斜,視線穩定
    const H = this.m.head; H.position.set(0, 0.76 - tuck * 0.12, 0.0).applyQuaternion(qT).add(pelvis);
    e0.set(p.pitch * 0.75 - fz * 0.7 + (limp ? 0.25 : 0) + pitchLean * 0.25, chest * (1 - limp) + pull * -0.06, rollLean * 0.35 + breathe * 0.02 + pull * 0.09, 'YXZ'); H.quaternion.setFromEuler(e0);
    H.scale.set(1 + this.squash * 0.1, 1 - this.squash * 0.12, 1 + this.squash * 0.1);

    // ---- 手臂與橡皮筋 ----
    const c = this.chargeW, swing = Math.sin(this.phase * Math.PI * 2) * w;
    const aim = t5.set(0, Math.sin(p.pitch), -Math.cos(p.pitch)).applyAxisAngle(UP, chest);
    const hold = (o: THREE.Vector3, x: number, y: number, z: number) => o.set(x, y, z).applyQuaternion(qT).add(pelvis);
    const hl = hold(V6, -0.17, 0.2 + breathe * 0.01, -0.27 - swing * 0.07), hr = hold(V7, 0.2, 0.12 + breathe * 0.01, -0.17 + swing * 0.17);
    const chestP = hold(t0, 0, 0.36, 0), charge = p.charge;
    hl.lerp(t1.copy(chestP).addScaledVector(aim, 0.44 + kick * -0.1).add(t3.set(-0.06, 0.05 + kick * 0.09, 0).applyAxisAngle(UP, chest)), c);
    hr.lerp(t1.copy(chestP).addScaledVector(aim, 0.34 - 0.36 * charge).add(t3.set(0.11 + charge * 0.05, 0.06, 0).applyAxisAngle(UP, chest)), c);
    if (this.recoil < 0.35 && c < 0.6) { const k = 1 - smooth(this.recoil / 0.35); hl.lerp(t1.copy(chestP).addScaledVector(aim, 0.42).add(t3.set(-0.05, 0.12, 0)), k * 0.8); hr.lerp(t1.copy(chestP).addScaledVector(aim, -0.12).add(t3.set(0.24, 0.12, 0)), k * 0.8); }
    // 拍擊:右手由外側往前橫揮
    if (this.slapT < 0.3) { const u = this.slapT / 0.3, k = Math.sin(Math.min(1, u * 1.25) * Math.PI) ** 0.6; hr.lerp(t1.copy(chestP).addScaledVector(aim, 0.5).add(t3.set(0.5 - u * 0.85, 0.12, 0).applyAxisAngle(UP, chest)), Number.isFinite(k) ? k : 0); }
    if (tuck > 0) { hl.lerp(t1.set(-0.12, 0.34, -0.26), tuck); hr.lerp(t1.set(0.12, 0.34, -0.26), tuck); }
    if (limp > 0) { const f = Math.sin(time * 16) * 0.1 * (this.tumble > 0 ? 1 : 0); hl.lerp(t1.set(-0.44, 1.02 + f, 0.05), limp * 0.9); hr.lerp(t1.set(0.44, 1.0 - f, 0.05), limp * 0.9); }
    this.limb(hold(t3, -0.205, 0.345, 0), hl, UARM, FARM, t4.set(-0.75, -1, 0.35), 'uaL', 'faL'); this.limb(hold(t3, 0.205, 0.345, 0), hr, UARM, FARM, t4.set(0.9, -0.55 + c * 0.6, 0.5), 'uaR', 'faR');
    const HL = this.m.haL, HR = this.m.haR; HL.position.copy(hl); HR.position.copy(hr); HL.quaternion.copy(qT); HR.quaternion.copy(qT);
    // 彈弓握在左手:平時隨身體擺動,瞄準時叉架正對射擊方向
    const SG = this.m.sling; e0.set(p.pitch * c - 0.15 - kick * 0.25, chest, 0.12 * (1 - c), 'YXZ'); SG.quaternion.copy(qT).slerp(qS.setFromEuler(e0), c * (1 - limp) * (1 - tuck)); SG.position.set(0, 0.115, -0.01).applyQuaternion(SG.quaternion).add(hl); SG.updateMatrix();
    SG.visible = !this.bare; this.wear(dt);
    const show = !this.bare && this.koT < 0 && this.tumble <= 0 && (this.recoil > 0.22 || p.charging); this.band.mesh.visible = show;
    if (show) {
      t0.set(-TIP_X * SLING, TIP_Y * SLING, 0.01).applyMatrix4(SG.matrix); t1.set(TIP_X * SLING, TIP_Y * SLING, 0.01).applyMatrix4(SG.matrix);
      const apex = t3.copy(t0).add(t1).multiplyScalar(0.5).add(t4.set(0, -0.07, 0.03).applyQuaternion(SG.quaternion)).lerp(hr, smooth(c * 1.3)); this.band.stretch(t0, t1, apex, 0.021, c * charge, time);
    }

    // ---- 透明度、影子、殘影、名牌 ----
    const fade = this.koT > 1.35 ? clamp(1 - (this.koT - 1.35) / 0.5, 0, 1) : p.protect ? 0.55 + 0.25 * Math.sin(time * 14) : this.spawnT < 0.4 ? this.spawnT / 0.4 : p.connected ? 1 : 0.45;
    const tr = fade < 0.99; if (this.mat.transparent !== tr) { this.mat.transparent = tr; this.mat.needsUpdate = true; } this.mat.opacity = fade;
    this.blob.position.set(p.x, p.y + 0.024, p.z); (this.blob.material as THREE.MeshBasicMaterial).opacity = hidden || p.falling || p.y < -0.1 || this.koT > 1.85 ? 0 : 0.5 * fade;
    this.root.updateMatrixWorld(true);
    this.headPos.set(p.x, p.y + 1.3, p.z);
    this.trailGhosts(dt, roll >= 0 && !hidden, body && this.q !== 'low' && speed > 4 ? this.rush : 0); this.outline();
    if (this.tag.visible) this.drawTag(p, camera, tagThrough);
  }

  /** 貓咪頭套:從上方套下來,蹦一下定位;摘下時縮小消失 */
  private wear(dt: number): void {
    this.hoodT = clamp(this.hoodT + (this.cat ? dt / 0.42 : -dt / 0.2), 0, 1); const H = this.m.head, k = this.hoodT; H.visible = k < 0.9; if (this.hood) this.hood.visible = k > 0; if (!k) return;
    if (!this.hood) { this.hood = new THREE.Mesh(catHood(TEAM[this.team]), this.mat); this.hood.castShadow = this.q === 'high'; this.hood.frustumCulled = false; this.inner.add(this.hood); }
    const h = this.hood, drop = this.cat ? 1 - smooth(k / 0.6) : 0, b = this.cat && k > 0.5 ? Math.sin((k - 0.5) * 2 * Math.PI) * 0.14 : 0; h.quaternion.copy(H.quaternion); h.position.set(0, drop * 0.75, 0).applyQuaternion(H.quaternion).add(H.position); h.scale.copy(H.scale).multiplyScalar(this.cat ? 0.6 + 0.4 * smooth(k / 0.6) : k); h.scale.x *= 1 + b; h.scale.z *= 1 + b; h.scale.y *= 1 - b;
  }

  /** 解析式兩段 IK */
  private limb(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, k1: string, k2: string): void {
    const d = k0.subVectors(b, a), len = d.length(), D = clamp(len, 0.03, (l1 + l2) * 0.999); if (len > D) b.copy(a).addScaledVector(d, D / len);
    d.normalize(); const x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const n = k1v.copy(pole).addScaledVector(d, -pole.dot(d)).normalize(), e = k2v.copy(a).addScaledVector(d, x).addScaledVector(n, h);
    const put = (m: THREE.Mesh, p: THREE.Vector3, q: THREE.Vector3) => { const v = k3.subVectors(p, q), L = v.length() || 1e-4; m.position.copy(p).add(q).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, v.multiplyScalar(1 / L)); m.scale.set(1, L + 0.03, 1); };
    put(this.m[k1], a, e); put(this.m[k2], e, b);
  }

  private outline(): void {
    const on = this.glow > 0.01 && this.root.visible; if (!on && !this.hull) return;
    if (!this.hull) {
      const m = hull(), g = new THREE.Group(); for (const s of this.list) { if (s === this.m.sling) continue; const o = new THREE.Mesh(s.geometry, m); o.matrixAutoUpdate = false; o.frustumCulled = false; o.userData.s = s; g.add(o); }
      this.root.parent!.add(g); this.hull = { g, m };
    }
    this.hull.g.visible = on; if (!on) return; this.hull.m.uniforms.a.value = Math.min(0.9, this.glow);
    for (const o of this.hull.g.children) { o.matrix.copy((o.userData.s as THREE.Mesh).matrixWorld); o.matrixWorldNeedsUpdate = true; }
  }

  private trailGhosts(dt: number, on: boolean, rush: number): void {
    if (on || rush > 0) {
      this.ghostClock -= dt;
      if (this.ghostClock <= 0) {
        this.ghostClock = on ? 0.075 : 0.11;
        let g = this.ghosts.find((q) => q.t <= 0);
        if (!g && this.ghosts.length < 4) {
          const m = new THREE.MeshBasicMaterial({ color: TEAM[this.team], transparent: true, depthWrite: false }), grp = new THREE.Group();
          for (const s of this.list) { const o = new THREE.Mesh(s.geometry, m); o.matrixAutoUpdate = false; o.frustumCulled = false; grp.add(o); }
          this.root.parent!.add(grp); this.ghosts.push((g = { g: grp, m, t: 0, a: 0.36 }));
        }
        if (g) { g.t = 0.32; g.a = on ? 0.36 : 0.2 * rush; g.g.visible = true; g.g.children.forEach((o, i) => { o.matrix.copy(this.list[i].matrixWorld); o.matrixWorldNeedsUpdate = true; }); }
      }
    }
    for (const g of this.ghosts) if (g.t > 0) { g.t -= dt; g.m.opacity = Math.max(0, g.t / 0.32) * g.a; if (g.t <= 0) g.g.visible = false; }
  }

  private drawTag(p: PV, camera: THREE.Camera, through: boolean): void {
    const key = `${p.name}|${p.hp}|${p.connected}|${this.lives}|${this.bare}|${this.cat}`;
    if (key !== this.tagKey) {
      this.tagKey = key; const g = this.ctx; g.clearRect(0, 0, 256, 72);
      g.font = '600 32px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(20,10,4,.85)'; g.shadowBlur = 7; g.fillStyle = this.cat ? '#ffc266' : '#fff'; g.fillText(p.connected ? p.name : `${p.name} 斷線`, 128, 24); g.shadowBlur = 0;
      if (this.lives >= 0) { for (let i = 0; i < BOMB.lives; i++) { g.beginPath(); g.arc(128 + (i - (BOMB.lives - 1) / 2) * 26, 56, 8, 0, 7); g.fillStyle = 'rgba(20,12,6,.6)'; g.fill(); if (i < this.lives) { g.beginPath(); g.arc(128 + (i - (BOMB.lives - 1) / 2) * 26, 56, 6.2, 0, 7); g.fillStyle = TEAM_CSS[this.team]; g.fill(); } } (this.tag.material.map as THREE.Texture).needsUpdate = true; }
      else if (!this.bare) { g.fillStyle = 'rgba(20,12,6,.6)'; g.fillRect(48, 50, 160, 11); g.fillStyle = TEAM_CSS[this.team]; g.fillRect(49.5, 51.5, 157 * (p.hp / 100), 8); }
      (this.tag.material.map as THREE.Texture).needsUpdate = true;
    }
    this.tag.material.depthTest = !through; this.tag.material.opacity = this.fade;
    this.tag.position.set(p.x, this.gy + 1.98 + this.hoodT * 0.16, p.z); const d = camera.position.distanceTo(this.tag.position), s = clamp(d * 0.105, 0.9, 4.2); this.tag.scale.set(s, s * 0.281, 1); this.tag.position.y += s * 0.06;
  }
}
const t0 = V(), t1 = V(), t2 = V(), t3 = V(), t4 = V(), t5 = V(), V6 = V(), V7 = V(), k0 = V(), k1v = V(), k2v = V(), k3 = V(), qT = new THREE.Quaternion(), qS = new THREE.Quaternion(), e0 = new THREE.Euler();

const INK = new THREE.Color(0x10122a);
