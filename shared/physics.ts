import { BAL, ITEMS, type Ammo } from './config';
import type { Arena, Collider } from './arena';

export interface Hit { t: number; nx: number; ny: number; nz: number; col: Collider | null }

/** 是否在水槽範圍內;m > 0 為外擴的邊距 */
export function inSink(arena: Arena, x: number, z: number, m = 0): boolean {
  const s = arena.sink; return !!s && ((x - s.x) / (s.rx + m)) ** 2 + ((z - s.z) / (s.rz + m)) ** 2 < 1;
}
const RIM = 0.25;
/** 走路時水槽邊緣像一道看不見的矮牆 */
function pushRim(p: { x: number; z: number }, arena: Arena): void {
  const s = arena.sink!, dx = p.x - s.x, dz = p.z - s.z, q = Math.sqrt((dx / (s.rx + RIM)) ** 2 + (dz / (s.rz + RIM)) ** 2);
  if (q >= 1) return; if (q < 1e-4) { p.z = s.z + s.rz + RIM; return; } p.x = s.x + dx / q; p.z = s.z + dz / q;
}

/** 圓柱玩家對場景的推出處理,直接修改 p。rim = false 時不擋水槽(被重擊時才會掉進去)。 */
export function pushOut(p: { x: number; z: number }, r: number, arena: Arena, y = 0, rim = true): void {
  if (rim && arena.sink && y < 0.5) pushRim(p, arena);
  for (let iter = 0; iter < 2; iter++) {
    let moved = false;
    for (const c of arena.colliders) {
      // 踏得上去的低矮物件與頭頂上方的天橋都不擋路
      if (c.h <= y + BAL.stepUp || c.y0 >= y + BAL.playerHeight) continue;
      const dx = p.x - c.x, dz = p.z - c.z;
      if (c.shape === 'cyl') {
        const R = c.hx + r, d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1e-6;
        p.x = c.x + (dx / d) * R; p.z = c.z + (dz / d) * R;
        moved = true;
        continue;
      }
      const lx = c.c * dx - c.s * dz, lz = c.s * dx + c.c * dz;
      if (Math.abs(lx) >= c.hx + r || Math.abs(lz) >= c.hz + r) continue;
      const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
      let ox = lx - qx, oz = lz - qz;
      const d2 = ox * ox + oz * oz;
      let nx: number, nz: number;
      if (d2 > 1e-9) {
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        nx = qx + (ox / d) * r; nz = qz + (oz / d) * r;
      } else {
        // 圓心已在盒內:由最近的面推出
        const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
        if (px < pz) { nx = Math.sign(lx || 1) * (c.hx + r); nz = lz; }
        else { nx = lx; nz = Math.sign(lz || 1) * (c.hz + r); }
      }
      p.x = c.x + c.c * nx + c.s * nz;
      p.z = c.z - c.s * nx + c.c * nz;
      moved = true;
    }
    if (!moved) return;
  }
}

/** 腳下的支撐高度。只考慮踏得上去的頂面;桌面外回傳 -Infinity。 */
export function groundAt(arena: Arena, x: number, z: number, y: number): number {
  let g = overDesk(arena, x, z) ? 0 : -Infinity;
  for (const c of arena.colliders) {
    if (c.h <= g || c.h > y + BAL.stepUp) continue;
    const dx = x - c.x, dz = z - c.z, m = 0.22;
    if (c.shape === 'cyl' ? dx * dx + dz * dz < (c.hx + m) ** 2 : Math.abs(c.c * dx - c.s * dz) < c.hx + m && Math.abs(c.s * dx + c.c * dz) < c.hz + m) g = c.h;
  }
  return g;
}

