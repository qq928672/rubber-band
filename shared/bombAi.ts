import { BAL, BOMB, BOMB_BOTS, HIST, JAM, DT, TICK_RATE, type BombBotTuning, type Difficulty } from './config';
import { navFor, type P3 } from './ai';
import { reach, tagOf } from './bomb';
import { lineClear, pushOut, walkClear } from './physics';
import type { Cmd, Game, Player } from './sim';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * 炸彈傳遞與貓咪感染的 AI:追人的一方(持有者、貓)與逃跑的一方。只輸出與真人相同的操作(搖桿、視角、按鍵),速度與冷卻受同一套規則限制;
 * 倒數只看 bombView() 公開的部分,不知道還沒公開的爆炸時間。
 */
export class BombBrain {
  /** 追逐中的目標(持有炸彈時) */
  target = -1;
  goal: P3 = { x: 0, y: 0, z: 0 };
  private t: BombBotTuning; private nav: ReturnType<typeof navFor>; private g: Game; private id: number;
  private seq = 0; private thinkT = 0; private planT = 0; private way: P3 | null = null; private wantYaw = 0;
  private nearT = 0; private swing = 0; private pauseT = 0; private dodgeT = 0; private glanceT = 0; private held = false; private heldT = 0; private direct = false;
  private anchor = { x: 0, z: 0 }; private idleT = 0;
  /** 每個 AI 各自偏好的逃跑方向,避免全部擠同一條路 */
  private bias: number;

  constructor(g: Game, id: number, d: Difficulty) { this.g = g; this.id = id; this.t = BOMB_BOTS[d]; this.nav = navFor(g.arena); this.wantYaw = g.arena.spawns[id].yaw; this.bias = g.rand() * 6.283; }

  /** 被干擾時的視線距離與誤差;err 每次思考重抽一次 */
  private sight = 99; private blur = 0; private err = [0, 1, 2, 3].map(() => ({ x: 0, z: 0 })); private mem = new Map<number, P3>();
  private sense(): void {
    const j = this.g.bombView()?.jam, r = () => this.g.rand() * 2 - 1, mine = j?.kind === 'ink' && j.target === this.id;
    this.sight = mine ? JAM.botInkSight : j?.kind === 'fog' ? JAM.botFogSight : 99; this.blur = mine ? JAM.botInkError : j?.kind === 'fog' ? JAM.botFogError : 0;
    for (const e of this.err) { e.x = r(); e.z = r(); }
  }
  /** 用延遲過的位置,模擬人類反應時間;受干擾時看不遠也看不準,看不到的人只記得最後的位置 */
  private seen(p: Player): P3 {
    const i = (this.g.tick - Math.min(15, Math.round(this.t.reaction * TICK_RATE * 0.6)) + HIST * 8) % HIST, me = this.g.players[this.id], q = { x: p.hx[i], y: p.hy[i], z: p.hz[i] }, d = Math.hypot(q.x - me.x, q.z - me.z), e = this.err[p.id];
    if (d <= this.sight) { this.mem.set(p.id, q); return this.blur ? { x: q.x + e.x * this.blur, y: q.y, z: q.z + e.z * this.blur } : q; }
    if ((p.bomb || p.cat) && d < JAM.botHear) return { x: q.x + e.x * JAM.botHearError, y: q.y, z: q.z + e.z * JAM.botHearError };
    return this.mem.get(p.id) ?? { x: q.x + e.x * 8, y: 0, z: q.z + e.z * 8 };
  }

