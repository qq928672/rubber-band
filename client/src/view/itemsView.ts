import * as THREE from 'three';
import type { ItemKind } from '../../../shared/config';
import type { Item } from '../../../shared/sim';
import type { Frame } from '../net/session';
import type { Fx } from './fx';
import { ITEM_COLOR, type Quality } from './palette';
import { softDot } from './textures';

const FALL_SPEED = 5.2;
interface View { root: THREE.Group; model: THREE.Group; chute: THREE.Group; beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; id: number; air: number; fold: number; seen: boolean; t: number }
interface Aura { film: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; glue: THREE.Mesh; puff: number }

/** 空投道具與角色身上的道具效果。只讀取狀態,不影響判定。 */
export class ItemsView {
  onLand: (x: number, y: number, z: number) => void = () => undefined;
  private views: View[] = []; private auras: Aura[] = []; private cache = new Map<ItemKind, THREE.Group>(); private fx: Fx; private low: boolean; private mats = new Map<string, THREE.Material>(); private col = new THREE.Color();

  constructor(scene: THREE.Scene, fx: Fx, q: Quality) {
    this.fx = fx; this.low = q === 'low';
    const beamGeo = new THREE.CylinderGeometry(0.34, 0.5, 9, 18, 1, true).translate(0, 4.5, 0), n = beamGeo.attributes.position.count, c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const a = beamGeo.attributes.position.getY(i) > 4 ? 0 : 1; c.set([1, 1, 1, a], i * 4); } beamGeo.setAttribute('color', new THREE.BufferAttribute(c, 4));
    for (let i = 0; i < 2; i++) {
      const root = new THREE.Group(), model = new THREE.Group(), chute = this.chute();
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDot(), transparent: true, depthWrite: false })); halo.position.y = 0.03; beam.renderOrder = halo.renderOrder = 4;
      root.add(model, chute, beam, halo); root.visible = false; scene.add(root); this.views.push({ root, model, chute, beam, halo, id: -1, air: 0, fold: 0, seen: false, t: 0 });
    }
    const filmGeo = new THREE.CapsuleGeometry(0.62, 0.85, 6, 20), glueGeo = new THREE.CircleGeometry(0.62, 22).rotateX(-Math.PI / 2), gp = glueGeo.attributes.position; for (let i = 1; i < gp.count; i++) { const k = 1 + Math.sin(i * 1.9) * 0.16; gp.setX(i, gp.getX(i) * k); gp.setZ(i, gp.getZ(i) * k); }
    for (let i = 0; i < 4; i++) {
      const film = new THREE.Mesh(filmGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, a: { value: 0 } }, vertexShader: 'varying vec3 n;varying vec3 v;varying float y;void main(){vec4 m=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-m.xyz);y=position.y;gl_Position=projectionMatrix*m;}', fragmentShader: 'uniform float t;uniform float a;varying vec3 n;varying vec3 v;varying float y;void main(){float f=pow(1.-abs(dot(n,v)),2.2),s=smoothstep(.93,1.,sin(y*3.-t*5.));vec3 c=mix(vec3(.42,.78,1.),vec3(1.,.82,.95),.5+.5*sin(y*4.+n.x*3.+t));gl_FragColor=vec4(c+s*.35,(.1+f*.85+s*.22)*a);\n#include <colorspace_fragment>\n}' }));
      const glue = new THREE.Mesh(glueGeo, new THREE.MeshPhongMaterial({ color: 0xfff6dd, shininess: 120, transparent: true, opacity: 0.86, depthWrite: false })); film.visible = glue.visible = false; film.renderOrder = 7; glue.renderOrder = 3; scene.add(film, glue); this.auras.push({ film, glue, puff: 0 });
    }
  }
  reset(): void { for (const v of this.views) { v.id = -1; v.root.visible = false; } for (const a of this.auras) a.film.visible = a.glue.visible = false; }
  /** 目前離落點的高度(方向標記用) */
  height(id: number): number { const v = this.views.find((q) => q.id === id); return v ? v.air * FALL_SPEED : 0; }

  update(dt: number, f: Frame, time: number, hideId: number, cam?: { x: number; z: number }): void {
    for (const v of this.views) v.seen = false;
    for (const it of f.items) {
      let v = this.views.find((q) => q.id === it.id);
      if (!v) { v = this.views.find((q) => q.id < 0 || !f.items.some((i) => i.id === q.id)); if (!v) continue; this.assign(v, it); }
      v.seen = true; v.t += dt; const before = v.air;
      // 本機平滑倒數,只在與伺服器差距過大時才校正
      v.air = Math.max(0, v.air - dt); if (Math.abs(v.air - it.air) > 0.12) v.air += (it.air - v.air) * Math.min(1, dt * 6); if (it.air <= 0 && v.air < 0.05) v.air = 0;
      if (before > 0 && v.air === 0) { this.fx.land(it.x, it.y, it.z, this.col.setHex(ITEM_COLOR[it.k])); this.onLand(it.x, it.y, it.z); }
      const up = v.air * FALL_SPEED, air = v.air > 0, sw = air ? Math.sin(v.t * 2.3) : 0;
      v.model.position.set(sw * 0.16, up + 0.62 + (air ? 0 : Math.sin(time * 2.6) * 0.07), 0); v.model.rotation.set(0, time * (air ? 0.5 : 1.5), sw * 0.14);
      v.fold = air ? 0 : Math.min(1, v.fold + dt * 2.6); v.chute.visible = v.fold < 1; v.chute.position.copy(v.model.position); v.chute.position.y += v.fold * -0.35; v.chute.rotation.z = sw * 0.14 + v.fold * 1.1; v.chute.scale.set(1 - v.fold * 0.4, 1 - v.fold * 0.85, 1 - v.fold * 0.4);
      const p = 0.5 + 0.5 * Math.sin(time * (air ? 9 : 3)); v.beam.material.opacity = (air ? 0.36 + p * 0.16 : 0.2 + p * 0.05) * (cam ? Math.max(0, Math.min(1, (Math.hypot(v.root.position.x - cam.x, v.root.position.z - cam.z) - 1.2) / 3)) : 1); v.halo.material.opacity = air ? 0.4 + p * 0.4 : 0.5; v.halo.scale.setScalar(air ? 0.75 + p * 0.3 : 0.85);
    }
    for (const v of this.views) if (!v.seen && v.id >= 0) { v.id = -1; v.root.visible = false; }
    for (const p of f.players) {
      const a = this.auras[p.id]; if (!a) continue; const vis = p.alive && !p.falling;
      a.film.visible = vis && p.shield && p.id !== hideId; if (a.film.visible) { a.film.position.set(p.x, p.y + 0.95, p.z); a.film.material.uniforms.t.value = time; a.film.material.uniforms.a.value = 1; }
      a.glue.visible = vis && p.slow; if (a.glue.visible) { a.glue.position.set(p.x, p.y + 0.035, p.z); a.glue.rotation.y = p.id * 2; }
      if (vis && p.fast && p.id !== hideId && Math.hypot(p.vx, p.vz) > 2 && (a.puff -= dt) <= 0) { a.puff = 0.035; this.fx.puff(p.x, p.y, p.z, this.col.setHex(ITEM_COLOR.fast)); }
    }
  }
  private assign(v: View, it: Item): void {
    v.id = it.id; v.air = it.air; v.fold = it.air > 0 ? 0 : 1; v.t = 0; v.root.visible = true; v.root.position.set(it.x, it.y, it.z); v.beam.material.color.setHex(ITEM_COLOR[it.k]); v.halo.material.color.setHex(ITEM_COLOR[it.k]);
    let m = this.cache.get(it.k); if (!m) this.cache.set(it.k, (m = this.build(it.k))); v.model.clear(); v.model.add(m.clone());
  }
  private mat(color: number, o: { rough?: number; alpha?: number; glow?: number } = {}): THREE.Material {
    const k = `${color}|${o.rough}|${o.alpha}`; let m = this.mats.get(k); if (m) return m; const t = o.alpha ? { transparent: true, opacity: o.alpha, depthWrite: false } : {}, e = new THREE.Color(color).multiplyScalar(0.18);
    m = this.low ? new THREE.MeshLambertMaterial({ color, emissive: e, ...t }) : new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.45, emissive: e, side: o.alpha ? THREE.DoubleSide : THREE.FrontSide, ...t }); this.mats.set(k, m); return m;
  }
  /** 衛生紙降落傘 */
  private chute(): THREE.Group {
    const g = new THREE.Group(), s = new THREE.SphereGeometry(1.05, 20, 7, 0, 6.283, 0, 1.15), p = s.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), h = 1.05 - p.getY(i); p.setY(i, p.getY(i) + Math.cos(a * 8) * h * 0.1); } s.computeVertexNormals();
    const d = new THREE.Mesh(s, new THREE.MeshLambertMaterial({ color: 0xfffaf0, emissive: 0x4a443a, side: THREE.DoubleSide })); d.position.y = 0.85; g.add(d);
    const q: number[] = []; for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; q.push(0, 0.3, 0, Math.cos(a) * 0.95, 1.29, Math.sin(a) * 0.95); } const l = new THREE.BufferGeometry(); l.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.add(new THREE.LineSegments(l, new THREE.LineBasicMaterial({ color: 0xf3ead6 }))); return g;
  }
  private build(k: ItemKind): THREE.Group {
    const g = new THREE.Group(), C = ITEM_COLOR[k], add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
    switch (k) {
      case 'shield': { add(new THREE.BoxGeometry(0.62, 0.8, 0.03), this.mat(0xa9e2ff, { rough: 0.08, alpha: 0.5 })); add(new THREE.BoxGeometry(0.44, 0.6, 0.012), this.mat(0xffffff, { rough: 0.6 })); const s = new THREE.Shape(); s.moveTo(0, 0.2).quadraticCurveTo(0.09, 0.14, 0.17, 0.13).quadraticCurveTo(0.17, -0.1, 0, -0.2).quadraticCurveTo(-0.17, -0.1, -0.17, 0.13).quadraticCurveTo(-0.09, 0.14, 0, 0.2); add(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }).translate(0, 0, -0.025), this.mat(0x3d9fe0)); break; }
      case 'fast': add(new THREE.SphereGeometry(0.25, 18, 14).scale(1.15, 0.95, 0.95), this.mat(C, { rough: 0.25 })); for (const s of [-1, 1]) add(new THREE.ConeGeometry(0.2, 0.26, 10, 1, true), this.mat(0xffc2da, { rough: 0.3, alpha: 0.9 }), s * 0.38, 0, 0, 0, 0, s * 1.571); for (const x of [-0.1, 0.1]) add(new THREE.TorusGeometry(0.235, 0.022, 6, 24), this.mat(0xffffff), x, 0, 0, 0, 1.571); g.rotation.z = 0.35; break;
      case 'glue': add(new THREE.CylinderGeometry(0.2, 0.22, 0.52, 18), this.mat(0xfffaf0, { rough: 0.35 }), 0, -0.08); add(new THREE.CylinderGeometry(0.224, 0.224, 0.24, 18), this.mat(0x3a7bd0), 0, -0.1); add(new THREE.CylinderGeometry(0.1, 0.19, 0.1, 16), this.mat(0xfffaf0, { rough: 0.35 }), 0, 0.23); add(new THREE.ConeGeometry(0.1, 0.24, 14), this.mat(0xf08a2c), 0, 0.4); break;
      case 'triple': [0xef5546, 0xf5bb3d, 0x43ba70].forEach((c, i) => add(new THREE.TorusGeometry(0.27, 0.042, 8, 30), this.mat(c), (i - 1) * 0.15, (i - 1) * 0.07, 0, 0.35 * (i - 1), 0.5 * (i - 1))); break;
      case 'giant': add(new THREE.TorusGeometry(0.33, 0.12, 12, 34), this.mat(C, { rough: 0.55 }), 0, 0, 0, 0.3); break;
      case 'bouncy': add(new THREE.SphereGeometry(0.33, 22, 16), this.mat(C, { rough: 0.08, alpha: 0.62 })); add(new THREE.TorusKnotGeometry(0.13, 0.035, 48, 6), this.mat(0xffe05c)); break;
      case 'heal': { const b = this.mat(0xe9a878, { rough: 0.7 }); add(new THREE.CapsuleGeometry(0.17, 0.5, 5, 14).scale(1, 1, 0.22), b, 0, 0, 0, 0, 0, 0.7); const p = add(new THREE.BoxGeometry(0.25, 0.25, 0.1), this.mat(0xfff4e2, { rough: 0.9 })); p.rotation.z = 0.7; for (const s of [-1, 1]) for (const t of [-1, 1]) add(new THREE.SphereGeometry(0.018, 6, 5), this.mat(0xb8764a), -Math.sin(0.7) * s * 0.26 + Math.cos(0.7) * t * 0.06, Math.cos(0.7) * s * 0.26 + Math.sin(0.7) * t * 0.06, 0.038); break; }
      case 'ghost': add(new THREE.BoxGeometry(0.5, 0.42, 0.5), this.mat(0xcfd6f4, { rough: 0.05, alpha: 0.4 }), 0, -0.08); add(new THREE.BoxGeometry(0.42, 0.26, 0.42), this.mat(0x4a3cc0, { rough: 0.15 }), 0, -0.13); add(new THREE.CylinderGeometry(0.13, 0.13, 0.09, 16), this.mat(0xcfd6f4, { rough: 0.1 }), 0, 0.17); add(new THREE.CylinderGeometry(0.17, 0.17, 0.17, 18), this.mat(0x2a2438), 0, 0.28); break;
      case 'swap': { const wood = this.mat(0xd49a52, { rough: 0.6 }), st = this.mat(0x6f8f78, { rough: 0.4 }); add(new THREE.BoxGeometry(0.46, 0.05, 0.44), wood, 0, 0, 0); add(new THREE.BoxGeometry(0.46, 0.2, 0.04), wood, 0, 0.36, -0.2); for (const x of [-0.19, 0.19]) { add(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), st, x, -0.19, 0.18); add(new THREE.CylinderGeometry(0.02, 0.02, 0.84, 8), st, x, 0.05, -0.2); } break; }
      case 'mystery': add(new THREE.SphereGeometry(0.34, 22, 10, 0, 6.283, 0, 1.571), this.mat(0xffffff, { rough: 0.06, alpha: 0.42 })); add(new THREE.SphereGeometry(0.34, 22, 10, 0, 6.283, 1.571, 1.571), this.mat(0xe4473a, { rough: 0.25 })); add(new THREE.TorusGeometry(0.34, 0.026, 8, 30), this.mat(0xffd55e), 0, 0, 0, 1.571); add(new THREE.OctahedronGeometry(0.15), this.mat(0xffd55e), 0, 0.09); g.rotation.z = 0.25; break;
    }
    g.scale.setScalar(1.12); return g;
  }
}
