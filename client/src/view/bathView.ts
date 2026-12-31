import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Arena, Collider } from '../../../shared/arena';
import { BATH } from '../../../shared/config';
import type { MatOpt } from './arenaView';
import * as B from './bathTex';

type Mat = (o: MatOpt) => THREE.Material;
type Add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], p: THREE.Object3D, x?: number, y?: number, z?: number, cast?: boolean) => THREE.Mesh;

const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n', OUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>';
/** 會動的材質:時間由畫面更新時帶入 */
const live = (o: THREE.ShaderMaterialParameters): THREE.ShaderMaterial => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, ...o, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), t: { value: 0 } } });
const tick = (m: THREE.Mesh): void => { m.onBeforeRender = () => { (m.material as THREE.ShaderMaterial).uniforms.t.value = (performance.now() / 1000) % 3600; }; };

/** 浴室洗手台:看得到的形狀就是會擋子彈的形狀 */
export function bathView(root: THREE.Group, a: Arena, mat: Mat, add: Add): void {
  const dx = a.deskX, dz = a.deskZ, s = a.sink!, white = mat({ color: 0xf4f8f7, rough: 0.25 }), chrome = new THREE.MeshMatcapMaterial({ matcap: B.chrome() });
  // ---- 檯面:中央挖出水槽 ----
  const top = new THREE.Shape(); top.moveTo(-dx, -dz); top.lineTo(dx, -dz); top.lineTo(dx, dz); top.lineTo(-dx, dz); top.closePath(); const hole = new THREE.Path(); hole.absellipse(s.x, -s.z, s.rx, s.rz, 0, Math.PI * 2, true); top.holes.push(hole);
  const tz = B.terrazzo().clone(); tz.repeat.set(1 / 11, 1 / 11); tz.needsUpdate = true; const face = add(new THREE.ShapeGeometry(top, 48), mat({ map: tz, rough: 0.38 }), root, 0, 0, 0, false); face.rotation.x = -Math.PI / 2;
  const edge = mat({ color: 0xbfcfcc, rough: 0.5 }), wood = mat({ color: 0xb98a5e, rough: 0.7 });
  for (const m of [-1, 1]) { add(new THREE.BoxGeometry(dx * 2, 1.6, 0.3), edge, root, 0, -0.81, m * (dz - 0.15), false); add(new THREE.BoxGeometry(0.3, 1.6, dz * 2), edge, root, m * (dx - 0.15), -0.81, 0, false); }
  add(new THREE.BoxGeometry(dx * 2 - 3, 24, 0.6), wood, root, 0, -14, dz - 1.6, false); add(new THREE.BoxGeometry(dx * 2 - 3, 24, 0.6), wood, root, 0, -14, -dz + 1.6, false); for (const m of [-1, 1]) add(new THREE.BoxGeometry(0.6, 24, dz * 2 - 3), wood, root, m * (dx - 1.6), -14, 0, false);

  // ---- 水槽、水面 ----
  const bowl = new THREE.LatheGeometry([[1, -0.02], [0.985, -0.3], [0.94, -1.2], [0.82, -2.3], [0.5, -2.9], [0.001, -3]].map(([r, y]) => new THREE.Vector2(r, y)), 56).scale(s.rx, 1, s.rz);
  add(bowl, mat({ color: 0xe3f0f0, rough: 0.2, side: THREE.DoubleSide }), root, s.x, 0, s.z, false);
  add(ring(s.rx, s.rz, 0.13), white, root, s.x, 0.02, s.z, false);
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 56).rotateX(-Math.PI / 2).scale(s.rx * 0.93, 1, s.rz * 0.93), live({
    transparent: false, depthWrite: true,
    vertexShader: `varying vec2 u,w;${FOG_V}\nvoid main(){u=position.xz/vec2(${(s.rx * 0.93).toFixed(3)},${(s.rz * 0.93).toFixed(3)});w=position.xz;vec4 mvPosition=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
    // 兩層緩慢流動的水紋相乘成光斑,靠近槽壁是一圈泡沫
    fragmentShader: `varying vec2 u,w;uniform float t;${FOG_F}
float q(vec2 p){vec2 s=vec2(sin(p.y*1.7+t*.9)+sin(p.y*.8-t*.6),cos(p.x*1.5-t*.8)+cos(p.x*.7+t*.5))*.42;p+=s;return 1.-abs(sin(p.x*1.3)*cos(p.y*1.5));}
void main(){float r=length(u),c=pow(q(w)*q(w*1.31+4.),3.2);vec3 d=mix(vec3(.05,.36,.46),vec3(.2,.62,.68),smoothstep(.1,.95,r));d+=vec3(.55,.8,.78)*c*.5;
float a=atan(u.y,u.x),f=smoothstep(.9+.035*sin(a*9.+t*.25)+.025*sin(a*17.-t*.2),.985,r);gl_FragColor=vec4(mix(d,vec3(.86,.96,.97),f*.9),1.);\n${OUT}\n}`,
  })); water.position.set(s.x, BATH.water, s.z); tick(water); root.add(water);

  // ---- 會打滑的泡沫水 ----
  const fm = mat({ map: B.foam(), opacity: 1, rough: 0.12 }); fm.depthWrite = false;
  a.wet.forEach((w, i) => { const m = add(new THREE.PlaneGeometry(w.r * 2.16, w.r * 2.16), fm, root, w.x, 0.018, w.z, false); m.rotation.set(-Math.PI / 2, 0, i * 1.9); m.renderOrder = 1; });
  // ---- 泡泡:水灘邊的半球,以及慢慢飄的大泡泡 ----
  bubbles(root, a);

  for (const c of a.colliders) root.add(prop(c, a, mat, add, chrome));
  room(root, mat);
}

/** 沿橢圓邊緣的圓管 */
function ring(rx: number, rz: number, r: number): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => new THREE.Vector3(Math.cos((i / 48) * 6.28319) * (rx + r * 0.6), 0, Math.sin((i / 48) * 6.28319) * (rz + r * 0.6))), true), 96, r, 8, true);
}

function bubbles(root: THREE.Group, a: Arena): void {
  let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, l: number[][] = [];
  for (const w of a.wet) for (let i = 0; i < 11; i++) { const g = r() * 6.283, d = w.r * (0.8 + r() * 0.22); l.push([w.x + Math.cos(g) * d, 0, w.z + Math.sin(g) * d, 0.09 + r() * r() * 0.24, 0]); }
  for (let i = 0; i < 26; i++) { const g = r() * 6.283, d = Math.sqrt(r()); l.push([a.sink!.x + Math.cos(g) * d * (a.x1 - 1), 1 + r() * 7, a.sink!.z + Math.sin(g) * d * ((a.z1 - a.z0) / 2 - 1), 0.1 + r() * r() * 0.42, 1 + r() * 60]); }
  const g = new THREE.InstancedBufferGeometry(), ball = new THREE.SphereGeometry(1, 16, 12); g.index = ball.index; g.setAttribute('position', ball.attributes.position); g.setAttribute('b', new THREE.InstancedBufferAttribute(new Float32Array(l.flatMap((q) => q.slice(0, 4))), 4)); g.setAttribute('f', new THREE.InstancedBufferAttribute(new Float32Array(l.map((q) => q[4])), 1)); g.instanceCount = l.length;
  const m = new THREE.Mesh(g, live({
    vertexShader: `attribute vec4 b;attribute float f;uniform float t;varying vec3 n,e;varying float k;${FOG_V}
void main(){vec3 o=b.xyz;k=1.;if(f>0.){float s=mod(t*.32+f,9.);o.y=.6+s;o.x+=sin(t*.4+f*3.)*.8;o.z+=cos(t*.33+f*2.)*.8;k=smoothstep(0.,.8,s)*(1.-smoothstep(8.2,9.,s));}
vec4 mvPosition=viewMatrix*vec4(o+position*b.w*mix(.4,1.,k),1.);n=normalize((viewMatrix*vec4(position,0.)).xyz);e=normalize(-mvPosition.xyz);gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `varying vec3 n,e;varying float k;${FOG_F}
void main(){float f=pow(1.-max(0.,dot(normalize(n),normalize(e))),2.2),s=pow(max(0.,dot(normalize(n),normalize(vec3(-.45,.7,.55)))),46.);vec3 c=mix(vec3(.72,.93,1.),vec3(1.,.78,.92),.5+.5*sin(n.y*5.+n.x*3.));gl_FragColor=vec4(mix(c,vec3(1.),s),(f*.62+s*.95+.05)*k);\n${OUT}\n}`,
  })); m.frustumCulled = false; m.renderOrder = 4; tick(m); root.add(m);
}

