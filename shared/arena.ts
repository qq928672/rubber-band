import type { MapId, Mode } from './config';

export type Surface = 'bounce' | 'absorb';
export type Prop =
  | 'rail' | 'ruler' | 'eraser' | 'pencil' | 'pencilcase' | 'notebook'
  | 'step' | 'dict' | 'bridge' | 'exam' | 'sharpener' | 'whiteout' | 'paperball' | 'gluestick'
  | 'glass' | 'comb' | 'towel' | 'towelstep' | 'brush' | 'duck' | 'duckhead' | 'shampoo' | 'bodywash' | 'sponge' | 'paste' | 'roll' | 'cup' | 'towelroll' | 'faucet' | 'spout' | 'pump';
/** 有路可以走上去的頂面,以及其中可佔領的高台 */
export const WALK_TOPS = new Set<Prop>(['step', 'dict', 'bridge', 'pencilcase', 'towel', 'towelstep', 'brush']);
export const PERCHES = new Set<Prop>(['dict', 'pencilcase', 'towel']);
/** 橢圓形水槽:走路不會掉進去,被重擊才會 */
export interface Sink { x: number; z: number; rx: number; rz: number }

/** 碰撞體的頂面都可以站立;高低差在 stepUp 以內會自動踏上。yaw 與 three.js 的 rotation.y 同義。 */
export interface Collider {
  id: number;
  shape: 'box' | 'cyl';
  prop: Prop;
  surf: Surface;
  x: number; z: number;
  /** box 半長;cyl 時 hx = 半徑 */
  hx: number; hz: number;
  /** 底面高度(天橋 > 0,下方可通行)與頂面高度 */
  y0: number; h: number;
  yaw: number; c: number; s: number;
  tint: number;
}
export interface Spawn { x: number; z: number; yaw: number }
export interface Arena {
  mode: Mode; map: MapId;
  sink: Sink | null; /** 會打滑的泡沫水 */ wet: { x: number; z: number; r: number }[];
  deskX: number; deskZ: number;
  /** 有效戰鬥範圍 */
  x0: number; x1: number; z0: number; z1: number;
  colliders: Collider[];
  spawns: Spawn[];
}

export const DESK_X = 24;
export const DESK_Z = 16;
const RAIL_H = 2.3;

