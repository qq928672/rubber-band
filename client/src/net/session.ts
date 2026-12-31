import { BAL, BOMB, CAT, BOT_NAMES, DT, MODE_INFO, DEFAULT_RULES, type Ammo, type Difficulty, type MapId, type Mode, type Rules } from '../../../shared/config';
import type { BombView, CatView } from '../../../shared/bomb';
import { buildArena, type Arena } from '../../../shared/arena';
import { bandRadius, launchBand, shotSpread, stepBand, sweepPlayer, type Band, type Hit } from '../../../shared/physics';
import { Game, newBody, stepBody, type Body, type Cmd, type GameEvent, type Item, type Phase, type ResultRow } from '../../../shared/sim';
import { encodeInputs, qAxis, qPitch, qYaw, type SnapPlayer, type Snapshot } from '../../../shared/protocol';

/** 畫面使用的玩家狀態(player view) */
export interface PV extends SnapPlayer { name: string; bot: boolean }
export interface Frame { tick: number; phase: Phase; time: number; countdown: number; players: PV[]; items: Item[]; /** 只有炸彈傳遞模式才有 */ bomb: BombView | null; /** 只有貓咪感染模式才有 */ cat: CatView | null }
export interface Look { mx: number; mz: number; yaw: number; pitch: number; btn: number }
export interface VisBand extends Band { rx: number; ry: number; rz: number; kick: number; hidden: boolean; seq: number; behind: number; acc: number; confirmed: boolean; wait: number }
export interface BandHooks { bounce?: (b: VisBand, h: Hit, dead: boolean) => void; spent?: (b: VisBand) => void; touch?: (b: VisBand, p: PV) => void; launch?: (b: VisBand) => void }

/** 客戶端用與伺服器相同的物理函式重播橡皮筋,伺服器只需送出生成與命中事件。 */
export class BandTracker {
  readonly list: VisBand[] = [];
  hooks: BandHooks = {};
  private arena: Arena;
  constructor(arena: Arena) { this.arena = arena; }

  private make(b: Band, seq: number, behind: number, confirmed: boolean): VisBand {
    const v: VisBand = { ...b, rx: b.x, ry: b.y, rz: b.z, kick: 0, hidden: false, seq, behind, acc: 0, confirmed, wait: 0 };
    this.list.push(v); this.hooks.launch?.(v); return v;
  }
  predict(b: Band, seq: number): void { this.make(b, seq, 0, false); }
  /** 回傳 true 表示是已預測過的自己射擊 */
  shot(e: Extract<GameEvent, { e: 'shot' }>, mine: boolean, behind: number): boolean {
    if (mine) {
      const p = this.list.find((b) => !b.confirmed && b.seq === e.seq);
      if (p) { p.id = e.id; p.confirmed = true; return true; }
    }
    this.make({ id: e.id, owner: e.o, x: e.p[0], y: e.p[1], z: e.p[2], vx: e.v[0], vy: e.v[1], vz: e.v[2], charge: e.c, bounces: 0, age: 0, kind: e.k }, -1, behind, true);
    return false;
  }
  remove(id: number): void { const i = this.list.findIndex((b) => b.id === id && b.confirmed); if (i >= 0) this.list.splice(i, 1); }
  clear(): void { this.list.length = 0; }

  update(dt: number, players: PV[]): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      // 遠端橡皮筋先落後、再於 0.2 秒內追上伺服器現在時間,畫面不會憑空跳出
      const extra = Math.min(b.behind, b.behind * dt * 7 + dt * 0.12 * (b.behind > 0 ? 1 : 0)); b.behind -= extra;
      b.acc += dt + extra; b.kick += dt;
      let end = null as ReturnType<typeof stepBand>;
      while (b.acc >= DT && !end) {
        b.acc -= DT;
        const n = b.bounces;
        end = stepBand(b, DT, this.arena, b.hidden ? undefined : (x, y, z, dx, dy, dz) => {
          for (const p of players) {
            if (p.id === b.owner || !p.alive || p.falling || p.inv || p.dodging) continue;
            if (sweepPlayer(x, y, z, dx, dy, dz, p.x, p.y, p.z, BAL.playerHitRadius * 0.8, BAL.playerHeight, bandRadius(b.kind)) >= 0) { b.hidden = true; this.hooks.touch?.(b, p); break; }
          }
          return false;
        }, (h) => { if (!b.hidden) this.hooks.bounce?.(b, h, b.bounces === n); b.kick = 0; });
      }
      if (!b.confirmed && (b.wait += dt) > 1.2) end = 'out';
      if (end) { if (end !== 'out' && !b.hidden) this.hooks.spent?.(b); this.list.splice(i, 1); continue; }
      b.rx = b.x + b.vx * b.acc; b.ry = b.y + b.vy * b.acc; b.rz = b.z + b.vz * b.acc;
    }
  }
}