/** 掃掠球對單一碰撞體。起點已在內部時忽略,避免卡住。 */
function sweepCollider(c: Collider, x: number, y: number, z: number, dx: number, dy: number, dz: number, r: number, best: Hit): void {
  const ox = x - c.x, oz = z - c.z;
  if (c.shape === 'cyl') {
    const R = c.hx + r, top = c.h + r;
    // 側面
    const a = dx * dx + dz * dz, b = ox * dx + oz * dz, k = ox * ox + oz * oz - R * R;
    if (k > 0 && a > 1e-12 && b < 0) {
      const disc = b * b - a * k;
      if (disc >= 0) {
        const t = (-b - Math.sqrt(disc)) / a, yy = y + dy * t;
        if (t >= 0 && t < best.t && yy <= top) {
          best.t = t; best.nx = (ox + dx * t) / R; best.ny = 0; best.nz = (oz + dz * t) / R; best.col = c;
        }
      }
    }
    if (dy < 0 && y >= top) {
      const t = (top - y) / dy, hx = ox + dx * t, hz = oz + dz * t;
      if (t >= 0 && t < best.t && hx * hx + hz * hz <= R * R) { best.t = t; best.nx = 0; best.ny = 1; best.nz = 0; best.col = c; }
    }
    return;
  }
  const lx = c.c * ox - c.s * oz, lz = c.s * ox + c.c * oz;
  const ldx = c.c * dx - c.s * dz, ldz = c.s * dx + c.c * dz;
  const ex = c.hx + r, ez = c.hz + r, top = c.h + r;
  let t0 = -Infinity, t1 = Infinity, axis = 0, sign = 0;
  const slab = (o: number, d: number, lo: number, hi: number, ax: number): boolean => {
    if (Math.abs(d) < 1e-12) return o > lo && o < hi;
    let a = (lo - o) / d, b = (hi - o) / d, sg = -1;
    if (a > b) { const q = a; a = b; b = q; sg = 1; }
    if (a > t0) { t0 = a; axis = ax; sign = sg; }
    if (b < t1) t1 = b;
    return t0 <= t1;
  };
  if (!slab(lx, ldx, -ex, ex, 0) || !slab(lz, ldz, -ez, ez, 2) || !slab(y, dy, c.y0 > 0 ? c.y0 - r : -10, top, 1)) return;
  if (t0 < 0 || t0 > 1 || t0 >= best.t) return;
  best.t = t0; best.col = c;
  if (axis === 1) { best.nx = 0; best.ny = sign; best.nz = 0; }
  else if (axis === 0) { best.nx = c.c * sign; best.ny = 0; best.nz = -c.s * sign; }
  else { best.nx = c.s * sign; best.ny = 0; best.nz = c.c * sign; }
}

export function overDesk(arena: Arena, x: number, z: number): boolean {
  return Math.abs(x) <= arena.deskX && Math.abs(z) <= arena.deskZ && !inSink(arena, x, z);
}
/** 高處走動時腳下是水槽而沒有橋面 */
export const overWater = (arena: Arena, x: number, z: number, y: number): boolean => inSink(arena, x, z) && groundAt(arena, x, z, y) === -Infinity;

export function sweepWorld(arena: Arena, x: number, y: number, z: number, dx: number, dy: number, dz: number, r: number, floor = true): Hit | null {
  const best: Hit = { t: 1.0000001, nx: 0, ny: 0, nz: 0, col: null };
  for (const c of arena.colliders) {
    // 廣域剔除
    const reach = (c.shape === 'cyl' ? c.hx : c.hx + c.hz) + r;
    const mx = x + dx * 0.5 - c.x, mz = z + dz * 0.5 - c.z, half = (Math.abs(dx) + Math.abs(dz)) * 0.5;
    if (Math.abs(mx) > reach + half || Math.abs(mz) > reach + half) continue;
    sweepCollider(c, x, y, z, dx, dy, dz, r, best);
  }
  if (floor && dy < 0 && y >= r) {
    const t = (r - y) / dy;
    if (t >= 0 && t < best.t && overDesk(arena, x + dx * t, z + dz * t)) {
      best.t = t; best.nx = 0; best.ny = 1; best.nz = 0; best.col = null;
    }
  }
  return best.t <= 1 ? best : null;
}

export function lineClear(arena: Arena, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0.06): boolean {
  return !sweepWorld(arena, ax, ay, az, bx - ax, by - ay, bz - az, r, false);
}

/** 貼著地面能不能直直走過去:除了不撞到東西,也不能穿過水槽 */
export function walkClear(arena: Arena, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): boolean {
  const s = arena.sink;
  if (s && Math.min(ay, by) < 0.9) {
    const kx = s.rx + RIM + 0.05, kz = s.rz + RIM + 0.05, x = (ax - s.x) / kx, z = (az - s.z) / kz, dx = (bx - ax) / kx, dz = (bz - az) / kz, l = dx * dx + dz * dz, t = l > 0 ? Math.max(0, Math.min(1, -(x * dx + z * dz) / l)) : 0;
    if ((x + dx * t) ** 2 + (z + dz * t) ** 2 < 1) return false;
  }
  return lineClear(arena, ax, ay, az, bx, by, bz, r);
}