  think(): Cmd {
    const g = this.g, me = g.players[this.id], rnd = g.rand, T = this.t, cmd: Cmd = { seq: ++this.seq, mx: 0, mz: 0, yaw: me.yaw, pitch: me.pitch * 0.9, btn: 0 };
    if (!me.alive || g.frozen || me.stun > 0) { this.thinkT = 0; this.planT = 0; this.idleT = 0; this.wantYaw = me.yaw; return cmd; }
    this.thinkT -= DT; this.planT -= DT; this.pauseT -= DT; this.dodgeT -= DT; this.glanceT -= DT; this.heldT += DT;
    const hunting = me.bomb || me.cat; if (hunting !== this.held) { this.held = hunting; this.heldT = 0; this.planT = 0; this.thinkT = 0; this.nearT = 0; this.target = -1; this.pauseT = T.reaction * (0.7 + rnd() * 0.6); }
    const v = this.view(), holder = hunting ? null : this.threat(me);
    if (this.thinkT <= 0) { this.thinkT = T.think * (0.8 + rnd() * 0.5); this.sense(); if (hunting) this.chase(me, v.left, v.immune); else this.flee(me, holder); }

    // ---- 移動 ----
    let wx = 0, wz = 0, far = 0;
    if (this.way && this.pauseT <= 0) {
      wx = this.way.x - me.x; wz = this.way.z - me.z; far = Math.hypot(wx, wz);
      if (far < 0.5 && !this.direct) { this.way = this.nav.next(me, this.goal, 4); wx = this.way.x - me.x; wz = this.way.z - me.z; far = Math.hypot(wx, wz); }
      if (far < (Math.abs(this.way.y - me.y) > 0.2 ? 0.08 : this.direct ? 0.9 : 0.5)) { wx = wz = 0; } else { wx /= far; wz /= far; }
    }
    // 沒在逃命時慢慢晃,留一點餘裕
    const calm = !hunting && (!holder || Math.hypot(holder.x - me.x, holder.z - me.z) > 12) ? 0.62 : 1; wx *= calm; wz *= calm;
    if ((wx || wz) && far > 0.6) { if (Math.hypot(me.x - this.anchor.x, me.z - this.anchor.z) > 1) { this.anchor = { x: me.x, z: me.z }; this.idleT = 0; } else if ((this.idleT += DT) > 1.1) { this.idleT = 0; this.wander(me, 6); this.planT = 0.8; this.direct = false; } } else this.idleT = 0;

    // ---- 拍擊:面向對方、距離夠近,而且過了反應時間才出手 ----
    if (hunting) {
      const q = g.players[this.target];
      if (q?.alive && !v.immune[q.id]) {
        const s = this.seen(q), d = Math.hypot(s.x - me.x, s.z - me.z), urge = v.left >= 0 ? 1 - v.left / BOMB.revealSeconds : 0;
        this.nearT = d < BOMB.passRange + 0.3 ? this.nearT + DT : 0;
        // 人會預判:把看到的位置加上對方目前的跑動
        const L = T.reaction * 0.6, ready = reach(g.arena, me, { x: s.x + q.vx * L, y: s.y, z: s.z + q.vz * L }, -0.2) >= 0, hasty = d < BOMB.passRange + 1 && rnd() < T.blunder * 0.05;
        if (me.fireCd <= 0 && this.swing <= 0 && this.heldT > T.reaction && ((ready && this.nearT > T.reaction * 0.5) || hasty)) this.swing = 3;
        // 差一點就追上時翻滾衝刺
        if (this.dodgeT <= 0 && me.dodgeCd <= 0 && d > 2 && d < 5 && !ready && walkClear(g.arena, me.x, me.y + 0.5, me.z, s.x, s.y + 0.5, s.z, BAL.playerRadius)) { this.dodgeT = 0.5; if (rnd() < 0.12 + (T.chase * 0.5 + urge * 0.5) * 0.6) cmd.btn |= 2; }
      }
    } else if (holder && this.dodgeT <= 0 && me.dodgeCd <= 0 && me.immune <= 0) {
      const s = this.seen(holder), dx = me.x - s.x, dz = me.z - s.z, d = Math.hypot(dx, dz) || 1, facing = (-Math.sin(holder.yaw) * dx - Math.cos(holder.yaw) * dz) / d;
      if (d < 2.9 && facing > 0.6) {
        this.dodgeT = 0.35;
        if (rnd() < T.dodge * 0.55) { // 往側後方翻開,撞牆那側不選
          const side = rnd() < 0.5 ? 1 : -1; let best = 0, wd = { x: dx / d, z: dz / d };
          for (const a of [side * 1.1, -side * 1.1, 0]) { const x = (dx * Math.cos(a) - dz * Math.sin(a)) / d, z = (dx * Math.sin(a) + dz * Math.cos(a)) / d, q = { x: me.x + x * 2.4, z: me.z + z * 2.4 }, qx = q.x, qz = q.z; pushOut(q, BAL.playerRadius, g.arena, me.y); const k = 1 - Math.hypot(q.x - qx, q.z - qz) + (walkClear(g.arena, me.x, me.y + 0.5, me.z, qx, me.y + 0.5, qz, 0.3) ? 1 : 0); if (k > best) { best = k; wd = { x, z }; } }
          wx = wd.x; wz = wd.z; cmd.btn |= 2; this.planT = 0;
        }
      }
    }
    if (this.swing > 0) { this.swing--; cmd.btn |= 1; }

    // ---- 視角:有轉速上限 ----
    const q = hunting ? g.players[this.target] : null, near = q?.alive ? this.seen(q) : null;
    if (near && Math.hypot(near.x - me.x, near.z - me.z) < 5) this.wantYaw = Math.atan2(-(near.x - me.x), -(near.z - me.z));
    else if (this.glanceT > 0 && holder) this.wantYaw = Math.atan2(-(holder.x - me.x), -(holder.z - me.z));
    else if (wx || wz) this.wantYaw = Math.atan2(-wx, -wz);
    const m = T.turnSpeed * (this.blur ? JAM.botTurn : 1) * DT; cmd.yaw = me.yaw + Math.max(-m, Math.min(m, wrap(this.wantYaw - me.yaw) * 0.25));
    const s = Math.sin(cmd.yaw), c = Math.cos(cmd.yaw); cmd.mx = wx * c - wz * s; cmd.mz = -wx * s - wz * c;
    return cmd;
  }

