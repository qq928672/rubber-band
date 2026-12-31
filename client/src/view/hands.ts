import * as THREE from 'three';
import { BAL } from '../../../shared/config';
import { BandMesh } from './bandMesh';
import { TEAM } from './palette';
import { TIP_X, TIP_Y, slingGeometry } from './sling';

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const SKIN = 0xf0c096;

/** 圓形手:和場上人物同一種造型,就是一顆圓手。原點在手的中心。 */
class Hand {
  readonly g = new THREE.Group();
  /** 前臂獨立於手掌,永遠連向畫面外的手肘 */
  readonly arm = new THREE.Group();
  constructor(skin: THREE.Material, sleeve: THREE.Material, cuff: THREE.Material) {
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.frustumCulled = false; p.add(o); return o; };
    add(new THREE.SphereGeometry(0.043, 28, 20).scale(1, 1.04, 0.94), skin, this.g, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.035, 0.037, 0.018, 24), cuff, this.arm, 0, -0.043, 0); add(new THREE.CylinderGeometry(0.0345, 0.052, 0.5, 24), sleeve, this.arm, 0, -0.3, 0);
  }
  aimArm(ex: number, ey: number, ez: number): void { this.arm.position.copy(this.g.position); this.arm.quaternion.setFromUnitVectors(DOWN, v9.set(ex, ey, ez).sub(this.arm.position).normalize()); }
}

export interface HandState { alive: boolean; charging: boolean; charge: number; speed: number; dodging: boolean; yaw: number; pitch: number; bell: boolean; ammo?: number; /** 炸彈傳遞:空手,持有炸彈時舉起手準備拍人 */ bomb?: 'free' | 'hold' }

/** 第一人稱雙手。以獨立場景與相機繪製,不會插進牆裡。 */
export class FirstPersonHands {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(48, 1, 0.02, 4);
  private L: Hand; private R: Hand; private band: BandMesh; private team = -1; private skin: THREE.MeshLambertMaterial; private sleeve: THREE.MeshLambertMaterial; private bandMat: THREE.MeshLambertMaterial;
  private sling = new THREE.Group(); private rig = new THREE.Group(); private mount = new THREE.Group();
  private draw = 0; private shotT = 9; private shotP = 0; private walk = 0; private bob = 0; private sway = new THREE.Vector2(); private last = { yaw: 0, pitch: 0 }; private hitV = 0; private hitX = 0; private dodgeT = 9; private dodgeSide = 0; private down = 0; private ready = 1;
  private apexSnap = new THREE.Vector3();

  constructor() {
    const skin = (this.skin = new THREE.MeshLambertMaterial({ color: SKIN })), cuff = new THREE.MeshLambertMaterial({ color: 0xf7f3e8 });
    this.sleeve = new THREE.MeshLambertMaterial({ color: 0xffffff }); this.bandMat = new THREE.MeshLambertMaterial({ emissive: 0x20140a });
    this.L = new Hand(skin, this.sleeve, cuff); this.R = new Hand(skin, this.sleeve, cuff); this.band = new BandMesh(this.bandMat);
    const S = slingGeometry(1, 18); this.sling.add(new THREE.Mesh(S.wood, new THREE.MeshLambertMaterial({ color: 0xa8683a })), new THREE.Mesh(S.wrap, this.sleeve)); this.sling.children.forEach((o) => (o.frustumCulled = false));
    this.rig.add(this.sling, this.L.g, this.R.g, this.L.arm, this.R.arm, this.band.mesh); // 比照手機射擊遊戲:雙手偏右下,準星周圍淨空
    this.mount.add(this.rig); this.scene.add(this.mount);
    this.scene.add(new THREE.HemisphereLight(0xfff2dc, 0x9a6a42, 1.9)); const d = new THREE.DirectionalLight(0xffdcae, 2.3); d.position.set(-1.2, 2, 1); this.scene.add(d);
  }
  setTeam(t: number): void { if (t === this.team) return; this.team = t; const c = new THREE.Color(TEAM[t]); this.sleeve.color.copy(c); this.bandMat.color.copy(c).lerp(new THREE.Color(0xd9b06a), 0.35); }
  /** 變成貓:手也換成橘貓的顏色 */
  setCat(on: boolean): void { this.skin.color.setHex(on ? 0xf2a950 : SKIN); }
  onShot(power: number): void { this.shotT = 0; this.shotP = power; this.ready = 0; }
  private slapT = 9; private raise = 0;
  onSlap(): void { this.slapT = 0; }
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

