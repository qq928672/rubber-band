import * as THREE from 'three';
import { BAL } from '../../../shared/config';
import { BandMesh } from './bandMesh';
import { TEAM } from './palette';
import { TIP_X, TIP_Y, slingGeometry } from './sling';

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const SKIN = 0xf0c096;

interface Finger { a: THREE.Group; b: THREE.Group; tip: THREE.Object3D; baseZ: number; baseX: number; l1: number; l2: number }

/** 手掌座標:手指朝 +Y,掌心朝 -Z,mirror=1 為左手(拇指在 +X) */
class Hand {
  readonly g = new THREE.Group();
  /** 前臂獨立於手掌,永遠連向畫面外的手肘 */
  readonly arm = new THREE.Group();
  readonly f: Finger[] = [];
  constructor(mirror: number, skin: THREE.Material, sleeve: THREE.Material, cuff: THREE.Material) {
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.frustumCulled = false; p.add(o); return o; };
    add(new THREE.CapsuleGeometry(0.03, 0.03, 8, 20).rotateZ(Math.PI / 2).scale(1.02, 1.28, 0.62), skin, this.g, 0, 0, 0);
    add(new THREE.SphereGeometry(0.021, 10, 8).scale(1, 1.4, 1), skin, this.g, mirror * 0.027, -0.013, -0.008);
    const finger = (x: number, y: number, z: number, l: number, r: number, rz: number, rx = 0) => {
      const a = new THREE.Group(); a.position.set(x, y, z); a.rotation.z = rz; this.g.add(a);
      add(new THREE.CapsuleGeometry(r, l, 4, 9), skin, a, 0, l / 2, 0); const b = new THREE.Group(); b.position.y = l; a.add(b);
      add(new THREE.CapsuleGeometry(r * 0.92, l * 0.82, 4, 9), skin, b, 0, l * 0.41, 0); const tip = new THREE.Object3D(); tip.position.y = l * 0.82 + r * 0.4; b.add(tip);
      this.f.push({ a, b, tip, baseZ: rz, baseX: rx, l1: l, l2: tip.position.y });
    };
    // 0 食指 1 中指 2 無名指 3 小指 4 拇指
    finger(mirror * 0.029, 0.034, 0, 0.037, 0.0098, -mirror * 0.07); finger(mirror * 0.0095, 0.038, 0, 0.041, 0.0102, 0); finger(-mirror * 0.0095, 0.036, 0, 0.037, 0.0098, mirror * 0.05); finger(-mirror * 0.028, 0.03, 0, 0.029, 0.0088, mirror * 0.12);
    finger(mirror * 0.036, -0.012, -0.006, 0.033, 0.0112, -mirror * 0.95, -0.12);
    add(new THREE.SphereGeometry(0.0215, 18, 14), skin, this.arm, 0, 0, 0); add(new THREE.CylinderGeometry(0.0213, 0.025, 0.05, 18), skin, this.arm, 0, -0.025, 0); add(new THREE.CylinderGeometry(0.0315, 0.0335, 0.016, 20), cuff, this.arm, 0, -0.036, 0); add(new THREE.CylinderGeometry(0.031, 0.05, 0.5, 20), sleeve, this.arm, 0, -0.292, 0);
  }
  aimArm(ex: number, ey: number, ez: number): void {
    this.g.updateMatrix(); this.arm.position.set(0, -0.043, 0.002).applyMatrix4(this.g.matrix);
    this.arm.quaternion.setFromUnitVectors(DOWN, v9.set(ex, ey, ez).sub(this.arm.position).normalize());
  }
  /** 彎曲 0 伸直 ~ 1 握緊 */
  curl(i: number, a: number, spread = 0): void { const f = this.f[i]; f.b.rotation.x = -a * 1.7; f.a.rotation.set(f.baseX - a * 1.45, 0, f.baseZ + spread); }
  /** 兩段式 IK:指尖移到手掌座標 t,hinge 為彎曲軸;w = 0 維持原姿勢,1 完全到位 */
  reach(i: number, t: THREE.Vector3, hinge: THREE.Vector3, w: number): void {
    if (w <= 0) return;
    const f = this.f[i], d = r0.copy(t).sub(f.a.position), D = clamp(d.length(), Math.abs(f.l1 - f.l2) + 1e-4, f.l1 + f.l2 - 1e-4), bend = Math.acos(clamp((D * D - f.l1 * f.l1 - f.l2 * f.l2) / (2 * f.l1 * f.l2), -1, 1));
    d.normalize(); const u = r1.set(0, f.l1 + f.l2 * Math.cos(bend), -f.l2 * Math.sin(bend)).normalize(), h = r2.copy(hinge).addScaledVector(d, -hinge.dot(d)).normalize();
    const from = m1.makeBasis(X, u, r3.crossVectors(X, u)), to = m2.makeBasis(h, d, r4.crossVectors(h, d));
    q1.setFromRotationMatrix(to.multiply(from.transpose())); f.a.quaternion.slerp(q1, w); f.b.rotation.x += (-bend - f.b.rotation.x) * w;
  }
  /** 食指與拇指指腹夾住 PINCH,w = 0 張開、1 夾緊 */
  pinch(w: number): void { this.reach(0, PINCH_I, HINGE_I, w); this.reach(4, PINCH_T, HINGE_T, w); }
}