export interface Session {
  readonly mode: Mode; readonly arena: Arena; readonly names: string[]; readonly bots: boolean[]; readonly me: number;
  readonly frame: Frame; readonly bands: BandTracker; readonly rules: Rules;
  /** 推進時間;回傳本次應呈現的事件 */
  update(dt: number, look: Look): GameEvent[];
  results(): ResultRow[] | null;
  /** 自己的冷卻資訊(HUD 用) */
  readonly self: SelfState;
}
export interface SelfState { dodgeCd: number; charging: boolean; charge: number; fireCd: number; fast: number; slow: number; shield: number; ghost: number; ammo: Ammo; ammoN: number; stun: number; bomb: boolean; cat: boolean; boost: number }
const newSelf = (): SelfState => ({ dodgeCd: 0, charging: false, charge: 0, fireCd: 0, fast: 0, slow: 0, shield: 0, ghost: 0, ammo: 0, ammoN: 0, stun: 0, bomb: false, cat: false, boost: 1 });
function setSelf(s: SelfState, b: Body): void { s.dodgeCd = b.dodgeCd; s.charging = b.charging; s.charge = b.charge / BAL.maxChargeSeconds; s.fireCd = b.fireCd; s.fast = b.fast; s.slow = b.slow; s.shield = b.shield; s.ghost = b.ghost; s.ammo = b.ammo; s.ammoN = b.ammoN; s.stun = b.stun; s.bomb = b.bomb; s.cat = b.cat; s.boost = b.boost; }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function pvOf(g: Game, i: number): PV {
  const p = g.players[i];
  return { id: p.id, name: p.name, bot: p.bot, alive: p.alive, charging: p.charging, dodging: p.dodgeT > 0, inv: p.inv > 0, falling: p.falling, connected: p.connected, protect: p.protect, x: p.x, y: p.y, z: p.z, vx: p.vx + p.kx, vz: p.vz + p.kz, yaw: p.yaw, pitch: p.pitch, charge: p.charge / BAL.maxChargeSeconds, hp: p.hp, score: p.score, kos: p.kos, damage: p.damage, respawn: Math.max(0, p.respawnT), shield: p.shield > 0, fast: p.fast > 0, slow: p.slow > 0, ghost: p.ghost > 0, ammo: p.ammo };
}

/** 單人模式:在本機直接執行與伺服器相同的 Game。 */
export class LocalSession implements Session {
  readonly mode: Mode; readonly arena: Arena; readonly names: string[]; readonly bots: boolean[]; readonly me: number;
  readonly bands: BandTracker; readonly game: Game; frame: Frame; readonly rules: Rules;
  readonly self = newSelf();
  private acc = 0; private seq = 0; private prev: PV[]; private cur: PV[];