/** 掃掠球對直立圓柱(玩家)。回傳 0~1 或 -1。 */
export function sweepPlayer(x: number, y: number, z: number, dx: number, dy: number, dz: number, px: number, py: number, pz: number, R: number, H: number, r: number): number {
  const ox = x - px, oz = z - pz, rr = R + r;
  const a = dx * dx + dz * dz, b = ox * dx + oz * dz, k = ox * ox + oz * oz - rr * rr;
  let t: number;
  if (k <= 0) t = 0;
  else {
    if (a < 1e-12 || b >= 0) return -1;
    const disc = b * b - a * k;
    if (disc < 0) return -1;
    t = (-b - Math.sqrt(disc)) / a;
    if (t > 1) return -1;
  }
  const yy = y + dy * t;
  return yy >= py - r && yy <= py + H + r ? t : -1;
}

export interface Band {
  id: number; owner: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  charge: number; bounces: number; age: number; kind: Ammo;
}
export const bandRadius = (k: Ammo): number => (k === 2 ? ITEMS.giantRadius : BAL.bandRadius);
export type BandEnd = 'absorb' | 'expire' | 'out' | 'hit';

/**
 * 推進一條橡皮筋。伺服器與客戶端用同一份函式,所以軌跡一致。
 * onSegment 回傳 true 代表在該線段中命中而終止。
 */
export function stepBand(
  b: Band, dt: number, arena: Arena,
  onSegment?: (x: number, y: number, z: number, dx: number, dy: number, dz: number) => boolean,
  onBounce?: (h: Hit) => void,
): BandEnd | null {
  b.age += dt;
  if (b.age > BAL.bandLife) return 'expire';
  b.vy -= BAL.bandGravity * dt;
  const k = 1 - BAL.bandDrag * dt;
  b.vx *= k; b.vy *= k; b.vz *= k;
  let left = dt;
  for (let i = 0; i < 4 && left > 1e-6; i++) {
    const dx = b.vx * left, dy = b.vy * left, dz = b.vz * left;
    const h = sweepWorld(arena, b.x, b.y, b.z, dx, dy, dz, bandRadius(b.kind));
    const t = h ? Math.max(0, h.t) : 1;
    if (onSegment && onSegment(b.x, b.y, b.z, dx * t, dy * t, dz * t)) return 'hit';
    b.x += dx * t; b.y += dy * t; b.z += dz * t;
    if (!h) break;
    b.x += h.nx * 0.002; b.y += h.ny * 0.002; b.z += h.nz * 0.002;
    if ((h.col && h.col.surf === 'absorb') || b.bounces >= (b.kind === 3 ? ITEMS.bouncyBounces : BAL.maxBounces)) { onBounce?.(h); return 'absorb'; }
    const keep = b.kind === 3 ? ITEMS.bouncySpeed : BAL.bounceSpeed;
    const vn = b.vx * h.nx + b.vy * h.ny + b.vz * h.nz;
    b.vx = (b.vx - 2 * vn * h.nx) * keep;
    b.vy = (b.vy - 2 * vn * h.ny) * keep;
    b.vz = (b.vz - 2 * vn * h.nz) * keep;
    b.bounces++;
    onBounce?.(h);
    left *= 1 - t;
  }
  if (b.y < -6 || Math.abs(b.x) > arena.deskX + 30 || Math.abs(b.z) > arena.deskZ + 30) return 'out';
  return null;
}

export function bandDamage(charge: number, bounces: number, kind: Ammo = 0): number {
  const k = kind === 1 ? ITEMS.tripleDamage : kind === 2 ? ITEMS.giantDamage : 1;
  return Math.round((BAL.minDamage + (BAL.maxDamage - BAL.minDamage) * charge) * k * (kind === 3 ? 1 : BAL.bounceDamage ** bounces));
}
export function bandSpeed(charge: number): number {
  return BAL.bandMinSpeed + (BAL.bandMaxSpeed - BAL.bandMinSpeed) * charge;
}

/** 由眼睛位置沿視線產生橡皮筋;起點貼牆時會縮回,避免穿牆射擊。 */
export function launchBand(arena: Arena, id: number, owner: number, x: number, y: number, z: number, yaw: number, pitch: number, charge: number, kind: Ammo = 0): Band {
  const cp = Math.cos(pitch), dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
  const ey = y + BAL.eyeHeight, reach = 0.55;
  const h = sweepWorld(arena, x, ey, z, dx * reach, dy * reach, dz * reach, bandRadius(kind));
  const k = h ? Math.max(0, h.t - 0.05) * reach : reach, v = bandSpeed(charge);
  return { id, owner, x: x + dx * k, y: ey + dy * k, z: z + dz * k, vx: dx * v, vy: dy * v, vz: dz * v, charge, bounces: 0, age: 0, kind };
}

/** 一次出手射出的水平偏角:三連發為扇形三條,其餘一條 */
export const shotSpread = (kind: Ammo): number[] => (kind === 1 ? [0, -ITEMS.tripleSpread, ITEMS.tripleSpread] : [0]);