const lathe = (p: [number, number][], n = 28) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), n);
/** 鴨子面向的角度,與場地資料一致 */
const duckYaw = (i: number) => (i ? 0.7 : 0.7 + Math.PI);

function prop(c: Collider, a: Arena, mat: Mat, add: Add, chrome: THREE.Material): THREE.Group {
  const g = new THREE.Group(), w = c.hx * 2, d = c.hz * 2, h = c.h, R = c.hx; g.position.set(c.x, 0, c.z); g.rotation.y = c.yaw;
  const pump = (r: number, y: number, col: THREE.Material, turn: number) => {
    const p = new THREE.Group(); p.rotation.y = turn; g.add(p); add(new THREE.CylinderGeometry(r * 0.42, r * 0.46, h * 0.07, 20), col, p, 0, y + h * 0.035, 0); add(new THREE.CylinderGeometry(r * 0.13, r * 0.13, h * 0.1, 12), mat({ color: 0xf4f8f7 }), p, 0, y + h * 0.11, 0);
    add(new THREE.CylinderGeometry(r * 0.32, r * 0.36, h * 0.055, 20), col, p, 0, h - h * 0.03, 0); const n = add(new THREE.CylinderGeometry(r * 0.1, r * 0.13, r * 0.95, 12), col, p, r * 0.52, h - h * 0.035, 0); n.rotation.z = Math.PI / 2 + 0.12;
  };
  switch (c.prop) {
    case 'glass': { // 矮玻璃擋板:看得穿、打不穿、會反彈
      const t = c.tint ? 0xf9c4bb : 0x9fdfe6, b = add(new THREE.BoxGeometry(w, h, d), mat({ color: t, opacity: 0.26, rough: 0.08 }), g, 0, h / 2, 0, false); b.renderOrder = 2; const long = w > d, L = long ? w : d;
      add(new THREE.BoxGeometry(w + 0.03, 0.09, d + 0.03), mat({ color: c.tint ? 0xffe6df : 0xdcf8fa, opacity: 0.92, rough: 0.2 }), g, 0, h - 0.04, 0, false).renderOrder = 4;
      for (let i = 0, n = Math.max(2, Math.round(L / 5)); i < n; i++) { const o = -L / 2 + (L * (i + 0.5)) / n; add(new RoundedBoxGeometry(long ? 0.36 : 0.52, 0.3, long ? 0.52 : 0.36, 2, 0.07), mat({ color: 0xf4f8f7, rough: 0.3 }), g, long ? o : 0, 0.15, long ? 0 : o); }
      break;
    }
    case 'comb': { // 梳背在下、梳齒朝上;齒縫後有同色半透明片,看起來就打不穿
      const o = mat({ color: 0xe99a4c, rough: 0.3 }), n = Math.round(w / 0.42); add(new RoundedBoxGeometry(w, h * 0.42, d, 2, 0.1), o, g, 0, h * 0.21, 0); add(new THREE.BoxGeometry(w - 0.1, h * 0.58, d * 0.3), mat({ color: 0xffc98a, opacity: 0.34, rough: 0.15 }), g, 0, h * 0.7, 0, false).renderOrder = 2;
      const teeth: THREE.BufferGeometry[] = []; for (let i = 0; i < n; i++) teeth.push(new THREE.BoxGeometry(0.17, h * 0.58, d * 0.8).translate(-w / 2 + (w * (i + 0.5)) / n, h * 0.7, 0)); add(mergeGeometries(teeth), o, g);
      break;
    }
    case 'towel': case 'towelstep': { // 摺好的毛巾一條條疊高,每條 0.5
      const n = Math.round(h / 0.5), cols = [0xec7f66, 0x4fb0b4, 0xefd193, 0x7c90cc];
      for (let i = 0; i < n; i++) { const k = (i + c.tint + (c.prop === 'towel' ? 1 : 0)) % 4, t = B.towelSide(k), sd = mat({ map: t, rough: 0.98 }), tp = mat({ color: cols[k], rough: 0.98 }), j = ((i * 37 + c.tint * 17) % 5) * 0.012; add(new RoundedBoxGeometry(w - j, 0.49, d - j, 3, 0.17), i === n - 1 ? tp : sd, g, 0, i * 0.5 + 0.25, 0); if (i === n - 1) for (const q of [-0.32, 0.32]) add(new THREE.BoxGeometry(w > d ? 0.16 : w * 0.9, 0.012, w > d ? d * 0.9 : 0.16), mat({ color: 0xffffff, rough: 1 }), g, w > d ? q * w : 0, h + 0.002, w > d ? 0 : q * d, false); }
      break;
    }
    case 'brush': { // 牙刷橋:刷毛朝下掛在水面上方
      const e = mat({ color: 0x2fb7a6, rough: 0.35 }), t = mat({ map: B.brushTop(), rough: 0.4 }), y = (h + c.y0) / 2; add(new THREE.BoxGeometry(w, h - c.y0, d), [e, e, t, e, e, e], g, 0, y, 0);
      const bl = [mat({ color: 0xffffff, rough: 0.9 }), mat({ color: 0x8fd6e8, rough: 0.9 })], sp: THREE.BufferGeometry[][] = [[], []]; for (let i = 0; i < 9; i++) for (let k = 0; k < 4; k++) sp[k === 1 || k === 2 ? 1 : 0].push(new THREE.CylinderGeometry(0.13, 0.1, 0.62, 7).translate(w * 0.2 + i * 0.32, c.y0 - 0.3, (k - 1.5) * 0.34)); sp.forEach((q, i) => add(mergeGeometries(q), bl[i], g));
      break;
    }
    case 'duck': {
      const y = mat({ color: c.tint ? 0xff7f9a : 0xffb300, rough: 0.32 }); g.rotation.y = duckYaw(c.tint); add(new THREE.SphereGeometry(1, 28, 20).scale(R * 0.94, h * 0.54, R), y, g, 0, h * 0.48, 0);
      const tail = add(new THREE.ConeGeometry(R * 0.34, R * 0.7, 16), y, g, 0, h * 0.78, -R * 0.78); tail.rotation.x = -0.75; for (const m of [-1, 1]) { const q = add(new THREE.SphereGeometry(1, 16, 12).scale(R * 0.16, h * 0.24, R * 0.5), y, g, m * R * 0.86, h * 0.56, -R * 0.06); q.rotation.set(0.25, 0, m * 0.2); }
      break;
    }
    case 'duckhead': {
      const y = mat({ color: c.tint ? 0xff7f9a : 0xffb300, rough: 0.32 }), k = mat({ color: 0x2b1d1a, rough: 0.2 }), o = mat({ color: 0xf5793b, rough: 0.4 }), cy = h - R * 0.98, body = h * 0.54; g.rotation.y = duckYaw(c.tint); add(new THREE.SphereGeometry(R, 24, 18), y, g, 0, cy, 0); add(new THREE.CylinderGeometry(R * 0.72, R * 0.95, cy - body * 0.7, 18), y, g, 0, (cy + body * 0.7) / 2, 0);
      add(new THREE.SphereGeometry(1, 16, 10).scale(R * 0.44, R * 0.15, R * 0.42), o, g, 0, cy - R * 0.06, R * 0.96); add(new THREE.SphereGeometry(1, 14, 8).scale(R * 0.36, R * 0.09, R * 0.3), mat({ color: 0xd95f28, rough: 0.5 }), g, 0, cy - R * 0.22, R * 0.92);
      for (const m of [-1, 1]) { add(new THREE.SphereGeometry(R * 0.15, 14, 10), k, g, m * R * 0.42, cy + R * 0.26, R * 0.8); add(new THREE.SphereGeometry(R * 0.05, 8, 6), mat({ color: 0xffffff }), g, m * R * 0.39, cy + R * 0.33, R * 0.92); }
      break;
    }
    case 'shampoo': case 'pump': {
      const k = c.prop === 'pump' ? 2 : c.tint, [bg, band, ink, ti, su, cap] = ([['#2f9cc4', '#f4fbfb', '#155f7e', '洗髮精', '海洋泡泡', 0xf4f8f7], ['#e96a52', '#fff6ee', '#b5472f', '潤髮乳', '蜜桃泡泡', 0xfff1e6], ['#74c08e', '#ffffff', '#2f7d58', '洗手乳', '青草香', 0x3d9a70]] as const)[k];
      const top = h * 0.78, t = B.bottle(`s${k}`, bg, band, ink, ti, su), col = mat({ color: Number(`0x${bg.slice(1)}`), rough: 0.3 }), cp = mat({ color: cap, rough: 0.35 }); add(new THREE.CylinderGeometry(R, R, top * 0.86, 36, 1, true), mat({ map: t, rough: 0.3 }), g, 0, top * 0.43 + 0.05, 0); add(lathe([[R, top * 0.86 + 0.05], [R * 0.93, top * 0.94], [R * 0.6, top * 0.99], [R * 0.42, top], [0, top]]), col, g); add(lathe([[0, 0], [R * 0.9, 0], [R, 0.06]]), col, g); pump(R, top, cp, c.x > 0 ? 2.4 : -0.7);
      break;
    }
    case 'bodywash': {
      const [bg, band, ink, ti, su] = c.tint ? (['#5a6cc0', '#f5f6ff', '#3f4f9c', '沐浴乳', '薰衣草'] as const) : (['#eba41f', '#fffaf0', '#a56a12', '沐浴乳', '柚子香'] as const), t = B.bottle(`b${c.tint}`, bg, band, ink, ti, su).clone(); t.repeat.set(0.5, 1); t.needsUpdate = true; const col = mat({ color: Number(`0x${bg.slice(1)}`), rough: 0.3 }), H = h * 0.86;
      add(new RoundedBoxGeometry(w, H, d, 4, 0.34), col, g, 0, H / 2, 0); for (const m of [-1, 1]) { const f = add(new THREE.PlaneGeometry(w * 0.84, H * 0.84), mat({ map: t, rough: 0.35 }), g, 0, H * 0.5, m * (d / 2 + 0.012), false); f.rotation.y = m > 0 ? 0 : Math.PI; } add(new THREE.CylinderGeometry(d * 0.3, d * 0.34, h - H + 0.1, 24), mat({ color: 0xf4f8f7, rough: 0.3 }), g, 0, (h + H) / 2 - 0.05, 0);
      break;
    }
    case 'sponge': {
      add(new RoundedBoxGeometry(w, h * 0.78, d, 3, 0.2), mat({ map: B.spongeTex(), rough: 1 }), g, 0, h * 0.39, 0); add(new RoundedBoxGeometry(w * 0.995, h * 0.24, d * 0.995, 3, 0.12), mat({ color: c.tint ? 0xe8705a : 0x3f9d78, rough: 1 }), g, 0, h * 0.88, 0);
      break;
    }
    case 'paste': {
      const t = mat({ map: B.paste(c.tint), rough: 0.35 }), e = mat({ color: 0xf7fbfa, rough: 0.35 }), k = mat({ color: c.tint ? 0xffc34d : 0x1f8f80, rough: 0.4 }), L = w - 0.9, geo = new THREE.CylinderGeometry(h / 2, h / 2, L, 24, 1).rotateZ(Math.PI / 2), p = geo.attributes.position; // 牙膏管:一端圓、一端壓扁封口
      for (let i = 0; i < p.count; i++) { const q = 0.5 - p.getX(i) / L; p.setY(i, p.getY(i) * (1 - 0.8 * q * q)); p.setZ(i, p.getZ(i) * (d / h) * (0.86 + 0.14 * q)); } geo.computeVertexNormals(); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + ((p.getZ(i) >= 0 ? 1 : -1) * p.getX(i)) / L, 0.5 + p.getY(i) / h);
      const tube = add(geo, [t, e, e], g, -0.2, h / 2, 0); tube.castShadow = true; const cap = add(new THREE.CylinderGeometry(h * 0.34, h * 0.4, 0.75, 20), k, g, L / 2 + 0.12, h / 2, 0); cap.rotation.z = -Math.PI / 2; add(new THREE.BoxGeometry(0.3, h * 0.4, d), k, g, -w / 2 + 0.2, h * 0.5, 0); add(new THREE.BoxGeometry(L * 0.8, h * 0.3, d * 0.4), e, g, -0.5, h * 0.15, 0);
      break;
    }
    case 'roll': {
      const p = mat({ color: 0xfbf8f1, rough: 0.98 }), k = mat({ color: 0xb98d62, rough: 0.9 }), qt = B.quilt().clone(); qt.repeat.set(9, 3); qt.needsUpdate = true; add(new THREE.CylinderGeometry(R, R, h, 36, 1, true), mat({ map: qt, rough: 0.98 }), g, 0, h / 2, 0); const f = add(new THREE.RingGeometry(R * 0.38, R, 36), p, g, 0, h, 0); f.rotation.x = -Math.PI / 2; add(new THREE.CylinderGeometry(R * 0.38, R * 0.38, h * 0.7, 24, 1, true), mat({ color: 0xb98d62, rough: 0.9, side: THREE.DoubleSide }), g, 0, h * 0.65, 0, false); const b = add(new THREE.CircleGeometry(R * 0.38, 20), k, g, 0, h * 0.32, 0, false); b.rotation.x = -Math.PI / 2;
      for (let i = 1; i < 4; i++) { const l = add(new THREE.RingGeometry(R * (0.38 + i * 0.15), R * (0.395 + i * 0.15), 36), mat({ color: 0xe2dccd, rough: 1 }), g, 0, h + 0.004, 0, false); l.rotation.x = -Math.PI / 2; } const s = add(new THREE.BoxGeometry(R * 0.9, h * 0.98, 0.05), p, g, R * 0.42, h * 0.49, R * 0.93); s.rotation.y = 0.12;
      break;
    }
    case 'cup': {
      const gl = mat({ color: 0xb9e6f2, opacity: 0.32, rough: 0.05, side: THREE.DoubleSide }), rm = mat({ color: 0xe9fbff, opacity: 0.9, rough: 0.1 }), b = add(new THREE.CylinderGeometry(R, R * 0.94, h, 32, 1, true), gl, g, 0, h / 2, 0, false); b.renderOrder = 3; for (const [y, t] of [[h - 0.05, 0.06], [0.12, 0.12]]) { const q = add(new THREE.TorusGeometry(R * (y > 1 ? 0.99 : 0.9), t, 8, 40), rm, g, 0, y, 0, false); q.rotation.x = Math.PI / 2; q.renderOrder = 4; }
      const wt = add(new THREE.CylinderGeometry(R * 0.93, R * 0.9, h * 0.5, 28), mat({ color: 0x7fd3e4, opacity: 0.38, rough: 0.05 }), g, 0, h * 0.27, 0, false); wt.renderOrder = 2;
      break;
    }
    case 'towelroll': {
      const t = B.towelSide(c.tint), r = h / 2, q = add(new THREE.CylinderGeometry(r, r, d - 0.1, 28, 1, true), mat({ map: t, rough: 1 }), g, 0, r, 0); q.rotation.x = Math.PI / 2; for (const m of [-1, 1]) { const f = add(new THREE.CircleGeometry(r, 28), mat({ map: B.swirl(), rough: 1 }), g, 0, r, m * (d / 2 - 0.05)); f.rotation.y = m > 0 ? 0 : Math.PI; }
      add(new THREE.BoxGeometry(w * 0.62, h * 0.3, d - 0.14), mat({ color: 0xf6e6c4, rough: 1 }), g, 0, h * 0.15, 0); const b = add(new THREE.TorusGeometry(r * 1.01, 0.07, 6, 28), mat({ color: 0xb5784a, rough: 0.9 }), g, 0, r, 0); void b;
      break;
    }
    case 'faucet': {
      const sp = a.colliders.find((k) => k.prop === 'spout')!, y = (sp.y0 + sp.h) / 2, r = R * 0.62, far = sp.z + sp.hz - c.z - r; add(new THREE.CylinderGeometry(R, R * 1.04, 0.42, 32), chrome, g, 0, 0.21, 0);
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.3, 0], [0, h * 0.6, 0], [0, h * 0.94, 0.08], [0, y - 0.05, 0.75], [0, y, 1.9], [0, y, far - 0.5], [0, y - 0.1, far - 0.05], [0, y - 0.75, far + 0.12]].map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal'), 56, r, 18, false), chrome, g); const n = add(new THREE.CylinderGeometry(r * 1.1, r * 1.1, 0.3, 20), chrome, g, 0, y - 0.8, far + 0.12); void n;
      const lv = add(new RoundedBoxGeometry(0.3, 0.2, 1.5, 2, 0.09), chrome, g, 0, h * 0.72, -R * 0.75); lv.rotation.x = 0.5; add(new THREE.CylinderGeometry(r * 1.18, r * 1.18, h * 0.22, 24), chrome, g, 0, h * 0.6, 0);
      break;
    }
  }
  return g;
}