  constructor(name: string, difficulty: Difficulty, demo = false, rules: Rules = DEFAULT_RULES, map: MapId = 'desk') {
    this.mode = 'solo'; this.me = demo ? -1 : 0;
    const seats = demo ? BOT_NAMES.map((n) => ({ name: n, bot: true, difficulty: 'normal' as Difficulty })) : [{ name, bot: false }, ...BOT_NAMES.slice(0, 3).map((n) => ({ name: n, bot: true, difficulty }))];
    this.game = new Game('solo', seats, Math.random, rules, undefined, map); this.rules = this.game.rules; this.arena = this.game.arena;
    this.names = seats.map((s) => s.name); this.bots = seats.map((s) => s.bot); this.bands = new BandTracker(this.arena);
    this.cur = seats.map((_, i) => pvOf(this.game, i)); this.prev = this.cur; this.frame = this.mix(0, null);
  }
  private mix(a: number, look: Look | null): Frame {
    const g = this.game;
    const players = this.cur.map((c, i) => {
      const p = this.prev[i], jump = Math.hypot(c.x - p.x, c.z - p.z) > 2, o = { ...c };
      if (!jump) { o.x = lerp(p.x, c.x, a); o.y = lerp(p.y, c.y, a); o.z = lerp(p.z, c.z, a); o.yaw = p.yaw + wrap(c.yaw - p.yaw) * a; o.pitch = lerp(p.pitch, c.pitch, a); o.charge = c.charging ? Math.min(1, c.charge + (a * DT) / BAL.maxChargeSeconds) : 0; }
      if (look && i === this.me && c.alive && !c.falling) { o.yaw = look.yaw; o.pitch = look.pitch; }
      return o;
    });
    return { tick: g.tick, phase: g.phase, time: g.time, countdown: Math.max(0, g.countdown), players, items: g.items, bomb: g.bombView(), cat: g.catView() };
  }
  update(dt: number, look: Look): GameEvent[] {
    const ev: GameEvent[] = [];
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= DT) {
      this.acc -= DT;
      if (this.me >= 0) this.game.push(this.me, { ...look, seq: ++this.seq });
      this.prev = this.cur; this.game.step(); this.cur = this.game.players.map((_, i) => pvOf(this.game, i));
      for (const e of this.game.drain()) { ev.push(e); if (e.e === 'shot') this.bands.shot(e, false, 0); if (e.e === 'hit' || e.e === 'block') this.bands.remove(e.id); if (e.e === 'phase' && e.s === 'over') this.bands.clear(); }
    }
    this.frame = this.mix(this.acc / DT, look);
    this.bands.update(Math.min(dt, 0.1), this.frame.players);
    const p = this.game.players[this.me];
    if (p) setSelf(this.self, p);
    return ev;
  }
  results(): ResultRow[] | null { return this.game.phase === 'over' ? this.game.results() : null; }
}

/** 伺服器時間估計:追蹤最早抵達的快照,抖動越大緩衝越多。 */
export class Clock {
  private off = NaN; private jit = 0;
  onTick(tick: number, now: number): void {
    const o = tick - now * 0.06;
    if (Number.isNaN(this.off) || Math.abs(o - this.off) > 45) { this.off = o; return; }
    const d = o - this.off; this.jit += (Math.abs(d) - this.jit) * 0.06; this.off += d * (d > 0 ? 0.25 : 0.03);
  }
  get ready(): boolean { return !Number.isNaN(this.off); }
  /** 快照抵達時間的抖動(毫秒) */
  get jitter(): number { return this.jit / 0.06; }
  now(t: number): number { return t * 0.06 + this.off; }
  /** 插值緩衝(tick):約 83~250ms */
  get delay(): number { return Math.max(5, Math.min(15, 4 + this.jit * 2.6)); }
}

/** 快照插值:播放端與觀戰端共用 */
export class SnapBuffer {
  readonly list: Snapshot[] = [];
  push(s: Snapshot): void { const l = this.list; if (l.length && s.tick <= l[l.length - 1].tick) return; l.push(s); if (l.length > 90) l.shift(); }
  sample(t: number, names: string[], bots: boolean[]): Frame | null {
    const l = this.list; if (!l.length) return null;
    let i = l.length - 1; while (i > 0 && l[i].tick > t) i--;
    const a = l[i], b = l[Math.min(i + 1, l.length - 1)], k = b === a ? 0 : Math.max(0, Math.min(1, (t - a.tick) / (b.tick - a.tick)));
    // 封包晚到時短暫外插,最多 6 tick
    const ex = b === a ? Math.max(0, Math.min(6, t - a.tick)) * DT : 0;
    const players = a.players.map((p, j): PV => {
      const q = b.players[j] ?? p, jump = Math.hypot(q.x - p.x, q.z - p.z) > 3 || p.alive !== q.alive, r = jump ? p : q, s = k > 0.5 ? q : p;
      const o: PV = { ...s, name: names[j] ?? '', bot: !!bots[j], x: lerp(p.x, r.x, k), y: lerp(p.y, r.y, k), z: lerp(p.z, r.z, k), vx: lerp(p.vx, r.vx, k), vz: lerp(p.vz, r.vz, k), yaw: p.yaw + wrap(r.yaw - p.yaw) * k, pitch: lerp(p.pitch, r.pitch, k), charge: r.charge >= p.charge ? lerp(p.charge, r.charge, k) : r.charge };
      if (jump) { o.alive = p.alive; o.x = p.x; o.y = p.y; o.z = p.z; }
      if (ex && p.alive) { o.x += p.vx * ex; o.z += p.vz * ex; }
      return o;
    });
    return { tick: t, phase: a.phase, time: lerp(a.time, b.time, k), countdown: lerp(a.countdown, b.countdown, k), players, items: a.items, bomb: a.bomb, cat: a.cat };
  }
}

