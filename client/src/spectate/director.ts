import * as THREE from 'three';
import { BAL, BOMB } from '../../../shared/config';
import type { Arena } from '../../../shared/arena';
import { lineClear, sweepWorld } from '../../../shared/physics';
import type { GameEvent } from '../../../shared/sim';
import type { Frame, PV } from '../net/session';

export type ShotKind = 'wide' | 'duel' | 'fpp' | 'chase' | 'ko' | 'bomb';
export interface Shot { kind: ShotKind; a: number; b: number }
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const HOLD: Record<ShotKind, number> = { wide: 3.4, duel: 4.2, fpp: 3.6, chase: 3.8, ko: 1.9, bomb: 99 };

/** 攝影機不得進入文具或桌面:推離碰撞體並保持最低高度。 */
export function keepClear(arena: Arena, p: THREE.Vector3): void {
  const R = 0.45; p.y = Math.max(0.55, p.y);
  for (let k = 0; k < 2; k++) for (const c of arena.colliders) {
    if (p.y > c.h + R || p.y < c.y0 - R) continue;
    const dx = p.x - c.x, dz = p.z - c.z;
    if (c.shape === 'cyl') { const d = Math.hypot(dx, dz), m = c.hx + R; if (d < m) { p.x = c.x + (dx / (d || 1)) * m; p.z = c.z + (dz / (d || 1)) * m; } continue; }
    let x = c.c * dx - c.s * dz, z = c.s * dx + c.c * dz; const ex = c.hx + R, ez = c.hz + R; if (Math.abs(x) >= ex || Math.abs(z) >= ez) continue;
    if (ex - Math.abs(x) < ez - Math.abs(z)) x = Math.sign(x || 1) * ex; else z = Math.sign(z || 1) * ez;
    p.x = c.x + c.c * x + c.s * z; p.z = c.z - c.s * x + c.c * z;
  }
  // 物件緊貼(例如階梯與鉛筆盒)時水平推不開,改由上方越過
  for (let k = 0; k < 3; k++) { let up = -1; for (const c of arena.colliders) if (inside(c, p, 0.12)) up = Math.max(up, c.h + R); if (up < 0) return; p.y = up; }
}
/** 鏡頭位置是否在碰撞體內(含邊距 m) */
export function inside(c: Arena['colliders'][number], p: { x: number; y: number; z: number }, m = 0): boolean {
  if (p.y > c.h + m || p.y < c.y0 - m) return false; const dx = p.x - c.x, dz = p.z - c.z;
  return c.shape === 'cyl' ? Math.hypot(dx, dz) < c.hx + m : Math.abs(c.c * dx - c.s * dz) < c.hx + m && Math.abs(c.s * dx + c.c * dz) < c.hz + m;
}

/** 事件驅動的自動導播。純規則運算,不使用任何外部 AI 服務。 */
export class Director {
  auto = true; shot: Shot = { kind: 'wide', a: -1, b: -1 }; held = 0; cuts = 0; cut = true;
  /** 手動模式偏好第一或第三人稱 */
  manualFpp = false;
  readonly pos = new THREE.Vector3(0, 26, 24); readonly look = new THREE.Vector3(); fov = 42;
  private heat = new Float32Array(16); private solo = new Float32Array(4); private boost: { s: Shot; w: number; t: number } | null = null; private last: ShotKind[] = []; private ang = 0; private side = 1; private height = 4; private koAt = new THREE.Vector3(); private t = 0; private recheck = 0;
  arena: Arena;
  constructor(a: Arena) { this.arena = a; }