export function buildArena(mode: Mode, map: MapId = 'desk'): Arena {
  const cs: Collider[] = [];
  const box = (prop: Prop, surf: Surface, x: number, z: number, lx: number, lz: number, h: number, yaw = 0, tint = 0, y0 = 0) =>
    cs.push({ id: cs.length, shape: 'box', prop, surf, x, z, hx: lx / 2, hz: lz / 2, y0, h, yaw, c: Math.cos(yaw), s: Math.sin(yaw), tint });
  const cyl = (prop: Prop, surf: Surface, x: number, z: number, r: number, h: number, tint = 0) =>
    cs.push({ id: cs.length, shape: 'cyl', prop, surf, x, z, hx: r, hz: r, y0: 0, h, yaw: 0, c: 1, s: 0, tint });
  /** 簿本階梯:由 (x,z) 起沿 (dx,dz) 上升 5 階到 2.5,再踏上高 3 的平台 */
  const stairs = (x: number, z: number, dx: number, dz: number) => { for (let i = 0; i < 5; i++) box('step', 'absorb', x + dx * i * 1.25, z + dz * i * 1.25, dx ? 1.25 : 2.2, dz ? 1.25 : 2.2, (i + 1) * 0.5, 0, i); };
  /** 180 度旋轉對稱,保證出生條件公平 */
  const pair = (fn: (x: number, z: number, side: number) => void, x: number, z: number) => { fn(x, z, 0); fn(-x, -z, 1); };
  const face = (x: number, z: number, cx = 0, cz = 0) => Math.atan2(-(cx - x), -(cz - z));

  if (map === 'bath') return buildBath();
  if (mode === 'duel') {
    // 桌子左側三分之二、靠前緣的小場地。三面以尺圍住,前緣留兩個缺口。左右鏡像對稱。
    const X = 15, z0 = -5.5, z1 = DESK_Z, mid = (z0 + z1) / 2;
    const rail = (x: number, z: number, lx: number, lz: number, t: number) => box('rail', 'bounce', x, z, lx, lz, RAIL_H, 0, t);
    rail(-7.6, z0, 15, 0.4, 0); rail(7.6, z0, 15, 0.4, 1);
    rail(-X, z0 + 5.5, 0.4, 10.4, 2); rail(-X, z1 - 5.3, 0.4, 10.2, 1);
    rail(X, z0 + 5.5, 0.4, 10.4, 2); rail(X, z1 - 5.3, 0.4, 10.2, 0);
    rail(0, z1 - 0.3, 9, 0.4, 0);
    rail(-12.2, z1 - 0.3, 5.2, 0.4, 2); rail(12.2, z1 - 0.3, 5.2, 0.4, 1);

    box('pencilcase', 'bounce', 0, mid, 3.4, 7.4, 3, 0);
    for (const m of [-1, 1]) {
      stairs(m * 2.8, mid + 2.5, 0, -1);
      box('eraser', 'absorb', m * 7.4, mid - 0.4, 2.3, 4.6, 2.3, m * 0.28, m > 0 ? 1 : 0);
      box('ruler', 'bounce', m * 5.6, z0 + 4.2, 6.6, 0.24, 2.7, m * 0.5, 0);
      box('exam', 'absorb', m * 6.3, z1 - 4.6, 4.2, 0.18, 2.4, m * -0.42, 0);
      box('pencil', 'bounce', m * 11.6, mid + 0.4, 0.72, 6.2, 0.78, m * 0.12, m > 0 ? 1 : 0);
      cyl('paperball', 'absorb', m * 11.4, z0 + 3, 0.95, 1.7);
    }
    const spawns = [
      { x: -12.9, z: mid }, { x: 12.9, z: mid },
      { x: -12.6, z: z1 - 2.6 }, { x: 12.6, z: z1 - 2.6 },
      { x: -8.8, z: z0 + 1.7 }, { x: 8.8, z: z0 + 1.7 },
    ].map((p) => ({ ...p, yaw: face(p.x, p.z, 0, mid) }));
    return { mode, map, sink: null, wet: [], deskX: DESK_X, deskZ: DESK_Z, x0: -X, x1: X, z0, z1, colliders: cs, spawns };
  }

  // 四人/單人:完整課桌
  const ex = DESK_X - 0.3, ez = DESK_Z - 0.3;
  for (const m of [-1, 1]) {
    // 長邊:中央與兩側共留 2 個缺口
    box('rail', 'bounce', m * 16.4, m * -ez, 14.6, 0.4, RAIL_H, 0, 0);
    box('rail', 'bounce', m * -1, m * -ez, 11, 0.4, RAIL_H, 0, 1);
    box('rail', 'bounce', m * -17.6, m * -ez, 12.2, 0.4, RAIL_H, 0, 2);
    // 短邊:各一個缺口
    box('rail', 'bounce', m * ex, m * -7.7, 0.4, 15.4, RAIL_H, 0, 2);
    box('rail', 'bounce', m * ex, m * 10.2, 0.4, 11, RAIL_H, 0, 0);
  }

  // 制高點:中央鉛筆盒 ←木尺天橋→ 兩側字典
  box('pencilcase', 'bounce', 0, 0, 9.6, 3.6, 3);
  for (const m of [-1, 1]) stairs(m * -3.6, m * 2.9, m, 0);
  pair((x, z, i) => box('dict', 'absorb', x, z, 4.4, 3.2, 3, 0, i), 12.6, -1.6);
  pair((x, z) => box('bridge', 'bounce', x, z, 6.4, 1.5, 3.02, 0, 0, 2.84), 7.6, -0.9);
  pair((x, z) => box('ruler', 'bounce', x, z, 11.5, 0.24, 2.7, 0.2, 0), -7.6, -7.2);
  pair((x, z, i) => box('eraser', 'absorb', x, z, 4.2, 2.1, 2.3, 0.5, i), -8.8, -3.2);
  pair((x, z, i) => box('notebook', 'absorb', x, z, 7.6, 1.5, 2.4, -0.06, i), 8.2, -7.2);
  pair((x, z, i) => box('notebook', 'absorb', x, z, 7, 1.5, 2.05, 0.04, 2 + i), 8.4, -11.7);
  pair((x, z) => box('pencil', 'bounce', x, z, 7.6, 0.72, 0.78, -0.2, 0), -3.4, 7.4);
  pair((x, z) => box('exam', 'absorb', x, z, 4.4, 0.18, 2.4, 0.95, 0), 15.4, -9.6);
  pair((x, z) => box('exam', 'absorb', x, z, 4.4, 0.18, 2.4, -0.55, 1), 18.4, -9.7);
  box('sharpener', 'bounce', 18.8, -4.2, 3.4, 4, 4.2, 0.18);
  cyl('whiteout', 'bounce', -18.8, 4.2, 1.75, 3.9);
  pair((x, z) => cyl('gluestick', 'bounce', x, z, 0.75, 3, 0), 11.6, 2.6);
  pair((x, z) => cyl('paperball', 'absorb', x, z, 1, 1.75), 1.2, -11.4);
  pair((x, z, i) => box('pencil', 'bounce', x, z, 0.72, 6, 0.78, 0.2, 1 + i), -16.4, -7.6);

  const spawns = [
    { x: -21, z: -13 }, { x: 21, z: 13 }, { x: 21, z: -12.6 }, { x: -21, z: 12.6 },
    { x: -3.2, z: 12.8 }, { x: 3.2, z: -13.2 }, { x: 21.2, z: 1.6 }, { x: -21.2, z: -1.6 },
  ].map((p) => ({ ...p, yaw: face(p.x, p.z) }));
  return { mode, map, sink: null, wet: [], deskX: DESK_X, deskZ: DESK_Z, x0: -DESK_X, x1: DESK_X, z0: -DESK_Z, z1: DESK_Z, colliders: cs, spawns };

  /** 浴室洗手台:中央水槽,牙刷橫跨水面連接兩側毛巾高台,整體 180 度旋轉對稱 */
  function buildBath(): Arena {
    const duelMap = mode === 'duel', cz = duelMap ? 5.25 : 0, X = duelMap ? 15 : DESK_X, z0 = duelMap ? -5.5 : -DESK_Z, z1 = DESK_Z, wet: Arena['wet'] = [];
    const two = (fn: (x: number, z: number, side: number) => void, x: number, z: number) => { fn(x, cz + z, 0); fn(-x, cz - z, 1); };
    const towels = (x: number, z: number, dz: number) => { for (let i = 0; i < 5; i++) box('towelstep', 'absorb', x, z + dz * i * 1.25, 2.2, 1.25, (i + 1) * 0.5, 0, i); };
    const duck = (x: number, z: number, i: number, r: number) => { const a = i ? 0.7 : 0.7 + Math.PI; cyl('duck', 'bounce', x, z, r, r * 1.05, i); cyl('duckhead', 'bounce', x + Math.sin(a) * r * 0.5, z + Math.cos(a) * r * 0.5, r * 0.6, r * 1.95, i); };
    const puddle = (x: number, z: number, r: number) => two((px, pz) => wet.push({ x: px, z: pz, r }), x, z);
    let spawns: { x: number; z: number }[], sink: Sink;
    if (duelMap) {
      sink = { x: 0, z: cz, rx: 4.5, rz: 2.9 };
      const g = (x: number, z: number, lx: number, lz: number, t: number) => box('glass', 'bounce', x, z, lx, lz, RAIL_H, 0, t);
      g(-7.6, z0, 15, 0.4, 0); g(7.6, z0, 15, 0.4, 1); g(-X, z0 + 5.5, 0.4, 10.4, 0); g(-X, z1 - 5.3, 0.4, 10.2, 1); g(X, z0 + 5.5, 0.4, 10.4, 1); g(X, z1 - 5.3, 0.4, 10.2, 0);
      g(0, z1 - 0.3, 9, 0.4, 0); g(-12.2, z1 - 0.3, 5.2, 0.4, 1); g(12.2, z1 - 0.3, 5.2, 0.4, 1);
      two((x, z, i) => box('towel', 'absorb', x, z, 3.6, 3.6, 3, 0, i), -7.4, 0); two((x, z, i) => towels(x, z, i ? 1 : -1), -7.4, 7.425);
      box('brush', 'bounce', 0, cz, 11.8, 1.5, 3.02, 0, 0, 2.84);
      cyl('faucet', 'bounce', 0, cz - 4.9, 0.9, 4.6); box('spout', 'bounce', 0, cz - 3.2, 0.9, 3.8, 5.9, 0, 0, 5.1); cyl('pump', 'bounce', 0, cz + 4.9, 0.95, 3.4);
      two((x, z) => box('comb', 'bounce', x, z, 6.4, 0.3, 2.6, 0.4), -6.6, -6.4);
      two((x, z, i) => cyl('shampoo', 'bounce', x, z, 1.15, 4.2, i), -11.6, 3.4);
      two((x, z, i) => box('sponge', 'absorb', x, z, 3.4, 2, 2.1, 0.5, i), 3.6, -7.4);
      two((x, z) => cyl('roll', 'absorb', x, z, 1.2, 2), -11.6, -3.4);
      puddle(-3.4, 7.4, 1.9); puddle(-12.2, 0, 1.9);
      spawns = [{ x: -12.9, z: cz }, { x: 12.9, z: cz }, { x: -12.6, z: z1 - 2.4 }, { x: 12.6, z: z0 + 2.4 }, { x: -12.6, z: z0 + 2 }, { x: 12.6, z: z1 - 2.6 }];
    } else {
      sink = { x: 0, z: 0, rx: 7.6, rz: 4.6 };
      const gx = DESK_X - 0.3, gz = DESK_Z - 0.3, g = (x: number, z: number, lx: number, lz: number, t: number) => two((px, pz) => box('glass', 'bounce', px, pz, lx, lz, RAIL_H, 0, t), x, z);
      g(16.4, -gz, 14.6, 0.4, 0); g(-1, -gz, 11, 0.4, 1); g(-17.6, -gz, 12.2, 0.4, 0); g(gx, -7.7, 0.4, 15.4, 1); g(gx, 10.2, 0.4, 11, 0);
      two((x, z, i) => box('towel', 'absorb', x, z, 4.4, 4.4, 3, 0, i), -11.2, 0); two((x, z, i) => towels(x, z, i ? 1 : -1), -11.2, 7.825);
      box('brush', 'bounce', 0, 0, 18.8, 1.5, 3.02, 0, 0, 2.84);
      cyl('faucet', 'bounce', 0, -6.8, 1.15, 4.8); box('spout', 'bounce', 0, -4.6, 1.1, 5, 6.3, 0, 0, 5.3); cyl('pump', 'bounce', 0, 6.8, 1.2, 4.2);
      two((x, z, i) => duck(x, z, i, 1.9), -5.4, -10);
      two((x, z) => box('comb', 'bounce', x, z, 10, 0.32, 2.7, 0.2), -12.6, -7.2);
      two((x, z, i) => cyl('shampoo', 'bounce', x, z, 1.55, 5, i), -17.6, 4.6);
      two((x, z, i) => box('bodywash', 'bounce', x, z, 3.2, 2.1, 4.4, 0.3, i), 10.4, -12);
      two((x, z, i) => box('sponge', 'absorb', x, z, 4.2, 2.4, 2.2, 0.5, i), -16.6, 10);
      two((x, z, i) => box('paste', 'bounce', x, z, 7.4, 1.4, 1.1, -0.15, i), 3.4, -10.8);
      two((x, z) => cyl('roll', 'absorb', x, z, 1.7, 2.7), -15.4, -11.8);
      two((x, z) => cyl('cup', 'bounce', x, z, 1.35, 3.2), 6.8, -6.9);
      two((x, z, i) => box('towelroll', 'absorb', x, z, 1.7, 5.2, 1.7, 0.12, i), -17.4, -3);
      puddle(-6.6, -6.6, 2.4); puddle(18.4, 8.6, 2.9); puddle(-13.4, 13, 2);
      spawns = [{ x: -21, z: -13 }, { x: 21, z: 13 }, { x: 21, z: -12.6 }, { x: -21, z: 12.6 }, { x: -3.2, z: 13.4 }, { x: 3.2, z: -13.4 }, { x: 21.2, z: 1.6 }, { x: -21.2, z: -1.6 }];
    }
    return { mode, map, sink, wet, deskX: DESK_X, deskZ: DESK_Z, x0: -X, x1: X, z0, z1, colliders: cs, spawns: spawns.map((p) => ({ ...p, yaw: face(p.x, p.z, 0, cz) })) };
  }
}
/** 不同模式與地圖的場地各自快取用的名稱 */
export const arenaKey = (a: Arena): string => `${a.map}-${a.mode}`;