/** 還沒出局的玩家 */
export const living = (f: Frame): PV[] => f.players.filter((p) => p.alive || p.respawn > 0);

export interface NetLink { sendInput(b: ArrayBuffer): void }

/** 連線模式:本機預測 + 伺服器校正 + 遠端插值。me = -1 時為純觀戰。 */
export class NetSession implements Session {
  /** 操作序號跨局連續遞增、永不歸零:上一局還在路上的封包晚到新局時,才不會讓新操作被伺服器當成過期而整局不能動 */
  private static last = 0;
  readonly mode: Mode; readonly arena: Arena; readonly names: string[]; readonly bots: boolean[]; readonly me: number;
  readonly bands: BandTracker; frame: Frame; readonly rules: Rules;
  readonly self = newSelf();
  readonly clock = new Clock(); readonly buf = new SnapBuffer();
  private link: NetLink | null;
  private body: Body = newBody(); private prevX = 0; private prevY = 0; private prevZ = 0; private hasBody = false;
  private pending: Cmd[] = []; private out: Cmd[] = []; private acc = 0;
  private ex = 0; private ey = 0; private ez = 0;
  /** 遠端畫面的播放時間:平滑追趕目標,最多快 25%、慢 15%,不會倒退或突然跳動 */
  private play = NaN; private playAt = 0;
  private advance(now: number): number {
    const want = this.clock.now(now) - this.clock.delay - this.extraDelay, step = (now - this.playAt) * 0.06; this.playAt = now;
    if (Number.isNaN(this.play) || Math.abs(want - this.play - step) > 24) return (this.play = want);
    const err = want - this.play - step; this.play += step + Math.max(-0.15 * step, Math.min(0.25 * step, err * Math.min(1, step * 0.06))); return this.play;
  }
  private wait: { k: number; e: GameEvent }[] = []; private urgent: GameEvent[] = [];
  private last: Snapshot | null = null; private extraDelay: number;
  /** 實測的伺服器步數與快照頻率(每秒),供監控資訊顯示 */
  readonly rate = { tick: 0, snaps: 0 }; private rateT = 0; private rateK = 0; private rateN = 0; private lastBtn = 0;
  /** 一行監控資訊 */
  info(ping: number): string { return `Ping ${Math.round(ping)} ms  抖動 ${this.clock.jitter.toFixed(0)} ms  伺服器 ${Math.round(this.rate.tick)} Hz  快照 ${Math.round(this.rate.snaps)}/s`; }
  /** 量測用:校正誤差(公尺) */
  stats = { corrections: 0, maxErr: 0, sumErr: 0, n: 0, snaps: 0 };

