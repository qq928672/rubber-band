import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Arena, Collider } from '../../../shared/arena';
import * as T from './textures';
import { bathView } from './bathView';
import type { Quality } from './palette';

export type MatOpt = { color?: number; map?: THREE.Texture; rough?: number; metal?: number; opacity?: number; side?: THREE.Side; emissive?: number };

/** 依碰撞體資料生成文具模型:看得到的形狀就是會擋子彈的形狀。 */
export function buildArenaView(arena: Arena, q: Quality): THREE.Group {
  const root = new THREE.Group();
  const mats = new Map<string, THREE.Material>();
  const mat = (o: MatOpt): THREE.Material => { const k = JSON.stringify({ ...o, map: o.map?.uuid }); let m = mats.get(k); if (!m) mats.set(k, (m = newMat(o))); return m; };
  const newMat = (o: MatOpt): THREE.Material => {
    const base = { color: o.color ?? 0xffffff, map: o.map ?? null, transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide, emissive: o.emissive ?? 0 };
    return q === 'low' ? new THREE.MeshLambertMaterial(base) : new THREE.MeshStandardMaterial({ ...base, roughness: o.rough ?? 0.75, metalness: o.metal ?? 0 });
  };
  const add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], p: THREE.Object3D, x = 0, y = 0, z = 0, cast = true): THREE.Mesh => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; p.add(o); return o;
  };

  if (arena.map === 'bath') { bathView(root, arena, mat, add); batch(root); root.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); }); return root; }

  // ---- 課桌 ----
  const dx = arena.deskX, dz = arena.deskZ;
  const woodTop = T.wood().clone(); woodTop.repeat.set((dx * 2) / 13, (dz * 2) / 13); woodTop.needsUpdate = true;
  const woodEdge = T.wood().clone(); woodEdge.repeat.set(4, 0.16); woodEdge.needsUpdate = true;
  const topM = mat({ map: woodTop, rough: 0.62 }), edgeM = mat({ map: woodEdge, color: 0xd9b98f, rough: 0.7 });
  add(new THREE.BoxGeometry(dx * 2, 2, dz * 2), [edgeM, edgeM, topM, edgeM, edgeM, edgeM], root, 0, -1, 0, false);
  const deco = new THREE.Mesh(new THREE.PlaneGeometry(dx * 2, dz * 2), mat({ map: T.doodles(), opacity: 0.9, rough: 0.7 }));
  deco.rotation.x = -Math.PI / 2; deco.position.y = 0.012; deco.receiveShadow = true; (deco.material as THREE.Material).depthWrite = false; root.add(deco);
  const green = mat({ color: 0x5d7f6d, rough: 0.5, metal: 0.3 });
  add(new THREE.BoxGeometry(dx * 2 - 3, 9, dz * 2 - 3), green, root, 0, -7, 0, false);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(new THREE.CylinderGeometry(1, 1, 50, 8), green, root, x * (dx - 3), -36, z * (dz - 3), false);

  for (const c of arena.colliders) root.add(prop(c, mat, add));

  // ---- 教室 ----
  const room = new THREE.Group(); root.add(room);
  const wall = (t: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, color: 0xe6d8c2 })); m.position.set(x, y, z); m.rotation.y = ry; room.add(m); };
  wall(T.blackboard(), 340, 170, 0, 25, -150, 0); wall(T.backWall(), 340, 170, 0, 25, 150, Math.PI);
  wall(T.windows(), 300, 170, -170, 25, 0, Math.PI / 2); wall(T.windows(), 300, 170, 170, 25, 0, -Math.PI / 2);
  const flat = (col: number, y: number, rx: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(340, 300), new THREE.MeshBasicMaterial({ color: col })); m.rotation.x = rx; m.position.y = y; room.add(m); };
  flat(0x8d8470, -60, -Math.PI / 2); flat(0xd9cfb8, 110, Math.PI / 2);
  const far = new THREE.MeshLambertMaterial({ color: 0xb98a56 }), leg = new THREE.MeshLambertMaterial({ color: 0x66836f });
  const tops: THREE.BufferGeometry[] = [], legs: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[-86, 0], [86, 0], [0, -78], [-86, -78], [86, -78], [0, 78], [-86, 78], [86, 78]]) {
    tops.push(new THREE.BoxGeometry(48, 2, 32).translate(x, -3, z)); legs.push(new THREE.BoxGeometry(45, 8, 29).translate(x, -8, z));
    for (const a of [-20, 20]) for (const b of [-12, 12]) legs.push(new THREE.BoxGeometry(2, 50, 2).translate(x + a, -36, z + b));
    tops.push(new THREE.BoxGeometry(34, 22, 2).translate(x, 6, z + 34));
  }
  room.add(new THREE.Mesh(mergeGeometries(tops), far), new THREE.Mesh(mergeGeometries(legs), leg));
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6dc }), lamps: THREE.BufferGeometry[] = [];
  for (const x of [-90, 0, 90]) for (const z of [-60, 60]) lamps.push(new THREE.BoxGeometry(46, 2, 5).translate(x, 102, z));
  room.add(new THREE.Mesh(mergeGeometries(lamps), lamp));

  batch(root);
  root.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return root;
}

