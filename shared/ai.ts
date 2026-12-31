import { HIST, BAL, BOTS, ITEMS, DT, TICK_RATE, type BotTuning, type Difficulty } from './config';
import type { Arena } from './arena';
import { bandSpeed, groundAt, launchBand, lineClear, pushOut, stepBand, sweepPlayer } from './physics';
import type { Cmd, Game, Player } from './sim';

export interface P3 { x: number; y: number; z: number }

/**
 * 多樓層導航圖:1 單位一格,每格可有數個站立高度(桌面、階梯、高台、天橋)。
 * 上行只能走 stepUp 以內的落差,下行可直接跳下。
 */
class NavGrid {
  readonly w: number; readonly hgt: number; readonly x0: number; readonly z0: number;
  readonly nodes: { c: number; y: number }[] = [];
  /** 每格的節點編號(由低到高) */
  readonly at: number[][] = [];
  /** 走不進去的縫隙格數 */
  isolated = 0;
  /** 可佔領的制高點 */
  readonly perches: P3[] = [];
  /** 道具出現點:制高點 + 左右對稱、彼此分散且遠離出生點的桌面位置 */
  readonly itemPads: P3[] = [];
  private back: number[][] = []; private from: Int32Array; private q: Int32Array; private arena: Arena;

  constructor(arena: Arena) {
    this.arena = arena;
    this.x0 = Math.ceil(arena.x0); this.z0 = Math.ceil(arena.z0); this.w = Math.floor(arena.x1) - this.x0 + 1; this.hgt = Math.floor(arena.z1) - this.z0 + 1;
    let raw: { c: number; y: number }[] = [];
    for (let c = 0; c < this.w * this.hgt; c++) {
      const x = this.x0 + (c % this.w), z = this.z0 + Math.floor(c / this.w);
      if (x < arena.x0 + 0.9 || x > arena.x1 - 0.9 || z < arena.z0 + 0.9 || z > arena.z1 - 0.9) continue;
      const ys = new Set([0]);
      for (const k of arena.colliders) if (k.prop === 'step' || k.prop === 'dict' || k.prop === 'bridge' || k.prop === 'pencilcase') if (Math.abs(x - k.x) < k.hx + 0.215 && Math.abs(z - k.z) < k.hz + 0.215) ys.add(k.h);
      for (const y of ys) {
        if (Math.abs(groundAt(arena, x, z, y) - y) > 0.1) continue;
        const p = { x, z }; pushOut(p, BAL.playerRadius + (y > 0 ? 0 : 0.12), arena, y);
        if (Math.hypot(p.x - x, p.z - z) < 1e-6) raw.push({ c, y });
      }
    }
    const link = (ns: { c: number; y: number }[]) => {
      const at: number[][] = Array.from({ length: this.w * this.hgt }, () => []), back: number[][] = ns.map(() => []);
      ns.forEach((n, i) => at[n.c].push(i));
      ns.forEach((n, i) => {
        const cx = n.c % this.w, cz = (n.c / this.w) | 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dz) || cx + dx < 0 || cx + dx >= this.w || cz + dz < 0 || cz + dz >= this.hgt) continue;
          const near = (a: number, b: number) => at[b * this.w + a].some((k) => ns[k].y - n.y <= BAL.stepUp && n.y - ns[k].y <= BAL.stepUp);
          // 斜走時兩側都要可走,避免切過轉角
          if (dx && dz && (!near(cx + dx, cz) || !near(cx, cz + dz))) continue;
          for (const k of at[(cz + dz) * this.w + cx + dx]) { const up = ns[k].y - n.y; if (dx && dz && up) continue; /* 斜角上下階會踩到旁邊較低的一階而卡住 */ if (up <= BAL.stepUp && up > -3.3) back[k].push(i); }
        }
      });
      return { at, back };
    };
    // 只保留從出生點走得到的節點
    let g = link(raw); const fwd: number[][] = raw.map(() => []); g.back.forEach((l, k) => l.forEach((i) => fwd[i].push(k)));
    const s = arena.spawns[0], start = raw.findIndex((n) => n.y === 0 && Math.abs(this.x0 + (n.c % this.w) - s.x) < 1 && Math.abs(this.z0 + ((n.c / this.w) | 0) - s.z) < 1);
    const seen = new Uint8Array(raw.length), st = [start]; seen[start] = 1; while (st.length) for (const k of fwd[st.pop()!]) if (!seen[k]) { seen[k] = 1; st.push(k); }
    this.isolated = raw.length - seen.reduce((x, y) => x + y, 0); raw = raw.filter((_, i) => seen[i]); g = link(raw);
    this.nodes = raw; this.at = g.at; this.back = g.back; this.from = new Int32Array(raw.length); this.q = new Int32Array(raw.length);
    for (const k of arena.colliders) if (k.prop === 'dict' || k.prop === 'pencilcase') this.perches.push({ x: k.x, y: k.h, z: k.z });
    for (const p of this.perches) this.itemPads.push({ x: Math.round(p.x), y: p.y, z: Math.round(p.z) });
    const open = this.nodes.map((_, i) => this.pos(i)).filter((p) => p.y === 0 && [0, 1, 2, 3, 4, 5, 6, 7].every((a) => { const q = { x: p.x + Math.cos(a * 0.785) * 0.5, z: p.z + Math.sin(a * 0.785) * 0.5 }, x = q.x, z = q.z; pushOut(q, BAL.playerRadius, arena, 0); return Math.hypot(q.x - x, q.z - z) < 1e-6; }));
    const mz = Math.round(arena.spawns[0].z + arena.spawns[1].z);
    const has = new Set(open.map((p) => `${p.x},${p.z}`)), far = (p: P3, l: { x: number; z: number }[], m: number) => l.reduce((b, q) => Math.min(b, Math.hypot(p.x - q.x, p.z - q.z)), m);
    for (let i = 0; i < 5; i++) {
      let best: P3 | null = null, bs = 3.5;
      for (const p of open) { if (!has.has(`${-p.x},${mz - p.z}`) || Math.hypot(p.x, p.z - mz / 2) < 2.5) continue; const s = Math.min(far(p, this.itemPads, 99), far(p, arena.spawns, 99)); if (s > bs) { bs = s; best = p; } }
      if (!best) break;
      this.itemPads.push(best, { x: -best.x || 0, y: 0, z: mz - best.z || 0 });
    }
  }
  /** 最接近指定位置與高度的節點 */
  cell(x: number, z: number, y = 0): number {
    const i = Math.round(x - this.x0), j = Math.round(z - this.z0); let best = 0, bs = Infinity;
    for (let r = 0; r < 6; r++) {
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= this.w || b >= this.hgt) continue;
        for (const n of this.at[b * this.w + a]) { const s = Math.hypot(this.x0 + a - x, this.z0 + b - z) + Math.abs(this.nodes[n].y - y) * 2.5; if (s < bs) { bs = s; best = n; } }
      }
      if (bs < r + 0.5) break;
    }
    return best;
  }
  pos(n: number): P3 { const { c, y } = this.nodes[n]; return { x: this.x0 + (c % this.w), y, z: this.z0 + ((c / this.w) | 0) }; }
  /** 由終點往回 BFS,回傳起點之後第 n 步的位置 */
  next(a3: P3, b3: P3, steps = 3): P3 {
    const a = this.cell(a3.x, a3.z, a3.y), b = this.cell(b3.x, b3.z, b3.y); if (a === b) return b3;
    const { from, q } = this; from.fill(-1); from[b] = b; q[0] = b;
    for (let head = 0, tail = 1; head < tail && from[a] < 0; ) { const c = q[head++]; for (const n of this.back[c]) if (from[n] < 0) { from[n] = c; q[tail++] = n; } }
    if (from[a] < 0) return b3;
    let c = from[a], best = this.pos(c);
    // 平地上取看得到的最遠路徑點;階梯與天橋逐格走,避免踩空
    for (let s = 1; s < steps && c !== b; s++) {
      c = from[c]; const p = this.pos(c);
      if (p.y !== 0 || a3.y > 0.1 || !lineClear(this.arena, a3.x, 0.3, a3.z, p.x, 0.3, p.z, BAL.playerRadius - 0.01)) break;
      best = p;
    }
    return best;
  }
  /** 測試用:能否從 a 走到 b */
  reachable(a: P3, b: P3): boolean { let p = a; for (let i = 0; i < 200; i++) { if (Math.hypot(p.x - b.x, p.z - b.z) < 1.5 && Math.abs(p.y - b.y) < 0.3) return true; p = this.next(p, b, 1); } return false; }
}
const navCache = new Map<string, NavGrid>();
export function navFor(arena: Arena): NavGrid {
  let n = navCache.get(arena.mode);
  if (!n) navCache.set(arena.mode, (n = new NavGrid(arena)));
  return n;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * AI 只輸出與真人相同的操作指令(搖桿、視角、按鈕),
 * 因此射速、傷害、冷卻都受同一套規則限制。
 */
export class BotBrain {
  private t: BotTuning;
  private nav: NavGrid;
  target = -1;
  private seq = 0;
  private thinkT = 0;
  private switchT = 0;
  private restT = 0.6;
  private goal: P3 = { x: 0, y: 0, z: 0 };
  private way: P3 = { x: 0, y: 0, z: 0 };
  private strafe = 1; private strafeT = 0;
  private wantYaw = 0; private wantPitch = 0;
  private aiming = false; private wantCharge = 0.5;
  private errA = 0; private errP = 0;
  private bank: { yaw: number; pitch: number; charge: number } | null = null;
  private threatSeen = new Map<number, number>();
  private dodgeAt = -1; private dodgeDir = { x: 0, z: 0 };
  private stuckT = 0; private unstickT = 0; private coverT = 0; private braveT = 0; private perchT = 4; private perch: P3 | null = null; private sees = false;
  private dest: P3 | null = null; private along: { x: number; z: number } | null = null; private anchor = { x: 0, z: 0 }; private idleT = 0; private roam: P3 = { x: 0, y: 0, z: 0 }; private roamT = 0;
  mode: 'fight' | 'cover' | 'hunt' = 'hunt';
  private g: Game; private id: number;

  constructor(g: Game, id: number, d: Difficulty) {
    this.g = g; this.id = id; this.t = BOTS[d]; this.nav = navFor(g.arena);
    this.wantYaw = g.arena.spawns[id].yaw; this.switchT = 2 + g.rand() * 4; this.perchT = 1 + g.rand() * 12;
  }

  think(): Cmd {
    const g = this.g, me = g.players[this.id], rnd = g.rand;
    const cmd: Cmd = { seq: ++this.seq, mx: 0, mz: 0, yaw: me.yaw, pitch: me.pitch, btn: 0 };
    if (!me.alive || me.falling || g.frozen) { this.aiming = false; this.thinkT = 0; this.idleT = 0; this.wantYaw = me.yaw; this.dodgeAt = -1; return cmd; }

    this.switchT -= DT; this.restT -= DT; this.strafeT -= DT; this.thinkT -= DT;
    this.unstickT -= DT; this.coverT -= DT; this.braveT -= DT; this.perchT -= DT; this.roamT -= DT;
    if (this.thinkT <= 0) { this.thinkT = this.t.think * (0.8 + rnd() * 0.5); this.decide(me); }
    this.watchBands(me);

    // 移動:朝路徑點走,交戰時側移
    let wx = this.way.x - me.x, wz = this.way.z - me.z;
    let d = Math.hypot(wx, wz);
    // 到了路徑點立刻接下一段;階梯上水平雖已接近,但還沒踏上那一階就不能停
    if (d < 0.5 && this.dest && this.mode !== 'fight' && this.unstickT <= 0) { this.way = this.nav.next(me, this.dest, 4); wx = this.way.x - me.x; wz = this.way.z - me.z; d = Math.hypot(wx, wz); }
    if (d < (Math.abs(this.way.y - me.y) > 0.2 ? 0.08 : 0.5)) { wx = wz = 0; } else { wx /= d; wz /= d; }
    const foe = g.players[this.target];
    if (this.mode === 'fight' && foe) {
      const fx = foe.x - me.x, fz = foe.z - me.z, fd = Math.hypot(fx, fz) || 1;
      if (this.strafeT <= 0) { this.strafe = rnd() < 0.5 ? -1 : 1; this.strafeT = 0.5 + rnd() * 1.1; }
      const push = fd > 12 ? 0.7 : fd < 6.5 ? -0.8 : 0.1;
      wx = (-fz / fd) * this.strafe + (fx / fd) * push; wz = (fx / fd) * this.strafe + (fz / fd) * push;
      const probe = { x: me.x + wx * 0.9, z: me.z + wz * 0.9 };
      const px = probe.x, pz = probe.z;
      pushOut(probe, BAL.playerRadius, g.arena, me.y);
      const drop = me.y > 0.7 && this.dropAt(px, pz, me.y);
      const edge = Math.abs(px) > g.arena.deskX - 1.6 || Math.abs(pz) > g.arena.deskZ - 1.6;
      // 高處窄道(天橋、階梯)沒有側移空間:改沿著走得通的方向移動,不在原地左右翻轉
      if (drop) { const v = this.ledge(me, wx, wz); wx = v.x; wz = v.z; } else this.along = null;
      if (edge || Math.hypot(probe.x - px, probe.z - pz) > 0.25) { this.strafe *= -1; this.strafeT = 0.6; }
    }
    const speed = Math.hypot(me.vx, me.vz);
    this.watchIdle(me);
    if (d > 0.8 && speed < 0.8 && this.mode !== 'fight') { this.stuckT += DT; if (this.stuckT > 0.5) { this.unstickT = 0.6; this.stuckT = 0; const a = rnd() * 6.28; this.way = { x: me.x + Math.cos(a) * 2, y: me.y, z: me.z + Math.sin(a) * 2 }; } } else this.stuckT = 0;

    // 視角:有轉速上限,不會瞬間轉頭
    const maxTurn = this.t.turnSpeed * DT, dy = wrap(this.wantYaw - me.yaw);
    cmd.yaw = me.yaw + Math.max(-maxTurn, Math.min(maxTurn, dy * 0.2));
    cmd.pitch = me.pitch + Math.max(-maxTurn, Math.min(maxTurn, (this.wantPitch - me.pitch) * 0.2));

    const s = Math.sin(cmd.yaw), c = Math.cos(cmd.yaw);
    cmd.mx = wx * c - wz * s; cmd.mz = -wx * s - wz * c;

    if (this.dodgeAt >= 0 && g.tick >= this.dodgeAt) {
      if (g.tick === this.dodgeAt) {
        cmd.mx = this.dodgeDir.x * c - this.dodgeDir.z * s; cmd.mz = -this.dodgeDir.x * s - this.dodgeDir.z * c;
        cmd.btn |= 2;
      } else this.dodgeAt = -1;
    }

    // 蓄力與放手
    if (this.aiming) {
      cmd.btn |= 1;
      const ready = me.charging && me.charge / BAL.maxChargeSeconds >= this.wantCharge;
      const onAim = Math.abs(wrap(this.wantYaw - cmd.yaw)) < 0.05 && Math.abs(this.wantPitch - cmd.pitch) < 0.06;
      if (ready && onAim && (this.sees || this.bank)) {
        cmd.btn &= ~1; this.aiming = false; this.bank = null;
        this.restT = (this.t.restMin + rnd() * (this.t.restMax - this.t.restMin)) * (g.bell ? 0.6 : 1);
      }
    }
    return cmd;
  }

  private dropAt(x: number, z: number, y: number): boolean { return groundAt(this.g.arena, x, z, y) < y - 0.7; }
  /** 站在高處邊緣時,挑最接近原本意圖、又不會踩空或撞牆的方向;偏好維持目前方向 */
  private ledge(me: Player, wx: number, wz: number): { x: number; z: number } {
    let best = { x: 0, z: 0 }, bs = -Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283, x = Math.sin(a), z = Math.cos(a), q = { x: me.x + x * 0.9, z: me.z + z * 0.9 }, qx = q.x, qz = q.z;
      if (this.dropAt(qx, qz, me.y)) continue;
      pushOut(q, BAL.playerRadius, this.g.arena, me.y); if (Math.hypot(q.x - qx, q.z - qz) > 0.25) continue;
      const v = x * wx + z * wz + (this.along ? (x * this.along.x + z * this.along.z) * 1.6 : 0);
      if (v > bs) { bs = v; best = { x, z }; }
    }
    return (this.along = best);
  }
  /** 不論什麼原因,在同一小塊地方待太久就換個地方;佔領制高點的停留除外 */
  private watchIdle(me: Player): void {
    const hold = !!this.perch && this.mode === 'fight' && me.y > 2.7 && Math.hypot(this.perch.x - me.x, this.perch.z - me.z) < 2.2;
    if (Math.hypot(me.x - this.anchor.x, me.z - this.anchor.z) > 1.4) { this.anchor = { x: me.x, z: me.z }; this.idleT = 0; return; }
    if ((this.idleT += DT * (hold ? 0.5 : 1)) < 2.4) return;
    this.idleT = 0; this.perch = null; this.perchT = 6 + this.g.rand() * 8; this.along = null;
    let best = this.dest ?? me, bs = -Infinity;
    for (let i = 0; i < 10; i++) { const p = this.nav.pos(Math.floor(this.g.rand() * this.nav.nodes.length)), k = Math.hypot(p.x - me.x, p.z - me.z), v = -Math.abs(k - 8) - p.y * 2 + this.g.rand() * 3; if (v > bs) { bs = v; best = p; } }
    this.roam = best; this.roamT = 2.2 + this.g.rand();
  }

  /** 用延遲過的位置,模擬人類反應時間 */
  private perceived(p: Player): P3 {
    const lag = Math.min(15, Math.round(this.t.reaction * TICK_RATE * 0.5));
    const i = (this.g.tick - lag + HIST * 8) % HIST;
    return { x: p.hx[i], y: p.hy[i], z: p.hz[i] };
  }

  private pickTarget(me: Player): void {
    const g = this.g;
    let best = -1, bs = -Infinity;
    for (const p of g.players) {
      if (p.id === me.id || !p.alive || p.falling) continue;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if (p.ghost > 0 && d > ITEMS.ghostSpotRange) continue;
      const see = lineClear(g.arena, me.x, me.y + BAL.eyeHeight, me.z, p.x, p.y + 1.1, p.z);
      let v = -d * 0.35 + (see ? 5 : 0) + (100 - p.hp) * 0.03 + g.rand() * 5;
      if (p.id === this.target) v += 1.5;
      if (me.lastHitBy === p.id) v += 2.5;
      if (p.protect || p.shield > 0) v -= 6;
      // 分散火力:已有其他 AI 鎖定時大幅降低意願,避免三打一
      for (const q of g.players) if (q.id !== me.id && g.botTarget(q.id) === p.id) v -= 4.5;
      if (v > bs) { bs = v; best = p.id; }
    }
    this.target = best;
  }

  private decide(me: Player): void {
    const g = this.g, rnd = g.rand, A = g.arena;
    let foe: Player | undefined = g.players[this.target];
    if (!foe || !foe.alive || foe.falling || this.switchT <= 0 || (foe.ghost > 0 && Math.hypot(foe.x - me.x, foe.z - me.z) > ITEMS.ghostSpotRange)) {
      this.pickTarget(me); this.switchT = 3.5 + rnd() * 5; foe = g.players[this.target];
    }
    if (!foe) { this.mode = 'hunt'; this.aiming = false; this.sees = false; this.dest = this.wantItem(me) ?? { x: 0, y: 0, z: 6 }; this.way = this.nav.next(me, this.dest); return; }

    const seen = this.perceived(foe), dist = Math.hypot(seen.x - me.x, seen.z - me.z);
    const wasSeeing = this.sees;
    this.sees = lineClear(A, me.x, me.y + BAL.eyeHeight, me.z, seen.x, seen.y + 1.05, seen.z, BAL.bandRadius);

    // 低血量先躲幾秒,之後必須重新投入戰鬥,避免全員龜縮
    if (me.hp <= 40 && this.mode !== 'cover' && this.braveT <= 0 && this.findCover(me)) { this.mode = 'cover'; this.coverT = 2 + rnd() * 2; }
    if (this.mode === 'cover' && (this.coverT <= 0 || me.hp > 40)) { this.mode = 'hunt'; this.braveT = 6 + rnd() * 4; }
    if (this.mode !== 'cover') this.mode = this.sees && dist < 17 ? 'fight' : 'hunt';
    // 有時會主動搶制高點,停留一陣子再下來
    if (this.perchT <= 0) {
      if (this.perch) { this.perch = null; this.perchT = 9 + rnd() * 12; }
      else { const free = this.nav.perches.filter((p) => !g.players.some((q) => q.id !== me.id && q.alive && q.y > 2 && Math.hypot(q.x - p.x, q.z - p.z) < 4)); this.perch = free.length ? free[Math.floor(rnd() * free.length)] : null; this.perchT = 10 + rnd() * 8; }
    }
    const climbing = this.perch && this.mode !== 'cover' && (me.y < 2.7 || Math.hypot(this.perch.x - me.x, this.perch.z - me.z) > 2.2);
    if (climbing) this.mode = 'hunt';
    if (this.unstickT <= 0) {
      const it = this.wantItem(me);
      if (this.roamT > 0) { this.mode = 'hunt'; this.dest = this.roam; }
      else if (it) { this.mode = 'hunt'; this.dest = it; }
      else if (this.mode === 'cover') this.dest = this.goal;
      else if (this.mode === 'hunt') this.dest = this.perch && (climbing || !this.sees) ? this.perch : seen;
      else this.dest = null;
      if (this.dest) this.way = this.nav.next(me, this.dest, 4);
    }

    if (this.sees) {
      this.bank = null;
      const v = bandSpeed(this.aiming ? this.wantCharge : 0.7), tof = dist / (v * 0.96);
      if (!wasSeeing || rnd() < 0.35) { this.errA = (rnd() + rnd() - 1) * this.t.aimError * 1.6; this.errP = (rnd() + rnd() - 1) * this.t.aimError * 0.8; }
      const px = seen.x + foe.vx * tof * this.t.lead, pz = seen.z + foe.vz * tof * this.t.lead;
      const pd = Math.hypot(px - me.x, pz - me.z) || 1;
      this.wantYaw = Math.atan2(-(px - me.x), -(pz - me.z)) + this.errA;
      const t2 = pd / (v * 0.96), drop = 0.5 * BAL.bandGravity * t2 * t2;
      this.wantPitch = Math.atan2(seen.y - me.y + 0.95 - BAL.eyeHeight + drop, pd) + this.errP;
      if (!this.aiming && this.restT <= 0 && dist < 26) {
        this.aiming = true;
        this.wantCharge = Math.min(1, this.t.chargeMin + rnd() * 0.5 + dist * 0.018);
      }
    } else if (this.bank) {
      this.wantYaw = this.bank.yaw; this.wantPitch = this.bank.pitch;
    } else {
      if (!this.aiming && this.restT <= 0 && dist < 20 && rnd() < this.t.bankShotChance) this.findBank(me, foe);
      if (!this.bank) {
        this.aiming = false;
        const dx = this.way.x - me.x, dz = this.way.z - me.z;
        if (Math.hypot(dx, dz) > 0.6) this.wantYaw = Math.atan2(-dx, -dz);
        this.wantPitch = 0;
      }
    }
  }

  /** 附近有值得繞過去的道具嗎(與真人一樣要走到才吃得到) */
  private wantItem(me: Player): P3 | null {
    let best: P3 | null = null, bs = this.mode === 'fight' ? 7 : 12;
    for (const it of this.g.items) {
      if (it.air > 1.5) continue;
      const d = Math.hypot(it.x - me.x, it.z - me.z) + Math.max(0, it.y - me.y) * 2.5;
      let s = d;
      if (it.k === 'heal') { if (me.hp > 70) continue; s -= (100 - me.hp) * 0.08; } else if (this.mode === 'cover') continue;
      if (this.g.players.some((q) => q.id !== me.id && q.alive && Math.hypot(q.x - it.x, q.z - it.z) < d * 0.5)) s += 5;
      if (s < bs) { bs = s; best = it; }
    }
    return best;
  }

  /** 低血量時找附近沒有敵人視線的位置 */
  private findCover(me: Player): boolean {
    const g = this.g;
    let best: P3 | null = null, bs = Infinity;
    for (let i = 0; i < 18; i++) {
      const a = g.rand() * 6.283, r = 2 + g.rand() * 9;
      const c = this.nav.pos(this.nav.cell(me.x + Math.cos(a) * r, me.z + Math.sin(a) * r, me.y));
      let s = Math.hypot(c.x - me.x, c.z - me.z);
      for (const f of g.players) {
        if (f.id === me.id || !f.alive) continue;
        if (lineClear(g.arena, f.x, f.y + BAL.eyeHeight, f.z, c.x, c.y + 1.05, c.z)) s += 9;
        s += Math.max(0, 7 - Math.hypot(f.x - c.x, f.z - c.z));
      }
      if (s < bs) { bs = s; best = c; }
    }
    if (best) this.goal = best;
    return !!best && bs < 14;
  }

  /** 試算數個角度,找出經反彈後會通過目標附近的射線 */
  private findBank(me: Player, foe: Player): void {
    const g = this.g, base = Math.atan2(-(foe.x - me.x), -(foe.z - me.z));
    for (let i = 0; i < 12; i++) {
      const yaw = base + (g.rand() * 2 - 1) * 1.5, charge = 0.75 + g.rand() * 0.25;
      const b = launchBand(g.arena, 0, me.id, me.x, me.y, me.z, yaw, 0.02, charge);
      let ok = false;
      for (let k = 0; k < 45 && !ok; k++) {
        const end = stepBand(b, DT * 2, g.arena, (x, y, z, dx, dy, dz) =>
          b.bounces > 0 && sweepPlayer(x, y, z, dx, dy, dz, foe.x, foe.y, foe.z, 0.5, BAL.playerHeight, 0.1) >= 0);
        if (end === 'hit') ok = true; else if (end) break;
      }
      if (ok) {
        this.bank = { yaw: yaw + (g.rand() - 0.5) * this.t.aimError, pitch: 0.02, charge };
        this.wantCharge = charge; this.aiming = true; this.wantYaw = this.bank.yaw; this.wantPitch = 0.02;
        return;
      }
    }
  }

  /** 看見來襲橡皮筋後,經過反應時間才可能閃避 */
  private watchBands(me: Player): void {
    const g = this.g;
    if (me.dodgeCd > 0 || this.dodgeAt >= 0) return;
    for (const b of g.bands) {
      if (b.owner === me.id) continue;
      const rx = me.x - b.x, rz = me.z - b.z, v2 = b.vx * b.vx + b.vz * b.vz;
      const eta = (rx * b.vx + rz * b.vz) / v2;
      if (eta < 0 || eta > 0.9) continue;
      const mx = b.x + b.vx * eta - me.x, mz = b.z + b.vz * eta - me.z;
      if (Math.hypot(mx, mz) > 1 || Math.abs(b.y + b.vy * eta - me.y - 0.9) > 1.4) continue;
      const first = this.threatSeen.get(b.id);
      if (first === undefined) {
        if (this.threatSeen.size > 60) this.threatSeen.clear();
        // 每條橡皮筋只判斷一次是否「注意到」
        this.threatSeen.set(b.id, g.rand() < this.t.dodgeChance ? g.tick : -1);
        continue;
      }
      if (first < 0 || g.tick - first < this.t.reaction * TICK_RATE * 0.6 || eta > 0.24) continue;
      const l = Math.sqrt(v2), side = mx * (-b.vz) + mz * b.vx > 0 ? -1 : 1;
      this.dodgeDir = { x: (-b.vz / l) * side, z: (b.vx / l) * side };
      this.dodgeAt = g.tick + 1;
      return;
    }
  }
}