  /** 炸彈傳遞:持有者與附近玩家的取景中心、爆炸後暫留的對象 */
  private focus = new THREE.Vector3(); private boomed = -1; private boomT = 0; private shakeT = 0; private spread = 6; private blocked = 0; private aim = 0.5;
  /** 貓咪感染:跟著最接近得手的貓;鎖定後至少 2.5 秒才換,避免來回切換 */
  private hunter = -1; private hunterT = 0;
  private hunt(dt: number, f: Frame): number {
    const c = f.cat!, P = f.players, gap = (i: number) => Math.min(99, ...P.filter((q) => q.alive && !c.cats[q.id]).map((q) => Math.hypot(q.x - P[i].x, q.z - P[i].z))); if (c.stage === 'gap') return (this.hunter = -1); this.hunterT -= dt;
    const ok = this.hunter >= 0 && c.cats[this.hunter] && P[this.hunter].alive; if (ok && this.hunterT > 0) return this.hunter;
    let best = -1, bd = ok ? gap(this.hunter) - 2.5 : Infinity; for (const p of P) if (p.alive && c.cats[p.id] && p.id !== this.hunter) { const d = gap(p.id); if (d < bd) { bd = d; best = p.id; } } if (best >= 0) { this.hunter = best; this.hunterT = 2.5; } return this.hunter;
  }
  /** 追逐取景:炸彈持有者或貓,以及附近的人 */
  private bombShot(dt: number, f: Frame): void {
    const holder = f.bomb ? f.bomb.holder : this.hunt(dt, f), tense = f.bomb ? f.bomb.left >= 0 : f.cat!.stage === 'hunt' && f.cat!.left <= 5, P = f.players, start = this.shot.kind !== 'bomb', A = this.arena; if (start) this.set({ kind: 'bomb', a: holder, b: -1 });
    this.boomT -= dt; const boom = holder < 0 && this.boomT > 0, id = boom ? this.boomed : holder, on = P.filter((p) => p.alive), h = id >= 0 ? P[id] : null; this.shot.a = id;
    let x = 0, y = 0, z = 0, w = 0, far = 3; const add = (p: PV, k: number) => { x += p.x * k; y += Math.max(0, p.y) * k; z += p.z * k; w += k; };
    if (h) { add(h, 1.5); if (!boom) for (const p of on) if (p !== h) { const d = Math.hypot(p.x - h.x, p.z - h.z); if (d < 11) { add(p, 0.75 * (1 - d / 14)); far = Math.max(far, d); } } } else for (const p of on) add(p, 1);
    if (!w) return; L.set(x / w, y / w, z / w); if (!h) for (const p of on) far = Math.max(far, Math.min(16, Math.hypot(p.x - L.x, p.z - L.z)));
    // 傳遞後取景中心平滑滑向新持有者,不硬切
    if (start) { this.focus.copy(L); this.spread = far; } else { this.focus.lerp(L, 1 - Math.exp(-(boom ? 4 : 2.6) * dt)); this.spread += (far - this.spread) * (1 - Math.exp(-1.3 * dt)); }
    const close = boom ? 0.66 : tense ? 0.8 : 1, r = (7.6 + this.spread * 0.8) * close, hy = (8 + this.spread * 0.7) * close, F = this.focus;
    const see = (a: number) => {
      const cx = F.x + Math.sin(a) * r, cz = F.z + Math.cos(a) * r, cy = F.y + hy; let v = 0;
      if (h) { if (lineClear(A, cx, cy, cz, h.x, Math.max(0, h.y) + 1.4, h.z)) v += 5; for (const p of on) if (p !== h && Math.hypot(p.x - h.x, p.z - h.z) < 9 && lineClear(A, cx, cy, cz, p.x, p.y + 1.2, p.z)) v += 0.8; }
      if (Math.abs(cx) > 34 || Math.abs(cz) > 27) v -= 2; if (A.colliders.some((c) => inside(c, { x: cx, y: cy, z: cz }, 0.3))) v -= 4; return v;
    };
    // 持有者被擋住一小段時間才慢慢繞開,避免來回晃動
    this.blocked = h && see(this.ang) < 4 ? this.blocked + dt : Math.min(0, this.blocked + dt);
    if (start || this.blocked > 0.45) { this.blocked = -0.8; let bs = -1e9; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283, v = see(a) - Math.abs(wrap(a - (start ? 0 : this.ang))) * (start ? 0.15 : 0.9); if (v > bs) { bs = v; this.aim = a; } } if (start) this.ang = this.aim; } else this.aim += dt * 0.035;
    this.ang += Math.max(-0.9 * dt, Math.min(0.9 * dt, wrap(this.aim - this.ang) * 1.6 * dt));
    W.set(F.x + Math.sin(this.ang) * r, F.y + hy, F.z + Math.cos(this.ang) * r); L.set(F.x, F.y + 0.9, F.z); const fov = boom ? 38 : 42;
    if (start) { this.pos.copy(W); this.look.copy(L); this.fov = fov; } else { this.pos.lerp(W, 1 - Math.exp(-3.4 * dt)); this.look.lerp(L, 1 - Math.exp(-5 * dt)); this.fov += (fov - this.fov) * (1 - Math.exp(-2 * dt)); }
    if (this.shakeT > 0) { this.shakeT -= dt; const k = Math.max(0, this.shakeT) * 0.28; this.look.x += Math.sin(this.t * 61) * k; this.look.y += Math.cos(this.t * 53) * k; }
    keepClear(A, this.pos);
  }

  onEvent(e: GameEvent, f: Frame): void {
    if (e.e === 'boom') { this.boomed = e.v; this.boomT = BOMB.boomSeconds + 0.2; this.shakeT = 0.45; }
    if (f.bomb || f.cat) return;
    const P = f.players, end = f.phase === 'bell' ? 1.35 : 1, add = (a: number, b: number, v: number) => { this.heat[a * 4 + b] += v * end; this.heat[b * 4 + a] += v * end; this.solo[a] += v * 0.7; };
    if (e.e === 'shot') { // 只有朝某人射擊才算交戰
      const o = P[e.o]; if (!o) return; let best = -1, ba = 0.35; for (const q of P) if (q.id !== e.o && q.alive) { const a = Math.abs(wrap(Math.atan2(-(q.x - o.x), -(q.z - o.z)) - Math.atan2(-e.v[0], -e.v[2]))); if (a < ba) { ba = a; best = q.id; } }
      if (best >= 0) add(e.o, best, 0.7 + e.c * 0.5);
    } else if (e.e === 'hit') {
      add(e.f, e.t, 1.6 + e.c * 1.4 + e.b * 1.2 + (e.hp > 0 && e.hp <= 30 ? 1.6 : 0));
      if (e.hp > 0 && (e.c > 0.9 || e.b > 0 || e.hp <= 25)) this.want({ kind: 'duel', a: e.f, b: e.t }, 4 + e.b * 1.5);
    } else if (e.e === 'evade') add(e.o, e.v, 1.6);
    else if (e.e === 'ko') {
      this.koAt.set(e.p[0], Math.max(0, e.p[1]), e.p[2]);
      if (e.k >= 0) { add(e.k, e.v, 2); this.solo[e.k] += e.st; }
      this.want({ kind: 'ko', a: e.k, b: e.v }, (6 + e.st * 1.5 + e.b * 2 + (e.fall ? 2 : 0) + (e.pts - 1) * 2) * end);
    } else if (e.e === 'lead') this.solo[e.v] += 2.5;
    else if (e.e === 'phase') { if (e.s === 'play') this.want({ kind: 'wide', a: -1, b: -1 }, 9); if (e.s === 'bell') this.want({ kind: 'wide', a: -1, b: -1 }, 7); }
  }
  private want(s: Shot, w: number): void { if (!this.boost || w >= this.boost.w) this.boost = { s, w, t: 1.1 }; }

  manual(s: Shot): void { this.auto = false; this.set(s); }
  resume(): void { this.auto = true; this.held = 9; }
  private set(s: Shot): void {
    const o = this.shot; if (s.kind === o.kind && s.a === o.a && s.b === o.b) { this.held = 0; return; }
    this.shot = s; this.held = 0; this.cuts++; this.cut = true; this.ang = 0; this.recheck = 0; this.last.push(s.kind); if (this.last.length > 3) this.last.shift();
  }

  private choose(f: Frame): Shot {
    const P = f.players, on = P.filter((p) => p.alive && !p.falling);
    if (on.length < 2) return { kind: 'wide', a: -1, b: -1 };
    let a = on[0].id, b = on[1].id, bs = -1;
    for (const p of on) for (const q of on) if (p.id < q.id) { const d = Math.hypot(p.x - q.x, p.z - q.z), v = this.heat[p.id * 4 + q.id] + Math.max(0, 14 - d) * 0.16 + (lineClear(this.arena, p.x, p.y + 1.2, p.z, q.x, q.y + 1.2, q.z) ? 1 : 0); if (v > bs) { bs = v; a = p.id; b = q.id; } }
    const c = (k: ShotKind) => this.last.filter((x) => x === k).length, hot = this.solo[a] >= this.solo[b] ? a : b, foe = hot === a ? b : a, tail = f.phase === 'bell';
    const opts: [Shot, number][] = [
      [{ kind: 'wide', a: -1, b: -1 }, 3.1 - Math.min(2.6, bs * 0.42) - c('wide') * 1.8 + (tail ? -0.8 : 0)],
      [{ kind: 'duel', a, b }, 1.8 + Math.min(3, bs * 0.45) - c('duel') * 1.25 + (tail ? 0.8 : 0)],
      [{ kind: 'chase', a: hot, b: foe }, 1.9 + Math.min(1.8, this.solo[hot] * 0.25) - c('chase') * 1.6],
      [{ kind: 'fpp', a: hot, b: foe }, 1.6 + Math.min(2.2, this.solo[hot] * 0.3) - c('fpp') * 1.6],
    ];
    // 時間到就一定換鏡頭,不連續選同一個
    const now = this.shot; opts.sort((x, y) => y[1] - x[1]); return (opts.find(([s]) => s.kind !== now.kind || s.a !== now.a || (s.kind === 'duel' && s.b !== now.b)) ?? opts[0])[0];
  }

  update(dt: number, f: Frame): void {
    this.t += dt; this.held += dt; this.cut = false; const k = Math.exp(-dt / 2.6); for (let i = 0; i < 16; i++) this.heat[i] *= k; for (let i = 0; i < 4; i++) this.solo[i] *= k;
    if ((f.bomb || f.cat) && this.auto && f.phase !== 'over') { this.bombShot(dt, f); return; }
    const s = this.shot, A = f.players[s.a], B = f.players[s.b];
    if (this.boost && (this.boost.t -= dt) < 0) this.boost = null;
    if (this.auto && f.phase !== 'over') {
      const tail = f.phase === 'bell' ? 0.8 : 1, hold = HOLD[s.kind] * tail, bo = this.boost;
      // 重大事件可提前切換,但任何鏡頭至少維持 1.3 秒,避免閃爍
      const lost = (s.kind === 'fpp' || s.kind === 'chase') && A && (!A.alive || A.falling) && this.held > 0.9;
      if (bo && this.held > (s.kind === 'ko' ? HOLD.ko : bo.w > 6 ? 1.3 : 2.4) && !(bo.s.kind === 'duel' && s.kind === 'duel' && s.a + s.b === bo.s.a + bo.s.b)) { this.set(bo.s); this.boost = null; }
      else if (this.held > hold || lost) this.set(this.choose(f));
    }
    this.place(dt, f, A, B);
  }

  private place(dt: number, f: Frame, A?: PV, B?: PV): void {
    const s = this.shot, A2 = this.arena, want = W, look = L; let rate = 3.2, fov = 42; const start = this.cut;
    const cx = (A2.x0 + A2.x1) / 2, cz = (A2.z0 + A2.z1) / 2, sx = A2.x1 - A2.x0;
    switch (s.kind) {
      case 'fpp': if (!A) return; want.set(A.x, A.y + BAL.eyeHeight, A.z); look.set(A.x - Math.sin(A.yaw) * Math.cos(A.pitch) * 6, A.y + BAL.eyeHeight + Math.sin(A.pitch) * 6, A.z - Math.cos(A.yaw) * Math.cos(A.pitch) * 6); fov = 68; this.pos.copy(want); this.look.copy(look); this.fov = fov; return;
      case 'chase': {
        if (!A) return; if (start) this.ang = A.yaw; this.ang += wrap(A.yaw - this.ang) * (1 - Math.exp(-3 * dt));
        const r = 4.3, ox = Math.sin(this.ang) * r + Math.cos(this.ang) * 1.05, oz = Math.cos(this.ang) * r - Math.sin(this.ang) * 1.05, hy = A.y + 1.25, h = sweepWorld(A2, A.x, hy, A.z, ox, 1.35, oz, 0.42, false), q = h ? Math.max(0.14, h.t - 0.05) : 1;
        want.set(A.x + ox * q, hy + 1.35 * q + (1 - q) * 1.7, A.z + oz * q); look.set(A.x - Math.sin(this.ang) * 4, A.y + 1.15 + Math.sin(A.pitch) * 2.4, A.z - Math.cos(this.ang) * 4); rate = 7; fov = 52; break;
      }
      case 'duel': {
        if (!A || !B) return; const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, my = Math.max(0, (A.y + B.y) / 2), dx = B.x - A.x, dz = B.z - A.z, d = Math.max(3, Math.hypot(dx, dz)), base = Math.atan2(dx, dz) + Math.PI / 2, r = Math.min(20, 4.6 + d * 0.66);
        if (start || (this.recheck -= dt) < 0) { // 兩側 × 多種高度,挑視線最乾淨的機位
          this.recheck = 1.4; let bs = -1e9; const os = this.side, oh = this.height; for (const sd of [-1, 1]) for (const hh of [3, 5.5, 9]) for (const sk of [0, 0.35, -0.35]) { const a = base + (sd < 0 ? Math.PI : 0) + sk, x = mx + Math.sin(a) * r, z = mz + Math.cos(a) * r; let v = -hh * 0.16 - Math.abs(sk); for (const p of [A, B]) if (lineClear(A2, x, hh + my, z, p.x, p.y + 1, p.z)) v += 4; if (!start && sd === Math.sign(os) && hh === oh) v += 2.2; if (Math.abs(x) > 40 || Math.abs(z) > 32) v -= 3; if (v > bs) { bs = v; this.side = sd; this.height = hh; } }
        }
        if (start) this.ang = base + (this.side < 0 ? Math.PI : 0); const tgt = base + (this.side < 0 ? Math.PI : 0); this.ang += wrap(tgt - this.ang) * (1 - Math.exp(-1.5 * dt));
        want.set(mx + Math.sin(this.ang) * r, my + this.height + d * 0.08, mz + Math.cos(this.ang) * r); look.set(mx, my + 0.75, mz); rate = 2.6; fov = 40; break;
      }
      case 'ko': {
        const v = B; if (start) { let bs = -1e9; const at = v ?? this.koAt, ay = Math.max(0, at.y); for (let i = 0; i < 10; i++) { const a = i * 0.628, x = at.x + Math.sin(a) * 5.2, z = at.z + Math.cos(a) * 5.2; let q = Math.abs(Math.sin(a - Math.atan2(at.x - (A?.x ?? 0), at.z - (A?.z ?? 1)))); if (lineClear(A2, x, ay + 2.2, z, at.x, ay + 0.7, at.z)) q += 4; if (A && lineClear(A2, x, ay + 2.2, z, A.x, A.y + 1.2, A.z)) q += 1; if (q > bs) { bs = q; this.ang = a; } } }
        const px = v && !v.alive && v.y > -1 ? v.x : this.koAt.x, pz = v && !v.alive && v.y > -1 ? v.z : this.koAt.z; const py = Math.max(0, v && !v.alive ? v.y : this.koAt.y); this.ang += dt * 0.22; want.set(px + Math.sin(this.ang) * 5.2, py + 2.1, pz + Math.cos(this.ang) * 5.2); look.set(px, py + 0.6, pz); rate = 5; fov = 42; break;
      }
      default: { const a = Math.sin(this.t * 0.11) * 0.32, r = sx * 0.62; want.set(cx + Math.sin(a) * r, sx * 0.5, cz + Math.cos(a) * r); look.set(cx, 0, cz + 1.2); rate = 1.4; fov = 40; void f; }
    }
    if (start) { this.pos.copy(want); this.look.copy(look); this.fov = fov; } else { const k = 1 - Math.exp(-rate * dt); this.pos.lerp(want, k); this.look.lerp(look, 1 - Math.exp(-(rate + 1.5) * dt)); this.fov += (fov - this.fov) * k; }
    keepClear(A2, this.pos);
  }
}
const W = new THREE.Vector3(), L = new THREE.Vector3();