export interface HandState { alive: boolean; charging: boolean; charge: number; speed: number; dodging: boolean; yaw: number; pitch: number; bell: boolean; ammo?: number }

/** 第一人稱雙手。以獨立場景與相機繪製,不會插進牆裡。 */
export class FirstPersonHands {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(48, 1, 0.02, 4);
  private L: Hand; private R: Hand; private band: BandMesh; private team = -1; private sleeve: THREE.MeshLambertMaterial; private bandMat: THREE.MeshLambertMaterial;
  private sling = new THREE.Group(); private rig = new THREE.Group(); private mount = new THREE.Group();
  private draw = 0; private shotT = 9; private shotP = 0; private walk = 0; private bob = 0; private sway = new THREE.Vector2(); private last = { yaw: 0, pitch: 0 }; private hitV = 0; private hitX = 0; private dodgeT = 9; private dodgeSide = 0; private down = 0; private ready = 1;
  private apexSnap = new THREE.Vector3();

  constructor() {
    const skin = new THREE.MeshLambertMaterial({ color: SKIN }), cuff = new THREE.MeshLambertMaterial({ color: 0xf7f3e8 });
    this.sleeve = new THREE.MeshLambertMaterial({ color: 0xffffff }); this.bandMat = new THREE.MeshLambertMaterial({ emissive: 0x20140a });
    this.L = new Hand(1, skin, this.sleeve, cuff); this.R = new Hand(-1, skin, this.sleeve, cuff); this.band = new BandMesh(this.bandMat);
    const S = slingGeometry(1, 18); this.sling.add(new THREE.Mesh(S.wood, new THREE.MeshLambertMaterial({ color: 0xa8683a })), new THREE.Mesh(S.wrap, this.sleeve)); this.sling.children.forEach((o) => (o.frustumCulled = false));
    this.rig.add(this.sling, this.L.g, this.R.g, this.L.arm, this.R.arm, this.band.mesh); // 比照手機射擊遊戲:雙手偏右下,準星周圍淨空
    this.mount.add(this.rig); this.scene.add(this.mount);
    this.scene.add(new THREE.HemisphereLight(0xfff2dc, 0x9a6a42, 1.9)); const d = new THREE.DirectionalLight(0xffdcae, 2.3); d.position.set(-1.2, 2, 1); this.scene.add(d);
  }
  setTeam(t: number): void { if (t === this.team) return; this.team = t; const c = new THREE.Color(TEAM[t]); this.sleeve.color.copy(c); this.bandMat.color.copy(c).lerp(new THREE.Color(0xd9b06a), 0.35); }
  onShot(power: number): void { this.shotT = 0; this.shotP = power; this.ready = 0; }
  onHit(dir: number, power: number): void { this.hitV += (0.5 + power) * 1.1; this.hitX = dir; }
  onDodge(side: number): void { this.dodgeT = 0; this.dodgeSide = side; }