  constructor(mode: Mode, names: string[], bots: boolean[], me: number, link: NetLink | null, extraDelay = 0, rules: Rules = DEFAULT_RULES, map: MapId = 'desk') {
    this.rules = rules;
    this.mode = mode; this.arena = buildArena(mode, map); this.names = names; this.bots = bots; this.me = me; this.link = link; this.extraDelay = extraDelay; this.bands = new BandTracker(this.arena);
    const players = this.arena.spawns.slice(0, names.length || MODE_INFO[mode].seats).map((s, id): PV => ({ id, name: names[id], bot: bots[id], alive: true, charging: false, dodging: false, inv: false, falling: false, connected: true, protect: false, x: s.x, y: 0, z: s.z, vx: 0, vz: 0, yaw: s.yaw, pitch: 0, charge: 0, hp: 100, score: 0, kos: 0, damage: 0, respawn: 0, shield: false, fast: false, slow: false, ghost: false, ammo: 0 }));
    this.frame = { tick: 0, phase: 'countdown', time: 0, countdown: BAL.countdownSeconds, players, items: [], bomb: rules === 'bomb' ? { jam: null, holder: -1, left: -1, boom: false, lives: players.map(() => BOMB.lives), immune: players.map(() => false) } : null, cat: rules === 'cat' ? { cats: players.map(() => false), round: 1, rounds: CAT.rounds[mode], stage: 'gap', left: 0 } : null };
    if (me >= 0) Object.assign(this.body, { x: this.arena.spawns[me].x, z: this.arena.spawns[me].z, yaw: this.arena.spawns[me].yaw });
  }

  /** 重新連線:丟掉未確認的操作,等伺服器狀態 */
  resume(): void { this.pending.length = 0; this.out.length = 0; this.hasBody = false; }

  onSnapshot(s: Snapshot, now: number): void {
    if (now - this.rateT > 1500) { const w = (now - this.rateT) / 1000; if (this.rateT && w < 4) { this.rate.tick = (s.tick - this.rateK) / w; this.rate.snaps = (this.stats.snaps - this.rateN) / w; } this.rateT = now; this.rateK = s.tick; this.rateN = this.stats.snaps; }
    this.clock.onTick(s.tick, now); this.buf.push(s); this.last = s; this.stats.snaps++;
    if (!s.self || this.me < 0) return;
    const old = this.body, b = s.self.body;
    while (this.pending.length && this.pending[0].seq <= s.self.seq) this.pending.shift();
    const frozen = s.phase === 'countdown' || s.phase === 'over';
    for (const c of this.pending) stepBody(b, c, this.arena, s.phase === 'bell' && this.rules === 'timed', frozen);
    if (this.hasBody) {
      const dx = old.x - b.x, dz = old.z - b.z, d = Math.hypot(dx, dz);
      // 換回合、換座位的瞬間移動不是預測誤差,不列入統計
      if (d < 3) { this.stats.n++; this.stats.sumErr += d; this.stats.maxErr = Math.max(this.stats.maxErr, d); if (d > 0.02) this.stats.corrections++; }
      if (d < 3) { this.ex += dx; this.ez += dz; this.ey += old.y - b.y; } else { this.ex = this.ey = this.ez = 0; }
      this.prevX += b.x - old.x; this.prevY += b.y - old.y; this.prevZ += b.z - old.z;
    } else { this.prevX = b.x; this.prevY = b.y; this.prevZ = b.z; }
    this.body = b; this.hasBody = true;
  }

  onEvents(k: number, ev: GameEvent[], now: number): void {
    for (const e of ev) {
      if (e.e === 'shot') {
        const behind = this.clock.ready ? Math.max(0, Math.min(0.3, (this.clock.now(now) - k) * DT)) : 0;
        if (this.me < 0) { this.wait.push({ k, e }); continue; }
        if (this.bands.shot(e, e.o === this.me, behind)) continue;
        this.urgent.push(e); continue;
      }
      if (e.e === 'slap' && e.v === this.me) continue; // 自己的拍擊已在本機先呈現
      // 與自己有關的事件立即呈現,其他人的等到插值時間再播
      const mine = this.me >= 0 && ((e.e === 'hit' && (e.f === this.me || e.t === this.me)) || (e.e === 'ko' && (e.k === this.me || e.v === this.me)) || ('v' in e && e.v === this.me) || e.e === 'pass' || e.e === 'give' || e.e === 'boom' || e.e === 'defuse' || e.e === 'jam' || e.e === 'phase' || e.e === 'take' || e.e === 'round' || e.e === 'turn' || e.e === 'safe' || e.e === 'drop' || e.e === 'block');
      if ((e.e === 'hit' || e.e === 'block') && this.me >= 0) this.bands.remove(e.id);
      if (mine) this.urgent.push(e); else this.wait.push({ k, e });
    }
  }

