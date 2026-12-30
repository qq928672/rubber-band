import * as THREE from 'three';

const N = 30, R = 5;
const v = Array.from({ length: 6 }, () => new THREE.Vector3());
const INDEX = (() => { const ix: number[] = []; for (let i = 0; i < N; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = ((i + 1) % N) * R + j, c = i * R + ((j + 1) % R), d = ((i + 1) % N) * R + ((j + 1) % R); ix.push(a, c, b, b, c, d); } return ix; })();

/** 可即時變形的橡皮筋環。手中與飛行中的橡皮筋都用同一個元件。 */
export class BandMesh {
  static readonly N = N;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  readonly pts = Array.from({ length: N }, () => new THREE.Vector3());
  private pos: THREE.BufferAttribute; private nor: THREE.BufferAttribute;
  constructor(mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(N * R * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array(N * R * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('normal', this.nor); g.setIndex(INDEX);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
  }
  /** 依 pts 重建管狀曲面 */
  rebuild(thick: number): void {
    const [c, t, n, b, o] = v; c.set(0, 0, 0);
    for (const p of this.pts) c.add(p);
    c.multiplyScalar(1 / N);
    for (let i = 0; i < N; i++) {
      const p = this.pts[i];
      t.subVectors(this.pts[(i + 1) % N], this.pts[(i + N - 1) % N]).normalize();
      n.subVectors(p, c); n.addScaledVector(t, -n.dot(t));
      if (n.lengthSq() < 1e-10) n.set(t.y, -t.x, 0.001);
      n.normalize(); b.crossVectors(t, n);
      for (let j = 0; j < R; j++) {
        const a = (j / R) * Math.PI * 2, k = i * R + j;
        o.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
        this.nor.setXYZ(k, o.x, o.y, o.z); this.pos.setXYZ(k, p.x + o.x * thick, p.y + o.y * thick, p.z + o.z * thick);
      }
    }
    this.pos.needsUpdate = this.nor.needsUpdate = true;
  }
  /** 掛在兩指之間、由 apex 拉開的形狀。tension 0~1 */
  stretch(a: THREE.Vector3, b: THREE.Vector3, apex: THREE.Vector3, thick: number, tension: number, time: number): void {
    const third = N / 3, buzz = tension > 0.97 ? Math.sin(time * 90) * 0.0022 : 0, sag = (1 - tension) * 0.12;
    const len = a.distanceTo(b);
    const seg = (p: THREE.Vector3, q: THREE.Vector3, k: number, off: number) => {
      for (let i = 0; i < third; i++) {
        const u = i / third, w = Math.sin(u * Math.PI), o = this.pts[off + i].lerpVectors(p, q, u);
        o.y -= w * sag * len * k; o.y += w * buzz; o.x += w * buzz * 0.6;
      }
    };
    seg(a, apex, 1, 0); seg(apex, b, 1, third); seg(b, a, 0.5, third * 2);
    // 尖角略為圓化
    for (const i of [0, third, third * 2]) { const m = this.pts[i], p = this.pts[(i + N - 1) % N], q = this.pts[(i + 1) % N]; m.multiplyScalar(0.6).addScaledVector(p, 0.2).addScaledVector(q, 0.2); }
    this.rebuild(thick * (1 - 0.42 * tension));
  }
  /** 飛行形狀:沿前進方向伸縮震盪 + 自旋 + 8 字扭轉 */
  flight(dir: THREE.Vector3, size: number, charge: number, sinceKick: number, spin: number, thick: number): void {
    const f = v[0].copy(dir).normalize(), up = Math.abs(f.y) > 0.9 ? v[1].set(1, 0, 0) : v[1].set(0, 1, 0), s = v[2].crossVectors(f, up).normalize(), u = v[3].crossVectors(s, f);
    const env = Math.exp(-sinceKick * 5.5), osc = Math.cos(sinceKick * 46), amp = 0.35 + charge * 0.75;
    const a = size * (1 + amp * env * osc + 0.18 * charge), b = size * Math.max(0.28, 1 - 0.62 * amp * env * osc), tw = size * (0.16 + 0.5 * env * Math.sin(sinceKick * 38));
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const F = { x: f.x, y: f.y, z: f.z }, S = { x: s.x * cs + u.x * sn, y: s.y * cs + u.y * sn, z: s.z * cs + u.z * sn }, U = { x: u.x * cs - s.x * sn, y: u.y * cs - s.y * sn, z: u.z * cs - s.z * sn };
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2, x = Math.cos(t) * a, y = Math.sin(t) * b, z = Math.sin(t * 2) * tw;
      this.pts[i].set(F.x * x + S.x * y + U.x * z, F.y * x + S.y * y + U.y * z, F.z * x + S.z * y + U.z * z);
    }
    this.rebuild(thick);
  }
}