    const bare = !!s.bomb; this.sling.visible = this.L.g.visible = this.L.arm.visible = !bare; this.slapT += dt;
    if (bare) {
      this.band.mesh.visible = false; this.raise += ((s.bomb === 'hold' ? 1 : 0) - this.raise) * damp(9, dt); const u = this.slapT / 0.3, on = u < 1 ? Math.sin(Math.min(1, u * 1.15) * Math.PI) : 0, sweep = smooth(u * 1.2), R = this.R, r = this.raise, tr = r * Math.sin(time * 38) * 0.0013;
      R.g.position.set(0.16 - r * 0.04 + tr, -0.25 + r * 0.145, -0.4).lerp(v5.set(0.17 - sweep * 0.34, -0.09 + on * 0.02, -0.5), on > 0 ? Math.min(1, on * 1.7) : 0); R.g.rotation.set(-0.2, 0.2, 0.25 + on * 0.7 - sweep * on * 0.5);
      R.aimArm(0.42, -0.56, 0.02); return;
    }
    // ---- 左手:握住彈弓,拉越滿手臂越往前頂 ----
    const L = this.L, G = this.sling, d = this.draw, tense = d > 0.98 ? Math.sin(time * 71) * 0.0011 : 0;
    G.position.set(-0.004 + tense, -0.118 + spring * 0.02 + d * 0.006, -0.40 - d * 0.045 + spring * 0.05); G.rotation.set(-0.1 + spring * 0.5 + d * 0.07, 0.06, 0.2 - d * 0.05);
    G.updateMatrix();
    L.g.quaternion.copy(G.quaternion); L.g.position.set(-0.006, -0.056, 0.008).applyMatrix4(G.matrix);
    const A = v0.set(-TIP_X, TIP_Y, 0.004).applyMatrix4(G.matrix), B = v1.set(TIP_X, TIP_Y, 0.004).applyMatrix4(G.matrix), mid = v2.addVectors(A, B).multiplyScalar(0.5);

    // ---- 右手:平時就拉著橡皮筋,蓄力時沿發射線往後拉 ----
    const restApex = v4.copy(mid).add(v5.set(0.034, -0.026, 0.07)), full = v3.set(0.074, -0.062, -0.262);
    const apex = v6.copy(restApex).lerp(full, d); apex.x += tense; apex.y += breathe * 0.0012 * (1 - d);
    if (s.charging) this.apexSnap.copy(apex);
    const t = this.shotT, loose = !s.charging && t < 0.34;
    // 放手:手順勢往後,落到畫面下方取新的一條,再帶回叉架
    const open = loose ? smooth(t / 0.025) * (1 - smooth((t - 0.1) / 0.07)) : 0, hp = v8.copy(apex);
    if (loose) {
      const back = v5.copy(this.apexSnap).add(v9.set(0.03, -0.006, 0.03).multiplyScalar(smooth(t / 0.07)));
      hp.copy(back).lerp(v9.set(0.12, -0.25, -0.27), smooth((t - 0.05) / 0.12)).lerp(restApex, smooth((t - 0.17) / 0.17));
    }
    const R = this.R; R.g.rotation.set(-0.35 - open * 0.3, 0.2 + d * 0.1, 0.3 - open * 0.4); R.g.position.copy(hp).add(v5.set(0.016, -0.014, 0.036));
    L.aimArm(-0.15, -0.6, -0.1); R.aimArm(0.4, -0.5, 0.02);

    // ---- 橡皮筋:尾端永遠落在右手前緣 ----
    const TH = s.ammo === 2 ? 0.0098 : 0.0052, B3 = this.band; B3.mesh.visible = s.alive || this.down < 0.5;
    if (loose && t < 0.055) { const k = t / 0.055; v9.copy(this.apexSnap).lerp(v5.copy(mid).add(v7.set(0, 0.03, -0.5)), k); A.lerp(v9, k * 0.8); B.lerp(v9, k * 0.8); B3.stretch(A, B, v9, TH, 1 - k, time); }
    else if (loose && t < 0.15) B3.mesh.visible = false;
    else if (loose) { const k = smooth((t - 0.22) / 0.12), c = v9.copy(hp); A.lerp(v5.copy(c).add(v7.set(-0.022, 0.018, -0.02)), 1 - k); B.lerp(v5.copy(c).add(v7.set(0.006, -0.024, -0.03)), 1 - k); B3.stretch(A, B, c, TH, 0.1, time); }
    else B3.stretch(A, B, hp, TH, clamp(0.15 + d * 0.85, 0, 1), time);
  }
}
const DOWN = new THREE.Vector3(0, -1, 0);
const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3(), v6 = new THREE.Vector3(), v7 = new THREE.Vector3(), v8 = new THREE.Vector3(), v9 = new THREE.Vector3();