  update(dt: number, look: Look): GameEvent[] {
    dt = Math.min(dt, 0.25);
    const now = performance.now(), ev = this.urgent; this.urgent = [];
    const s = this.last;
    if (this.me >= 0 && s && this.hasBody) {
      this.acc += dt;
      const frozen = s.phase === 'countdown' || s.phase === 'over';
      while (this.acc >= DT) {
        this.acc -= DT;
        const c: Cmd = { seq: ++NetSession.last, mx: qAxis(look.mx), mz: qAxis(look.mz), yaw: qYaw(look.yaw), pitch: qPitch(look.pitch), btn: look.btn };
        this.prevX = this.body.x; this.prevY = this.body.y; this.prevZ = this.body.z;
        const o = stepBody(this.body, c, this.arena, s.phase === 'bell' && this.rules === 'timed', frozen);
        if (o.slap) ev.push({ e: 'slap', v: this.me });
        if (o.fired >= 0) {
          const kind = o.kind, fired = o.fired;
          shotSpread(kind).forEach((a, i) => {
            const b = launchBand(this.arena, -c.seq, this.me, this.body.x, this.body.y, this.body.z, this.body.yaw + a, this.body.pitch, fired, kind);
            this.bands.predict(b, c.seq);
            ev.push({ e: 'shot', id: b.id, o: this.me, seq: c.seq, p: [b.x, b.y, b.z], v: [b.vx, b.vy, b.vz], c: b.charge, k: kind, i });
          });
        }
        this.pending.push(c); this.out.push(c);
        if (this.pending.length > 120) this.pending.shift();
        // 按下或放開按鍵那一刻立刻送出,不等湊滿兩筆
        if (this.out.length >= 2 || c.btn !== this.lastBtn) { this.lastBtn = c.btn; this.link?.sendInput(encodeInputs(this.out.slice(-10), Number.isNaN(this.play) ? this.clock.delay : Math.max(0, this.clock.now(now) - this.play), Number.isNaN(this.play) ? -1 : this.play)); this.out.length = 0; }
      }
      const k = Math.exp(-14 * dt); this.ex *= k; this.ey *= k; this.ez *= k;
      setSelf(this.self, this.body);
    }
    if (this.clock.ready) {
      const t = this.advance(now), f = this.buf.sample(t, this.names, this.bots);
      if (f) {
        this.frame = f;
        while (this.wait.length && this.wait[0].k <= t) {
          const { e } = this.wait.shift()!; ev.push(e);
          if (this.me < 0) { if (e.e === 'shot') this.bands.shot(e, false, 0); if (e.e === 'hit' || e.e === 'block') this.bands.remove(e.id); }
        }
        const l = this.last!;
        // 計分、時間用最新值,避免 HUD 延遲
        if (this.me >= 0) { f.time = l.time; f.phase = l.phase; f.countdown = l.countdown; f.items = l.items; f.bomb = l.bomb; f.cat = l.cat; f.players.forEach((p, i) => { const q = l.players[i]; p.score = q.score; p.kos = q.kos; p.damage = q.damage; }); }
        const p = f.players[this.me];
        if (p && this.hasBody) {
          const b = this.body, a = this.acc / DT, q = l.players[this.me];
          p.x = lerp(this.prevX, b.x, a) + this.ex; p.y = lerp(this.prevY, b.y, a) + this.ey; p.z = lerp(this.prevZ, b.z, a) + this.ez;
          p.vx = b.vx + b.kx; p.vz = b.vz + b.kz; p.alive = b.alive; p.falling = b.falling; p.charging = b.charging; p.charge = this.self.charge; p.dodging = b.dodgeT > 0; p.inv = b.inv > 0; p.hp = q.hp; p.shield = b.shield > 0; p.fast = b.fast > 0; p.slow = b.slow > 0; p.ghost = b.ghost > 0; p.ammo = b.ammo; p.protect = q.protect; p.respawn = q.respawn;
          if (b.alive && !b.falling) { p.yaw = look.yaw; p.pitch = look.pitch; }
        }
      }
    }
    if (this.frame.phase === 'over') this.bands.clear();
    this.bands.update(dt, this.frame.players);
    return ev;
  }
  results(): ResultRow[] | null { return null; }
}