  update(dt: number, s: HandState, time: number, aspect: number): void {
    if (this.camera.aspect !== aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.shotT += dt; this.dodgeT += dt;
    this.draw += ((s.charging ? 0.12 + 0.88 * s.charge : 0) - this.draw) * damp(s.charging ? 26 : 34, dt);
    this.down += ((s.alive ? 0 : 1) - this.down) * damp(9, dt);
    this.ready = Math.min(1, this.ready + dt / ((s.bell ? BAL.bellFireCooldown : BAL.fireCooldown) * 0.95)); if (s.charging) this.ready = 1;
    const mv = clamp(s.speed / BAL.moveSpeed, 0, 1); this.walk += (mv - this.walk) * damp(10, dt); this.bob += dt * (5 + 6.5 * this.walk);
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), dy = wrap(s.yaw - this.last.yaw), dp = s.pitch - this.last.pitch; this.last.yaw = s.yaw; this.last.pitch = s.pitch;
    if (Math.abs(dy) < 1) { this.sway.x += (clamp(dy * 0.75, -0.055, 0.055) - this.sway.x) * damp(10, dt); this.sway.y += (clamp(dp * 0.75, -0.045, 0.045) - this.sway.y) * damp(10, dt); }
    this.hitV *= Math.exp(-9 * dt);

    const kick = Math.exp(-this.shotT * 13) * (0.45 + 0.55 * this.shotP), spring = kick * Math.cos(this.shotT * 27), breathe = Math.sin(time * 1.9), dg = this.dodgeT < 0.4 ? Math.sin((this.dodgeT / 0.4) * Math.PI) : 0;
    const shake = this.hitV * Math.sin(time * 62) * 0.012;
    // 整體位移:呼吸、步伐、視角慣性、閃避、受擊、倒地
    this.mount.position.set(0.062, -0.068 - this.draw * 0.012, -0.13);
    this.rig.position.set(Math.sin(this.bob) * 0.0075 * this.walk + this.sway.x - dg * this.dodgeSide * 0.05 + shake + this.hitX * this.hitV * 0.014, breathe * 0.0028 - Math.abs(Math.cos(this.bob)) * 0.0085 * this.walk + this.sway.y * -1 - dg * 0.045 - this.down * 0.4 - this.hitV * 0.014, dg * 0.02 + this.hitV * 0.02);
    this.rig.rotation.set(this.down * -0.5 + shake * 0.6, 0, dg * this.dodgeSide * 0.17 + shake + this.sway.x * -0.6);

    // ---- 左手:握住彈弓,拉越滿手臂越往前頂 ----
    const L = this.L, G = this.sling, d = this.draw, tense = d > 0.98 ? Math.sin(time * 71) * 0.0011 : 0;
    G.position.set(-0.004 + tense, -0.118 + spring * 0.02 + d * 0.006, -0.40 - d * 0.045 + spring * 0.05); G.rotation.set(-0.1 + spring * 0.5 + d * 0.07, 0.06, 0.2 - d * 0.05);
    G.updateMatrix();
    L.g.quaternion.setFromRotationMatrix(BASIS_L); q0.setFromEuler(LH); L.g.quaternion.multiply(q0).premultiply(G.quaternion);
    L.g.position.set(0, -0.05, 0).applyMatrix4(G.matrix).sub(v5.copy(GRIP).applyQuaternion(L.g.quaternion));
    L.curl(0, 0.8 + kick * 0.05); L.curl(1, 0.84); L.curl(2, 0.88); L.curl(3, 0.92); L.reach(4, THUMB_L, HINGE_TL, 1);
    const A = v0.set(-TIP_X, TIP_Y, 0.004).applyMatrix4(G.matrix), B = v1.set(TIP_X, TIP_Y, 0.004).applyMatrix4(G.matrix), mid = v2.addVectors(A, B).multiplyScalar(0.5);

    // ---- 右手:平時就捏著橡皮筋,蓄力時沿發射線往後拉 ----
    const restApex = v4.copy(mid).add(v5.set(0.034, -0.026, 0.07)), full = v3.set(0.074, -0.062, -0.262);
    const apex = v6.copy(restApex).lerp(full, d); apex.x += tense; apex.y += breathe * 0.0012 * (1 - d);
    if (s.charging) this.apexSnap.copy(apex);
    const t = this.shotT, loose = !s.charging && t < 0.34;
    // 放手:手指彈開、手順勢往後,落到畫面下方取新的一條,再帶回叉架
    const open = loose ? smooth(t / 0.025) * (1 - smooth((t - 0.1) / 0.07)) : 0, hp = v8.copy(apex);
    if (loose) {
      const back = v5.copy(this.apexSnap).add(v9.set(0.03, -0.006, 0.03).multiplyScalar(smooth(t / 0.07)));
      hp.copy(back).lerp(v9.set(0.12, -0.25, -0.27), smooth((t - 0.05) / 0.12)).lerp(restApex, smooth((t - 0.17) / 0.17));
    }
    const R = this.R; R.g.quaternion.setFromRotationMatrix(BASIS); q0.setFromEuler(e0.set(RH.x - open * 0.2, RH.y + d * 0.1, RH.z - open * 0.12)); R.g.quaternion.multiply(q0);
    R.curl(0, 0.3 - open * 0.2); R.curl(4, 0.1, -0.2 + open * 0.2); R.curl(1, 0.9 - open * 0.55); R.curl(2, 0.96 - open * 0.55); R.curl(3, 1 - open * 0.55); R.pinch(1 - open);
    R.g.position.copy(hp).sub(v5.copy(PINCH).applyQuaternion(R.g.quaternion));
    L.aimArm(-0.15, -0.6, -0.1); R.aimArm(0.4, -0.5, 0.02);

    // ---- 橡皮筋:尾端永遠落在右手指腹之間 ----
    const TH = s.ammo === 2 ? 0.0098 : 0.0052, B3 = this.band; B3.mesh.visible = s.alive || this.down < 0.5;
    if (loose && t < 0.055) { const k = t / 0.055; v9.copy(this.apexSnap).lerp(v5.copy(mid).add(v7.set(0, 0.03, -0.5)), k); A.lerp(v9, k * 0.8); B.lerp(v9, k * 0.8); B3.stretch(A, B, v9, TH, 1 - k, time); }
    else if (loose && t < 0.15) B3.mesh.visible = false;
    else if (loose) { const k = smooth((t - 0.22) / 0.12), c = v9.copy(hp); A.lerp(v5.copy(c).add(v7.set(-0.022, 0.018, -0.02)), 1 - k); B.lerp(v5.copy(c).add(v7.set(0.006, -0.024, -0.03)), 1 - k); B3.stretch(A, B, c, TH, 0.1, time); }
    else B3.stretch(A, B, hp, TH, clamp(0.15 + d * 0.85, 0, 1), time);
  }
}
/** 左手基準姿勢:手指朝前環握、掌心朝右、拇指在上 */
const BASIS_L = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)), GRIP = new THREE.Vector3(0.002, 0.036, -0.03), THUMB_L = new THREE.Vector3(0.026, 0.044, -0.046), HINGE_TL = new THREE.Vector3(0.6, 0.2, 0.6);
export const LH = new THREE.Euler(-0.35, 0, 0);
/** 右手手掌座標中的捏點,以及食指/拇指指腹各自的位置與彎曲軸 */
const PINCH = new THREE.Vector3(-0.034, 0.046, -0.042), PINCH_I = new THREE.Vector3(-0.033, 0.0535, -0.0455), PINCH_T = new THREE.Vector3(-0.035, 0.0385, -0.0385), HINGE_I = new THREE.Vector3(1, 0, 0), HINGE_T = new THREE.Vector3(0.75, 0.1, -0.65);
/** 右手拉弓時的手腕角度 */
export const RH = new THREE.Vector3(-0.85, -0.55, -0.12), X = new THREE.Vector3(1, 0, 0);
const r0 = new THREE.Vector3(), r1 = new THREE.Vector3(), r2 = new THREE.Vector3(), r3 = new THREE.Vector3(), r4 = new THREE.Vector3(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), q1 = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);
const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3(), v6 = new THREE.Vector3(), v7 = new THREE.Vector3(), v8 = new THREE.Vector3(), v9 = new THREE.Vector3(), q0 = new THREE.Quaternion(), e0 = new THREE.Euler();
/** 右手基準姿勢:手指朝前、掌心朝左、拇指朝上 */
const BASIS = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));