function room(root: THREE.Group, mat: Mat): void {
  const wall = (i: number, w: number, x: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 170), new THREE.MeshBasicMaterial({ map: B.bathWall(i), color: 0xe2ebe8 })); m.position.set(x, 25, z); m.rotation.y = ry; root.add(m); };
  wall(0, 340, 0, -120, 0); wall(3, 340, 0, 150, Math.PI); wall(1, 300, -170, 0, Math.PI / 2); wall(2, 300, 170, 0, -Math.PI / 2);
  const flat = (col: number, y: number, rx: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(340, 300), new THREE.MeshBasicMaterial({ color: col })); m.rotation.x = rx; m.position.y = y; root.add(m); }; flat(0x5f9095, -60, -Math.PI / 2); flat(0xb9d6d6, 110, Math.PI / 2);
  // 遠處的地墊、浴缸與置物籃,讓往下看時有深度
  const put = (g: THREE.BufferGeometry, col: number) => { const m = new THREE.Mesh(g, mat({ color: col, rough: 0.8 })); m.castShadow = false; root.add(m); };
  put(new RoundedBoxGeometry(90, 34, 180, 4, 14).translate(122, -43, 10), 0xf4f8f7); put(new RoundedBoxGeometry(74, 2, 164, 2, 1).translate(122, -25.4, 10), 0x8fcdd6); put(new RoundedBoxGeometry(96, 2, 60, 3, 1).translate(-10, -58.6, 74), 0xf2a08c); put(new RoundedBoxGeometry(80, 0.6, 46, 2, 0.3).translate(-10, -57.4, 74), 0xfff1e6);
  put(new THREE.CylinderGeometry(20, 16, 36, 24).translate(-116, -42, 60), 0xd9b98a); put(new THREE.SphereGeometry(18, 20, 14).scale(1, 0.55, 1).translate(-116, -24, 60), 0xf6e6c4);
}
