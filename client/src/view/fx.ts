import * as THREE from 'three';
import { softDot } from './textures';

const MAX = 220;
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; g: number; drag: number; r: number; gg: number; b: number }

/** 輕量粒子與衝擊環。全部粒子一次 draw call。 */
export class Fx {
  private ps: P[] = [];
  private geo = new THREE.BufferGeometry();
  private pos = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3); private col = new THREE.BufferAttribute(new Float32Array(MAX * 4), 4); private siz = new THREE.BufferAttribute(new Float32Array(MAX), 1);
  private rings: { m: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; t: number; d: number; s: number; o: number }[] = [];
  readonly mat: THREE.ShaderMaterial;
  private scene: THREE.Scene;
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    for (const [n, a] of [['position', this.pos], ['pcolor', this.col], ['psize', this.siz]] as const) this.geo.setAttribute(n, a.setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: softDot() }, h: { value: 800 } }, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec4 pcolor;attribute float psize;varying vec4 c;uniform float h;void main(){c=pcolor;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(90.,psize*h/max(.3,-m.z));}',
      fragmentShader: 'uniform sampler2D map;varying vec4 c;void main(){float a=texture2D(map,gl_PointCoord).a*c.a;if(a<.01)discard;gl_FragColor=vec4(c.rgb,a);\n#include <colorspace_fragment>\n}',
    });
    const pts = new THREE.Points(this.geo, this.mat); pts.frustumCulled = false; pts.renderOrder = 6; scene.add(pts);
  }
  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: THREE.Color, g = 9, drag = 2): void {
    if (this.ps.length >= MAX) this.ps.shift();
    this.ps.push({ x, y, z, vx, vy, vz, life, max: life, size, g, drag, r: c.r, gg: c.g, b: c.b });
  }
  private burst(n: number, x: number, y: number, z: number, sp: number, life: number, size: number, c: THREE.Color, dir?: THREE.Vector3, g = 9): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, u = Math.random() * 2 - 1, s = Math.sqrt(1 - u * u), k = sp * (0.35 + Math.random() * 0.65);
      let vx = Math.cos(a) * s * k, vy = u * k + sp * 0.2, vz = Math.sin(a) * s * k; if (dir) { vx = vx * 0.6 + dir.x * k; vy = vy * 0.6 + dir.y * k; vz = vz * 0.6 + dir.z * k; }
      this.emit(x, y, z, vx, vy, vz, life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.7), c, g);
    }
  }
  /** 沿 dir 展開的衝擊環 */
  ring(x: number, y: number, z: number, dir: THREE.Vector3, size: number, dur: number, color: THREE.ColorRepresentation, op = 0.7): void {
    let r = this.rings.find((q) => q.t >= q.d);
    if (!r) { if (this.rings.length > 9) return; const m = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 5; this.scene.add(m); this.rings.push((r = { m, t: 0, d: 1, s: 1, o: 1 })); }
    r.t = 0; r.d = dur; r.s = size; r.o = op; r.m.visible = true; r.m.position.set(x, y, z); r.m.quaternion.setFromUnitVectors(Z, D.copy(dir).normalize()); r.m.material.color.set(color);
  }
  launch(x: number, y: number, z: number, d: THREE.Vector3, charge: number, team: THREE.Color): void {
    if (charge > 0.55) { this.ring(x + d.x * 0.6, y + d.y * 0.6, z + d.z * 0.6, d, 0.55 + charge * 0.7, 0.24, 0xfff3d8, 0.5); if (charge > 0.92) this.ring(x + d.x * 1.7, y + d.y * 1.7, z + d.z * 1.7, d, 0.8, 0.3, team, 0.55); }
  }
  bounce(x: number, y: number, z: number, n: THREE.Vector3): void { this.burst(7, x, y, z, 4.5, 0.24, 0.1, SPARK, n, 7); this.ring(x + n.x * 0.03, y + n.y * 0.03, z + n.z * 0.03, n, 0.5, 0.18, 0xfff0c0, 0.8); }
  thud(x: number, y: number, z: number, n: THREE.Vector3): void { this.burst(6, x, y, z, 1.7, 0.4, 0.2, DUST, n, 1); }
  hit(x: number, y: number, z: number, d: THREE.Vector3, power: number, team: THREE.Color): void { this.burst(8 + Math.round(power * 8), x, y, z, 4 + power * 4, 0.34, 0.13, WHITE, d); this.burst(5, x, y, z, 3.4, 0.4, 0.17, team, d); this.ring(x, y, z, d, 0.7 + power * 0.7, 0.2, 0xffffff, 0.85); }
  ko(x: number, y: number, z: number, team: THREE.Color): void { this.burst(16, x, y + 0.8, z, 6.5, 0.7, 0.2, team); this.burst(10, x, y + 0.3, z, 2.8, 0.7, 0.42, DUST, undefined, 0.5); this.ring(x, y + 0.05, z, Y, 2.2, 0.42, 0xffffff, 0.6); }
  dash(x: number, z: number, dx: number, dz: number): void { for (let i = 0; i < 7; i++) this.emit(x + (Math.random() - 0.5) * 0.5, 0.12, z + (Math.random() - 0.5) * 0.5, -dx * 2.2 + (Math.random() - 0.5), 0.6 + Math.random() * 0.5, -dz * 2.2 + (Math.random() - 0.5), 0.45, 0.36, DUST, 0, 3); }
  spawn(x: number, z: number, team: THREE.Color): void { this.ring(x, 0.05, z, Y, 1.7, 0.6, team, 0.8); this.ring(x, 0.9, z, Y, 1, 0.5, 0xffffff, 0.4); }
  evade(x: number, y: number, z: number, team: THREE.Color): void { this.ring(x, y + 0.9, z, Y, 1.5, 0.35, team, 0.75); }

  /** 炸彈傳遞:引信火花、跑動煙霧、拍擊、爆炸 */
  fuse(x: number, y: number, z: number): void { this.emit(x, y, z, (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 1.8, (Math.random() - 0.5) * 2.4, 0.3 + Math.random() * 0.2, 0.09, SPARK, 6, 1.5); }
  soot(x: number, y: number, z: number): void { this.emit(x + (Math.random() - 0.5) * 0.3, y + 0.2 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.3, 0, 0.7, 0, 0.55, 0.34, SOOT, -0.4, 3); if (Math.random() < 0.5) this.emit(x, y + 0.15, z, (Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2, 0.35, 0.09, EMBER, 7, 1); }
  /** 腳邊往後掠的細氣流;k 0~1 為強度 */
  wind(x: number, y: number, z: number, vx: number, vz: number, k: number): void { const l = Math.hypot(vx, vz) || 1, s = (Math.random() - 0.5) * 0.7, ux = vx / l, uz = vz / l; this.emit(x - ux * 0.3 - uz * s, y + 0.08 + Math.random() * 0.34, z - uz * 0.3 + ux * s, -ux * 1.6, 0.25, -uz * 1.6, 0.26 + 0.16 * k, 0.1 + 0.1 * k, WIND, 0, 2.5); }
  /** 戴上頭套時蹦出的一圈毛球 */
  fluff(x: number, y: number, z: number): void { this.burst(16, x, y, z, 4.2, 0.6, 0.24, FLUFF, undefined, 3); this.ring(x, y, z, Y, 1.6, 0.34, 0xffd9a0, 0.8); }
  pass(x: number, y: number, z: number): void { this.burst(10, x, y, z, 4.5, 0.32, 0.12, SPARK, undefined, 5); }
  boom(x: number, y: number, z: number): void { this.burst(26, x, y + 0.9, z, 11, 0.7, 0.17, SPARK, undefined, 13); this.burst(14, x, y + 0.7, z, 7, 0.8, 0.2, EMBER, undefined, 10); this.ring(x, y + 0.06, z, Y, 5.2, 0.5, 0xffb04a, 0.9); this.ring(x, y + 0.08, z, Y, 3.4, 0.38, 0xfff0d0, 0.7); }

  ink(x: number, y: number, z: number): void { this.burst(26, x, y, z, 5.5, 0.6, 0.2, INK, undefined, 12); this.burst(10, x, y + 0.2, z, 2.6, 0.7, 0.36, INK, undefined, 8); }
  /** 掉進水槽:水花、泡沫與兩圈漣漪 */
  splash(x: number, y: number, z: number): void { this.burst(26, x, y + 0.2, z, 7, 0.75, 0.2, WATER, Y, 15); this.burst(12, x, y + 0.2, z, 3.4, 0.9, 0.42, WHITE, Y, 7); this.ring(x, y + 0.05, z, Y, 2.6, 0.7, 0xffffff, 0.8); this.ring(x, y + 0.06, z, Y, 1.4, 0.5, 0xbdeeff, 0.8); }
  puff(x: number, y: number, z: number, c: THREE.Color): void { this.emit(x + (Math.random() - 0.5) * 0.4, y + 0.1 + Math.random() * 0.7, z + (Math.random() - 0.5) * 0.4, 0, 0.5, 0, 0.42, 0.17, c, -0.5, 3); }
  land(x: number, y: number, z: number, c: THREE.Color): void { this.burst(12, x, y + 0.1, z, 2.6, 0.6, 0.4, DUST, undefined, 0.6); this.ring(x, y + 0.05, z, Y, 2.1, 0.5, c, 0.8); }
  pick(x: number, y: number, z: number, c: THREE.Color): void { this.burst(16, x, y + 0.7, z, 4.6, 0.55, 0.16, c, undefined, 5); this.ring(x, y + 0.7, z, Y, 1.5, 0.35, c, 0.85); }
  block(x: number, y: number, z: number): void { this.burst(9, x, y, z, 5, 0.3, 0.12, FILM, undefined, 4); this.ring(x, y, z, Y, 1.1, 0.25, 0xbfeaff, 0.9); }

  update(dt: number, height: number): void {
    this.mat.uniforms.h.value = height * 0.8;
    let n = 0;
    for (let i = this.ps.length - 1; i >= 0; i--) { const p = this.ps[i]; p.life -= dt; if (p.life <= 0) { this.ps.splice(i, 1); continue; } const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < 0.03 && Math.abs(p.x) < 24 && Math.abs(p.z) < 16) { p.y = 0.03; p.vy *= -0.4; } }
    for (const p of this.ps) { const u = p.life / p.max; this.pos.setXYZ(n, p.x, p.y, p.z); this.col.setXYZW(n, p.r, p.gg, p.b, Math.min(1, u * 1.8) * 0.9); this.siz.setX(n, p.size * (0.5 + u * 0.5)); n++; }
    this.geo.setDrawRange(0, n); this.pos.needsUpdate = this.col.needsUpdate = this.siz.needsUpdate = true;
    for (const r of this.rings) if (r.t < r.d) { r.t += dt; const u = Math.min(1, r.t / r.d); r.m.scale.setScalar(r.s * (0.25 + 0.75 * (1 - (1 - u) ** 3))); r.m.material.opacity = r.o * (1 - u) ** 1.4; if (u >= 1) r.m.visible = false; }
  }
}
const WATER = new THREE.Color(0x9fe6f5), RING = new THREE.RingGeometry(0.4, 0.5, 40), Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3(), SPARK = new THREE.Color(0xffd97a), DUST = new THREE.Color(0xe6cfa8), FILM = new THREE.Color(0xbfeaff), WHITE = new THREE.Color(0xffffff), SOOT = new THREE.Color(0x4a4340), EMBER = new THREE.Color(0xff6a24), INK = new THREE.Color(0x12142c), WIND = new THREE.Color(0xfff3dc), FLUFF = new THREE.Color(0xffc887);