  /** 目前公開的局面:倒數(貓咪模式為回合最後幾秒)與不能拍的人 */
  private view(): { left: number; immune: boolean[] } { const g = this.g, b = g.bombView(), c = g.catView(), t = tagOf(b, c)!; return { left: b ? b.left : c!.left <= BOMB.revealSeconds ? c!.left : -1, immune: g.players.map((p) => t.safe(p.id)) }; }
  /** 最近的追兵 */
  private threat(me: Player): Player | null { let best: Player | null = null, bd = Infinity; for (const p of this.g.players) if (p !== me && p.alive && (p.bomb || p.cat)) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; best = p; } } return best; }

  /** 追人:挑最好追的人,沿路線接近;倒數公開後越來越急 */
  private chase(me: Player, left: number, immune: boolean[]): void {
    const g = this.g, T = this.t, urge = left >= 0 ? 1 - left / BOMB.revealSeconds : 0;
    if (this.planT <= 0 || !g.players[this.target]?.alive || (me.cat && g.players[this.target].cat)) {
      this.planT = (1.6 - urge) * (0.7 + g.rand() * 0.6); let bs = Infinity; const old = this.target; this.target = -1;
      for (const q of g.players) {
        if (q === me || !q.alive || (me.cat ? q.cat : !q.connected)) continue;
        // 貓群分頭包抄,不要全部追同一個
        let mate = 0; if (me.cat) for (const o of g.players) if (o !== me && o.cat && o.alive && g.botTarget(o.id) === q.id) mate = 4;
        const s = this.seen(q), d = Math.hypot(s.x - me.x, s.z - me.z), v = mate + d + Math.abs(s.y - me.y) * 2 + (lineClear(g.arena, me.x, me.y + 1, me.z, s.x, s.y + 1, s.z) ? 0 : 3) + (immune[q.id] ? 6 : 0) + (q.id === old ? -2 : 0) + g.rand() * (4 - urge * 3);
        if (v < bs) { bs = v; this.target = q.id; }
      }
      if (g.rand() < T.blunder * (1 - urge) * 0.5) this.pauseT = 0.15 + g.rand() * 0.3 * (1.3 - T.chase);
    }
    const q = g.players[this.target]; if (!q) { this.wander(me, 6); return; }
    const s = this.seen(q), d = Math.hypot(s.x - me.x, s.z - me.z);
    // 追到最後看見的地方卻沒人:四處找
    if (d < 1.2 && Math.hypot(q.x - me.x, q.z - me.z) > this.sight) { this.mem.delete(q.id); this.planT = 0.9; this.direct = false; this.wander(me, 6); return; }
    const lead = Math.min(0.6, d / 14) * T.chase;
    this.goal = s; this.direct = d < 6 && Math.abs(s.y - me.y) < 0.3 && walkClear(g.arena, me.x, me.y + 0.35, me.z, s.x, s.y + 0.35, s.z, BAL.playerRadius - 0.02);
    // 看得到就抄對方前面,看不到就沿路線繞過去
    this.way = this.direct ? { x: s.x + q.vx * lead, y: s.y, z: s.z + q.vz * lead } : this.nav.next(me, s, 4);
  }

  /** 沒有炸彈:離持有者遠一點、躲到障礙後面,而且彼此走不同的路 */
  private flee(me: Player, holder: Player | null): void {
    const g = this.g, T = this.t, reached = Math.hypot(this.goal.x - me.x, this.goal.z - me.z) < 1; this.direct = false;
    if (holder && g.rand() < 0.12) this.glanceT = 0.35;
    if (!holder || Math.hypot(holder.x - me.x, holder.z - me.z) > Math.min(13, Math.max(this.sight, this.sight < 99 ? JAM.botHear : 0))) { if (this.planT <= 0 || reached || !this.way) { this.wander(me, 7); this.planT = 1.5 + g.rand() * 2; } this.way = this.nav.next(me, this.goal, 4); return; }
    const h = this.seen(holder), hx = h.x - me.x, hz = h.z - me.z, hd = Math.hypot(hx, hz) || 1, cut = Math.hypot(this.goal.x - h.x, this.goal.z - h.z) < 4;
    if (this.planT <= 0 || reached || cut || !this.way) {
      this.planT = 0.7 + g.rand() * 0.8;
      if (g.rand() < T.blunder) { this.wander(me, 5); this.way = this.nav.next(me, this.goal, 4); return; } // 偶爾慌張跑錯
      let best = this.goal, bs = -Infinity;
      for (let i = 0; i < 16; i++) {
        const a = this.bias + (i / 16) * 6.283 + g.rand() * 0.4, r = 4 + g.rand() * 8, n = this.nav.pos(this.nav.cell(me.x + Math.sin(a) * r, me.z + Math.cos(a) * r, me.y)), dx = n.x - me.x, dz = n.z - me.z, l = Math.hypot(dx, dz) || 1;
        let v = Math.min(16, Math.hypot(n.x - h.x, n.z - h.z)) - Math.max(0, (dx * hx + dz * hz) / (l * hd)) * (14 - Math.min(10, hd)) - (l < 2.5 ? 5 : 0) + g.rand() * 2.5;
        if (!lineClear(g.arena, h.x, h.y + 1.2, h.z, n.x, n.y + 1.2, n.z)) v += 2.5;
        // 角落容易被堵住
        v -= Math.max(0, 3.5 - Math.min(n.x - g.arena.x0, g.arena.x1 - n.x)) + Math.max(0, 3.5 - Math.min(n.z - g.arena.z0, g.arena.z1 - n.z));
        for (const q of g.players) if (q.cat && q !== holder && q.alive) v -= Math.max(0, 7 - Math.hypot(n.x - q.x, n.z - q.z)) * 1.6;
        for (const q of g.players) if (q !== me && q !== holder && q.alive) { const o = g.brain(q.id); v -= Math.max(0, 5 - Math.hypot(n.x - q.x, n.z - q.z)) * 0.7; if (o instanceof BombBrain && Math.hypot(o.goal.x - n.x, o.goal.z - n.z) < 4) v -= 4; }
        if (v > bs) { bs = v; best = n; }
      }
      this.goal = best;
    }
    this.way = this.nav.next(me, this.goal, 4);
  }
  private wander(me: Player, r: number): void {
    const g = this.g, a = this.bias + (g.rand() - 0.5) * 4; if (g.rand() < 0.3) this.bias = g.rand() * 6.283;
    this.goal = this.nav.pos(this.nav.cell(Math.max(g.arena.x0 + 2, Math.min(g.arena.x1 - 2, me.x + Math.sin(a) * r)), Math.max(g.arena.z0 + 2, Math.min(g.arena.z1 - 2, me.z + Math.cos(a) * r)), me.y)); this.way = this.nav.next(me, this.goal, 4);
    if (Math.hypot(this.goal.x - me.x, this.goal.z - me.z) < 2) this.bias += 2.1;
  }
}