/** 不透明靜態網格依材質合併,大幅減少手機 draw call。 */
function batch(root: THREE.Group): void {
  root.updateMatrixWorld(true); const by = new Map<string, { m: THREE.Material; cast: boolean; g: THREE.BufferGeometry[] }>(), gone: THREE.Mesh[] = [];
  root.traverse((o) => {
    const me = o as THREE.Mesh; if (!me.isMesh) return; const ms = Array.isArray(me.material) ? me.material : [me.material]; if (ms.some((m) => m.transparent)) return;
    const g = (me.geometry.index ? me.geometry.toNonIndexed() : me.geometry.clone()).applyMatrix4(me.matrixWorld);
    const put = (m: THREE.Material, x: THREE.BufferGeometry) => { for (const n of Object.keys(x.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') x.deleteAttribute(n); x.clearGroups(); const k = m.uuid + me.castShadow; let b = by.get(k); if (!b) by.set(k, (b = { m, cast: me.castShadow, g: [] })); b.g.push(x); };
    if (ms.length === 1) put(ms[0], g); else for (const r of g.groups) { const x = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) { const a = g.attributes[n]; x.setAttribute(n, new THREE.BufferAttribute((a.array as Float32Array).slice(r.start * a.itemSize, (r.start + r.count) * a.itemSize), a.itemSize)); } put(ms[r.materialIndex ?? 0], x); }
    gone.push(me);
  });
  for (const o of gone) { o.removeFromParent(); o.geometry.dispose(); }
  for (const b of by.values()) { const o = new THREE.Mesh(mergeGeometries(b.g), b.m); o.castShadow = b.cast; o.receiveShadow = true; root.add(o); }
}

function prop(c: Collider, mat: (o: MatOpt) => THREE.Material, add: (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], p: THREE.Object3D, x?: number, y?: number, z?: number, cast?: boolean) => THREE.Mesh): THREE.Group {
  const g = new THREE.Group(); g.position.set(c.x, 0, c.z); g.rotation.y = c.yaw;
  const w = c.hx * 2, d = c.hz * 2, h = c.h;
  switch (c.prop) {
    case 'rail': case 'ruler': {
      // 透明塑膠尺:看得穿、打不穿、會反彈
      const tint = c.prop === 'ruler' ? [0x9fe3f0, '#0f3f58'] as const : ([[0xbfe6ef, '#174a60'], [0xf5c6cf, '#7a2438'], [0xd3ecb9, '#33571d']] as const)[c.tint % 3];
      const long = w > d, L = long ? w : d, body = add(new THREE.BoxGeometry(w, h, d), mat({ color: tint[0], opacity: 0.3, rough: 0.12 }), g, 0, h / 2, 0, false); body.renderOrder = 2;
      const mk = mat({ map: T.ruler(L, tint[1]), opacity: 1, rough: 0.4 }); mk.depthWrite = false;
      for (const s of [-1, 1]) { const f = add(new THREE.PlaneGeometry(L, h), mk, g, long ? 0 : s * (d === 0 ? 0 : c.hx + 0.01), h / 2, long ? s * (c.hz + 0.01) : 0, false); f.rotation.y = long ? (s > 0 ? 0 : Math.PI) : s * Math.PI / 2; f.renderOrder = 3; }
      const em = mat({ color: tint[0], opacity: 0.85, rough: 0.2, emissive: 0x1c2a2c });
      add(new THREE.BoxGeometry(w + 0.02, 0.07, d + 0.02), em, g, 0, h - 0.03, 0, false).renderOrder = 4;
      add(new THREE.BoxGeometry(w + 0.03, 0.05, d + 0.03), em, g, 0, 0.03, 0, false).renderOrder = 4;
      break;
    }
    case 'eraser': {
      const rub = mat({ color: c.tint ? 0xf3efe6 : 0xf0b9b4, rough: 0.95 }), long = w > d, L = long ? w : d, W = long ? d : w;
      const e = new THREE.Group(); if (!long) e.rotation.y = Math.PI / 2; g.add(e);
      add(new RoundedBoxGeometry(L, h, W, 3, 0.28), rub, e, 0, h / 2, 0);
      const sl = mat({ map: T.eraserSleeve(c.tint), rough: 0.8 }), pl = mat({ color: c.tint ? 0x1f5fae : 0x1d7a5a, rough: 0.8 });
      add(new THREE.BoxGeometry(L * 0.66, h + 0.05, W + 0.05), [pl, pl, sl, pl, sl, sl], e, L * 0.15, h / 2, 0);
      break;
    }
    case 'pencil': {
      const long = w > d, L = long ? w : d, p = new THREE.Group(), R = h / 2 / Math.cos(Math.PI / 6); if (!long) p.rotation.y = Math.PI / 2; p.position.y = h / 2; g.add(p);
      const lay = (geo: THREE.BufferGeometry, m: THREE.Material, x: number) => { const o = add(geo, m, p, x); o.rotation.z = Math.PI / 2; return o; };
      const tip = 1.25, met = 0.42, rub = 0.5, body = L - tip - met - rub, x0 = -L / 2;
      const wrap = T.pencilWrap(c.tint).clone(); wrap.center.set(0.5, 0.5); wrap.rotation = Math.PI / 2; wrap.wrapS = wrap.wrapT = THREE.RepeatWrapping; wrap.repeat.set(1, 3); wrap.needsUpdate = true;
      lay(new THREE.CylinderGeometry(R, R, body, 6), mat({ map: wrap, rough: 0.45 }), x0 + tip + body / 2);
      lay(new THREE.CylinderGeometry(R, 0.14, tip * 0.72, 12), mat({ color: 0xe3bd86 }), x0 + tip - tip * 0.36).rotation.z = -Math.PI / 2;
      lay(new THREE.ConeGeometry(0.15, tip * 0.3, 10), mat({ color: 0x2b2b30, rough: 0.4 }), x0 + tip * 0.14);
      lay(new THREE.CylinderGeometry(R * 1.02, R * 1.02, met, 14), mat({ color: 0xc9ccd0, rough: 0.3, metal: 0.8 }), L / 2 - rub - met / 2);
      lay(new THREE.CylinderGeometry(R * 0.96, R * 0.96, rub, 14), mat({ color: 0xe8877c, rough: 0.95 }), L / 2 - rub / 2);
      break;
    }
    case 'pencilcase': {
      const long = w > d, L = long ? w : d, W = long ? d : w, p = new THREE.Group(); if (!long) p.rotation.y = Math.PI / 2; g.add(p);
      const side = mat({ map: T.pencilcase(), rough: 0.35, metal: 0.25 }), pl = mat({ color: 0x2f688f, rough: 0.35, metal: 0.25 }), lid = mat({ color: 0xf2c14b, rough: 0.35, metal: 0.2 });
      add(new THREE.BoxGeometry(L, h * 0.8, W), [pl, pl, pl, pl, side, side], p, 0, h * 0.4, 0);
      add(new RoundedBoxGeometry(L + 0.06, h * 0.22, W + 0.06, 3, 0.2), lid, p, 0, h * 0.89, 0);
      add(new THREE.BoxGeometry(1.1, 0.5, 0.14), mat({ color: 0xd9dde0, rough: 0.25, metal: 0.8 }), p, 0, h * 0.76, W / 2 + 0.05);
      break;
    }
    case 'notebook': {
      // 立起來的一疊簿本
      const n = 3, th = d / n, cv = mat({ map: T.notebook(c.tint), rough: 0.85 }), pg = mat({ map: T.pages(), rough: 0.95 }), sp = mat({ color: [0x3b7355, 0x3a5d88, 0x9d5443, 0xa07a33][c.tint % 4] });
      for (let i = 0; i < n; i++) { const hh = h - i * 0.05, z = -c.hz + th * (i + 0.5); add(new THREE.BoxGeometry(w - 0.12 - i * 0.04, hh - 0.08, th - 0.1), pg, g, 0.02, hh / 2, z); for (const s of [-1, 1]) add(new THREE.BoxGeometry(w - i * 0.06, hh, 0.05), [sp, sp, sp, sp, cv, cv], g, 0, hh / 2, z + s * (th / 2 - 0.03)); add(new THREE.BoxGeometry(0.06, hh, th - 0.02), sp, g, -w / 2 + 0.03, hh / 2, z); }
      break;
    }
    case 'step': {
      // 一階 = 疊起來的簿本
      const n = Math.round(h / 0.5), pg = mat({ map: T.pages(), rough: 0.95 }), col = [0x4e8f6d, 0x4c76a8, 0xc2705a, 0xc79a45];
      for (let i = 0; i < n; i++) { const y = i * 0.5, s = ((i * 37 + c.tint * 17) % 5) * 0.012, cv = mat({ color: col[(i + c.tint) % 4], rough: 0.85 }); add(new THREE.BoxGeometry(w - 0.1, 0.4, d - 0.1), pg, g, 0, y + 0.25, 0); add(new THREE.BoxGeometry(w - s, 0.055, d - s), cv, g, 0, y + 0.028, 0); add(new THREE.BoxGeometry(w - s, 0.055, d - s), cv, g, 0, y + 0.472, 0); }
      break;
    }
    case 'dict': {
      const top = mat({ map: T.dictTop(c.tint), rough: 0.6 }), sp = mat({ map: T.dictSpine(c.tint), rough: 0.6 }), cv = mat({ color: c.tint ? 0x7c2430 : 0x23406b, rough: 0.6 }), pg = mat({ map: T.pages(), rough: 0.95 });
      add(new THREE.BoxGeometry(w - 0.16, h - 0.24, d - 0.14), pg, g, 0, h / 2, 0.02); add(new THREE.BoxGeometry(w, 0.14, d), [cv, cv, top, cv, cv, cv], g, 0, h - 0.07, 0); add(new THREE.BoxGeometry(w, 0.14, d), cv, g, 0, 0.07, 0); add(new THREE.BoxGeometry(w, h - 0.02, 0.12), [cv, cv, cv, cv, sp, sp], g, 0, h / 2, (c.tint ? 1 : -1) * (d / 2 - 0.06));
      break;
    }
    case 'bridge': {
      const top = mat({ map: T.woodRuler(), rough: 0.55 }), e = mat({ color: 0xd8b272, rough: 0.6 }); add(new THREE.BoxGeometry(w, h - c.y0, d), [e, e, top, top, e, e], g, 0, (h + c.y0) / 2, 0);
      break;
    }
    case 'exam': {
      const pg = mat({ map: T.exam(c.tint), rough: 0.95 }), e = mat({ color: 0xf3eddc });
      add(new THREE.BoxGeometry(w, h, d * 0.55), [e, e, e, e, pg, pg], g, 0, h / 2, 0);
      for (const x of [-w * 0.36, w * 0.36]) add(new THREE.BoxGeometry(0.42, 0.5, d + 0.1), mat({ color: 0x2b2d33, rough: 0.4 }), g, x, 0.25, 0);
      break;
    }
    case 'sharpener': {
      const red = mat({ color: 0xc7402f, rough: 0.35 }), dark = mat({ color: 0x24262b, rough: 0.4 }), steel = mat({ color: 0xc4c8cc, rough: 0.28, metal: 0.85 });
      add(new THREE.BoxGeometry(w, 0.5, d), dark, g, 0, 0.25, 0); add(new RoundedBoxGeometry(w * 0.94, h - 0.5, d * 0.86, 4, 0.5), red, g, 0, 0.5 + (h - 0.5) / 2, 0);
      add(new THREE.BoxGeometry(w * 0.7, 1.1, 0.1), mat({ color: 0xe8f0f2, opacity: 0.55, rough: 0.1 }), g, 0, 1.2, d / 2 - 0.22, false);
      const face = (geo: THREE.BufferGeometry, m: THREE.Material, z: number, y = h * 0.62) => { const o = add(geo, m, g, 0, y, z); o.rotation.x = Math.PI / 2; return o; };
      face(new THREE.CylinderGeometry(1.05, 1.05, 0.2, 24), steel, d / 2 - 0.2); face(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16), dark, d / 2 - 0.18); face(new THREE.CylinderGeometry(0.5, 0.5, 0.2, 20), steel, -d / 2 + 0.2);
      add(new THREE.BoxGeometry(0.24, 1.5, 0.14), steel, g, 0, h * 0.62 - 0.6, -d / 2 + 0.08);
      break;
    }
    case 'whiteout': {
      const lb = T.label('wo', '#f4f3ee', '#1f4f9c', [['立可白', 150], ['修正液', 84]]); lb.wrapS = THREE.RepeatWrapping; lb.repeat.set(3, 1);
      const m = mat({ map: lb, rough: 0.5 }), cap = mat({ color: 0x2456a8, rough: 0.4 }), R = c.hx;
      add(new THREE.CylinderGeometry(R, R, h * 0.68, 28), [m, cap, cap], g, 0, h * 0.34, 0); add(new THREE.CylinderGeometry(R * 0.6, R * 0.98, h * 0.12, 28), mat({ color: 0xf4f3ee, rough: 0.5 }), g, 0, h * 0.74, 0); add(new THREE.CylinderGeometry(R * 0.5, R * 0.58, h * 0.2, 20), cap, g, 0, h * 0.9, 0);
      break;
    }
    case 'gluestick': {
      const m = mat({ map: T.label('gs', '#f0b72c', '#a8281c', [['GLUE', 190], ['口紅膠', 110]]), rough: 0.45 }), r = mat({ color: 0xc23a2a, rough: 0.4 }), R = c.hx;
      add(new THREE.CylinderGeometry(R, R, h * 0.66, 20), [m, r, r], g, 0, h * 0.33, 0); add(new THREE.CylinderGeometry(R * 0.98, R * 0.98, h * 0.34, 20), r, g, 0, h * 0.83, 0);
      break;
    }
    case 'paperball': {
      const geo = new THREE.IcosahedronGeometry(c.hx * 1.06, 3), p = geo.attributes.position; let s = 11 + c.id * 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, seen = new Map<string, number>();
      for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; let f = seen.get(k); if (!f) seen.set(k, (f = 0.84 + rnd() * 0.2)); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * (h / 2 / c.hx), p.getZ(i) * f); }
      geo.computeVertexNormals(); add(geo, mat({ color: 0xf2ecdc, rough: 1 }), g, 0, h / 2 - 0.05, 0);
      break;
    }
  }
  return g;
}
