import { BAL, BATH, BOMB, CAT, HIST, JAM, rushScale, BOT_NAMES, DEFAULT_RULES, DT, ITEMS, ITEM_KINDS, TICK_RATE, type Ammo, type Difficulty, type ItemEffect, type JamKind, type ItemKind, type MapId, type Mode, type Rules } from './config';
import { buildArena, type Arena } from './arena';
import { bandDamage, bandRadius, groundAt, launchBand, pushOut, shotSpread, stepBand, sweepPlayer, lineClear, inSink, overWater, type Band } from './physics';
import { BotBrain, navFor } from './ai';
import { reach, type BombView, type CatView, type Jam } from './bomb';
import { BombBrain } from './bombAi';

export const BTN_FIRE = 1;
export const BTN_DODGE = 2;

export interface Cmd { seq: number; mx: number; mz: number; yaw: number; pitch: number; btn: number }

/** 可被客戶端預測的個人狀態 */
export interface Body {
  x: number; y: number; z: number;
  vx: number; vz: number;
  kx: number; kz: number; vy: number;
  yaw: number; pitch: number;
  charge: number; charging: boolean;
  fireCd: number; dodgeCd: number; dodgeT: number; ddx: number; ddz: number;
  inv: number;
  /** 道具效果剩餘秒數 */
  fast: number; slow: number; shield: number; ghost: number;
  /** 特殊橡皮筋種類與剩餘發數 */
  ammo: Ammo; ammoN: number;
  alive: boolean; falling: boolean;
  btn: number;
  /** 炸彈傳遞:此模式的操作(射擊鍵改為拍擊)、正持有炸彈、被炸暈的剩餘秒數 */
  tag: boolean; bomb: boolean; stun: number;
  /** 貓咪感染:戴著頭套,可以拍人 */
  cat: boolean;
  /** 追人時的移動倍率:目前值,以及由伺服器決定、要平滑靠近的目標值 */
  boost: number; rush: number;
}
/** air = 距離落地的秒數,0 = 已落地可拾取 */
export interface Item { id: number; k: ItemKind; x: number; y: number; z: number; air: number }

export interface Player extends Body {
  id: number; name: string; bot: boolean; connected: boolean;
  hp: number; score: number; kos: number; deaths: number; damage: number; shots: number; hits: number; streak: number;
  respawnT: number; protect: boolean;
  lastHitBy: number; lastHitTick: number;
  queue: Cmd[]; credits: number; starve: number; lastSeq: number;
  /** 射擊者畫面落後伺服器的 tick 數(延遲補償用) */
  viewLag: number;
  /** 玩家送出最近一筆操作時,畫面正播到哪個 tick(-1 = 未知,改用 viewLag)。伺服器據此算出含網路來回的真正落後量 */
  view: number;
  hx: Float32Array; hy: Float32Array; hz: Float32Array;
  /** 剩餘命數、出局 tick(-1 = 仍在場)、離線秒數 */
  lives: number; out: number; gone: number;
  /** 炸彈傳遞:剛傳出去的免疫秒數、這次拍擊還剩多久有效 */
  immune: number; slapT: number;
  /** 貓咪感染:累計沒被抓到的秒數 */
  safe: number;
}

export type GameEvent =
  | { e: 'shot'; id: number; o: number; seq: number; p: [number, number, number]; v: [number, number, number]; c: number; k: Ammo; i: number }
  | { e: 'hit'; id: number; f: number; t: number; d: number; hp: number; p: [number, number, number]; k: [number, number]; c: number; b: number }
  | { e: 'ko'; v: number; k: number; pts: number; fall: boolean; st: number; b: number; c: number; p: [number, number, number]; d: [number, number] }
  | { e: 'spawn'; v: number; x: number; z: number; yaw: number }
  | { e: 'dodge'; v: number; d: [number, number] }
  | { e: 'evade'; v: number; o: number }
  /** 空投出現,開始降落 */
  | { e: 'drop'; k: ItemKind; p: [number, number, number] }
  /** 吃到道具:k 外觀、g 實際效果、o 互換對象 */
  | { e: 'take'; v: number; k: ItemKind; g: ItemEffect; o: number; p: [number, number, number] }
  /** 橡皮筋被護貝膜擋下 */
  | { e: 'block'; id: number; v: number; p: [number, number, number] }
  | { e: 'fall'; v: number }
  | { e: 'lead'; v: number }
  /** 炸彈:抽到、揮手拍擊、f 傳給 v、爆炸(l 剩餘生命、d 炸飛方向)、收回 */
  | { e: 'give'; v: number }
  | { e: 'slap'; v: number }
  | { e: 'pass'; f: number; v: number; p: [number, number, number] }
  | { e: 'boom'; v: number; l: number; p: [number, number, number]; d: [number, number] }
  | { e: 'defuse'; v: number }
  /** 干擾事件開始:v = 被潑墨水的人,煙霧為 -1 */
  | { e: 'jam'; k: JamKind; v: number }
  /** 貓咪感染:新回合(n 第幾回合、v 第一隻貓)、v 被 f 抓到而變成貓、回合結束(w 撐過的人) */
  | { e: 'round'; n: number; v: number }
  | { e: 'turn'; v: number; f: number; p: [number, number, number] }
  | { e: 'safe'; w: number[] }
  | { e: 'phase'; s: Phase };
export type Phase = 'countdown' | 'play' | 'bell' | 'over';

export interface Seat { name: string; bot: boolean; difficulty?: Difficulty }
export interface ResultRow { id: number; name: string; bot: boolean; score: number; kos: number; deaths: number; damage: number; shots: number; hits: number; rank: number; time: number; lives: number }

const r2 = (v: number) => Math.round(v * 100) / 100;

export function newBody(): Body {
  return { x: 0, y: 0, z: 0, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, yaw: 0, pitch: 0, charge: 0, charging: false, fireCd: 0, dodgeCd: 0, dodgeT: 0, ddx: 0, ddz: 0, inv: 0, fast: 0, slow: 0, shield: 0, ghost: 0, ammo: 0, ammoN: 0, alive: true, falling: false, btn: 0, tag: false, bomb: false, stun: 0, cat: false, boost: 1, rush: 1 };
}

export interface StepOut { fired: number; kind: Ammo; dodged: boolean; fell: boolean; slap: boolean }
const out: StepOut = { fired: -1, kind: 0, dodged: false, fell: false, slap: false };

/** 單一玩家的一個 tick。伺服器權威運算與客戶端預測共用。frozen = 倒數或結束。 */
export function stepBody(p: Body, cmd: Cmd, arena: Arena, bell: boolean, frozen: boolean): StepOut {
  out.fired = -1; out.dodged = false; out.fell = false; out.slap = false;
  if (!frozen) {
    p.fireCd = Math.max(0, p.fireCd - DT); p.stun = Math.max(0, p.stun - DT);
    p.dodgeCd = Math.max(0, p.dodgeCd - DT);
    p.inv = Math.max(0, p.inv - DT);
    p.fast = Math.max(0, p.fast - DT); p.slow = Math.max(0, p.slow - DT); p.shield = Math.max(0, p.shield - DT); p.ghost = Math.max(0, p.ghost - DT);
    p.boost += Math.max(-BOMB.rushRate * DT, Math.min(BOMB.rushRate * DT, p.rush - p.boost));
  }
  const pressed = cmd.btn & ~p.btn;
  p.btn = cmd.btn;
  const act = p.alive && !p.falling && p.stun <= 0;
  if (act) { p.yaw = cmd.yaw; p.pitch = Math.max(-1.35, Math.min(1.35, cmd.pitch)); }

  let mx = cmd.mx, mz = cmd.mz;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  // mz > 0 = 前進;mx > 0 = 右移
  const wx = act && !frozen ? mx * cy - mz * sy : 0, wz = act && !frozen ? -mx * sy - mz * cy : 0;

  if (act && !frozen) {
    // 閃避
    if (pressed & BTN_DODGE && p.dodgeCd <= 0) {
      const l = Math.hypot(wx, wz);
      if (l > 0.2) { p.ddx = wx / l; p.ddz = wz / l; } else { p.ddx = sy; p.ddz = cy; }
      p.dodgeT = BAL.dodgeSeconds; p.dodgeCd = p.cat ? CAT.dodgeCooldown : BAL.dodgeCooldown; p.inv = Math.max(p.inv, BAL.dodgeInvuln);
      out.dodged = true;
    }
    // 蓄力與放開
    if (p.tag) {
      if (pressed & BTN_FIRE && (p.bomb || p.cat) && p.fireCd <= 0) { out.slap = true; p.fireCd = p.cat ? CAT.slapCooldown : BOMB.passCooldown; }
    } else if (cmd.btn & BTN_FIRE) {
      if (!p.charging && p.fireCd <= 0) { p.charging = true; p.charge = 0; }
      else if (p.charging) p.charge = Math.min(BAL.maxChargeSeconds, p.charge + DT);
    } else if (p.charging) {
      out.fired = p.charge / BAL.maxChargeSeconds;
      out.kind = p.ammoN > 0 ? p.ammo : 0;
      if (p.ammoN > 0 && --p.ammoN === 0) p.ammo = 0;
      p.ghost = 0;
      p.charging = false; p.charge = 0;
      p.fireCd = bell ? BAL.bellFireCooldown : BAL.fireCooldown;
    }
  } else { p.charging = false; p.charge = 0; }

  // 水平移動:加減速收斂,停步時有自然滑停
  const speed = BAL.moveSpeed * (p.charging ? BAL.chargeMoveScale : 1) * (p.fast > 0 ? ITEMS.fastScale : 1) * (p.slow > 0 ? ITEMS.slowScale : 1) * p.boost;
  const tx = wx * speed, tz = wz * speed;
  // 泡沫水上加速、煞車、轉向都變鈍
  const slip = p.y < 0.1 && arena.wet.some((w) => (p.x - w.x) ** 2 + (p.z - w.z) ** 2 < w.r * w.r);
  const rate = (wx * wx + wz * wz > 0.01 ? BAL.accel * (slip ? BATH.slipAccel : 1) : BAL.decel * (slip ? BATH.slipDecel : 1)) * DT;
  const ex = tx - p.vx, ez = tz - p.vz, el = Math.hypot(ex, ez);
  if (el <= rate) { p.vx = tx; p.vz = tz; } else { p.vx += (ex / el) * rate; p.vz += (ez / el) * rate; }

  let ux = p.vx, uz = p.vz;
  if (p.dodgeT > 0) {
    const k = BAL.dodgeSpeed * (0.45 + 0.55 * Math.min(1, (p.dodgeT / BAL.dodgeSeconds) * 1.6));
    ux = p.ddx * k; uz = p.ddz * k;
    p.vx = p.ddx * BAL.moveSpeed * 0.6; p.vz = p.ddz * BAL.moveSpeed * 0.6;
    p.dodgeT = Math.max(0, p.dodgeT - DT);
  }
  const knock = Math.hypot(p.kx, p.kz), fx = p.x, fz = p.z;
  p.x += (ux + p.kx) * DT; p.z += (uz + p.kz) * DT;
  const kd = Math.exp(-BAL.knockDecay * DT);
  p.kx *= kd; p.kz *= kd;
  if (knock < 0.05) { p.kx = 0; p.kz = 0; }

  if (p.falling) {
    p.vy -= BAL.gravity * DT; p.y += p.vy * DT;
    // 掉進水槽的人留在水槽裡
    const s = arena.sink; if (s && Math.abs(p.x) < arena.deskX && Math.abs(p.z) < arena.deskZ) { const q = Math.hypot((p.x - s.x) / (s.rx - 0.5), (p.z - s.z) / (s.rz - 0.5)); if (q > 1) { p.x = s.x + (p.x - s.x) / q; p.z = s.z + (p.z - s.z) / q; } }
    return out;
  }
  const flung = knock >= BAL.edgeBreakSpeed && !p.tag;
  pushOut(p, BAL.playerRadius, arena, p.y, !flung);
  if (arena.sink && overWater(arena, p.x, p.z, p.y)) {
    if (flung) { p.falling = true; p.vy = 1.5; p.charging = false; p.charge = 0; p.dodgeT = 0; out.fell = true; return out; }
    // 自己走不會從橋上踩空:沿著橋邊滑,走不動就停在原地
    if (!overWater(arena, p.x, fz, p.y)) p.z = fz; else if (!overWater(arena, fx, p.z, p.y)) p.x = fx; else { p.x = fx; p.z = fz; }
  }
  const lx = arena.deskX, lz = arena.deskZ;
  if (knock < BAL.edgeBreakSpeed || p.tag) {
    // 正常走路與閃避不會失足,只有被重擊才會掉下桌
    const m = 0.3;
    p.x = Math.max(-lx + m, Math.min(lx - m, p.x));
    p.z = Math.max(-lz + m, Math.min(lz - m, p.z));
  } else if (Math.abs(p.x) > lx + 0.1 || Math.abs(p.z) > lz + 0.1) {
    p.falling = true; p.vy = 1.5; p.charging = false; p.charge = 0; p.dodgeT = 0;
    out.fell = true;
    return out;
  }
  // 雙人場地只用半張桌子:從高處越過圍欄時擋回場內,避免走到外面回不來
  const w = BAL.playerRadius + 0.2;
  if (arena.x1 < lx) p.x = Math.max(arena.x0 + w, Math.min(arena.x1 - w, p.x));
  if (arena.z0 > -lz) p.z = Math.max(arena.z0 + w, p.z);
  // 垂直:階梯自動貼合,離開高台則自由落下
  const g = Math.max(0, groundAt(arena, p.x, p.z, p.y));
  if (p.vy === 0 && p.y - g <= BAL.stepUp + 0.02) p.y = g;
  else {
    p.vy -= BAL.gravity * DT; p.y += p.vy * DT;
    if (p.y <= g) { p.y = g; p.vy = 0; }
  }
  return out;
}


export class Game {
  readonly arena: Arena;
  readonly players: Player[] = [];
  bands: Band[] = [];
  tick = 0;
  phase: Phase = 'countdown';
  countdown: number = BAL.countdownSeconds;
  /** 計時制 = 剩餘秒數;存活制 = 已進行秒數 */
  time = 0;
  readonly rules: Rules;
  private endT = -1;
  items: Item[] = [];
  /** 測試可關閉道具,專注驗證基本規則 */
  itemsOn = true;
  private itemT = ITEMS.first; private nextItem = 0;
  leader = -1;
  private bots: (BotBrain | BombBrain | null)[] = [];
  /** 炸彈的真實狀態;fuse 是秘密,對外一律走 bombView() */
  private bomb = { holder: -1, fuse: 0, stage: 'gap' as 'gap' | 'hold' | 'boom', t: BOMB.firstDelay };
  private jam: Jam | null = null; private jamT = 0;
  private evaded = new Map<number, number>();
  private rewind = new Map<number, number>();
  private nextBand = 1;
  private events: GameEvent[] = [];
  readonly mode: Mode;
  readonly rand: () => number;

  constructor(mode: Mode, seats: Seat[], rand: () => number = Math.random, rules: Rules = DEFAULT_RULES, seconds: number = rules === 'bomb' ? BOMB.matchSeconds : rules === 'cat' ? CAT.roundSeconds[mode] : BAL.matchSeconds, map: MapId = 'desk') {
    this.mode = mode; this.rand = rand; this.rules = rules; this.time = rules === 'survival' ? 0 : seconds; if (rules === 'bomb') { this.itemsOn = false; this.jamT = Math.max(JAM.first, JAM.everyMin + rand() * (JAM.everyMax - JAM.everyMin)); }
    if (rules === 'cat') { this.itemsOn = false; this.time = this.catLen = seconds; }
    this.arena = buildArena(mode, map);
    seats.forEach((s, id) => {
      const sp = this.arena.spawns[id];
      this.players.push({
        ...newBody(), x: sp.x, z: sp.z, yaw: sp.yaw,
        id, name: s.name || BOT_NAMES[id], bot: s.bot, connected: true,
        hp: BAL.maxHp, score: 0, kos: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0,
        respawnT: 0, protect: false, lastHitBy: -1, lastHitTick: -9999,
        queue: [], credits: 0, starve: 0, lastSeq: 0, viewLag: 0, view: -1,
        lives: rules === 'bomb' ? BOMB.lives : BAL.lives, out: -1, gone: 0, tag: rules === 'bomb' || rules === 'cat', immune: 0, slapT: 0, safe: 0,
        hx: new Float32Array(HIST).fill(sp.x), hy: new Float32Array(HIST), hz: new Float32Array(HIST).fill(sp.z),
      });
      this.bots.push(!s.bot ? null : rules === 'bomb' || rules === 'cat' ? new BombBrain(this, id, s.difficulty ?? 'normal') : new BotBrain(this, id, s.difficulty ?? 'normal'));
    });
  }

  /** 下課鐘響(射擊加速、得分加倍)只屬於計時制;存活制的 bell 階段代表最後對決 */
  get bell(): boolean { return this.phase === 'bell' && this.rules === 'timed'; }
  get frozen(): boolean { return this.phase === 'countdown' || this.phase === 'over'; }

  /** AI 目前鎖定的目標(真人回傳 -1),供 AI 分散火力 */
  botTarget(id: number): number { return this.bots[id]?.target ?? -1; }

  brain(id: number): BotBrain | BombBrain | null { return this.bots[id]; }

  drain(): GameEvent[] { const e = this.events; this.events = []; return e; }

  /** 收下玩家指令。只接受遞增序號,並限制佇列長度。 */
  push(id: number, cmd: Cmd): void {
    const p = this.players[id];
    if (!p) return;
    const last = p.queue.length ? p.queue[p.queue.length - 1].seq : p.lastSeq;
    if (cmd.seq <= last || p.queue.length > 40) return;
    p.queue.push(cmd);
  }

  step(): void {
    if (this.phase === 'over') return;
    this.tick++;
    if (this.phase === 'countdown') {
      this.countdown -= DT;
      if (this.countdown <= 0) this.setPhase('play');
    } else {
      if (this.rules === 'timed') {
        this.time = Math.max(0, this.time - DT);
        if (this.time < 1e-6) { this.finish(); return; }
        if (this.phase === 'play' && this.time <= BAL.bellSeconds) this.setPhase('bell');
      } else if (this.rules === 'bomb' ? this.bombClock() : this.rules === 'cat' ? this.catClock() : this.survival()) return;
    }

    for (const p of this.players) {
      const brain = this.bots[p.id];
      if (brain) { this.apply(p, brain.think()); continue; }
      // 每 tick 給 1 點額度:網路抖動可追趕,但長期速度不可能超過伺服器時間
      p.credits = Math.min(p.credits + 1, 20);
      const burst = p.queue.length > 5 ? 3 : p.queue.length > 2 ? 2 : 1;
      let n = 0;
      while (p.queue.length && p.credits >= 1 && n < burst) {
        const c = p.queue.shift()!;
        p.credits--; n++; p.lastSeq = c.seq; p.starve = 0;
        this.apply(p, c);
      }
      if (!n && ++p.starve > 15) {
        // 斷線或背景分頁:原地待命,取消蓄力而不誤射
        if (p.charging) { p.charging = false; p.charge = 0; }
        this.apply(p, { seq: p.lastSeq, mx: 0, mz: 0, yaw: p.yaw, pitch: p.pitch, btn: 0 });
        p.credits = 0;
      }
    }
    this.separate();
    const hi = this.tick % HIST;
    for (const p of this.players) { p.hx[hi] = p.x; p.hy[hi] = p.y; p.hz[hi] = p.z; }

    if (!this.frozen && this.rules === 'bomb') this.stepBomb(); if (!this.frozen && this.rules === 'cat') this.stepCat();
    if (!this.frozen) { this.stepBands(); if (this.itemsOn) this.stepItems(); }
    for (const p of this.players) {
      if (p.protect && p.inv <= 0) p.protect = false;
      if (p.alive && p.falling && p.y < (inSink(this.arena, p.x, p.z) ? BATH.sinkOut : -7)) this.knockOut(p, null);
      if (!p.alive && p.out < 0) { p.respawnT -= DT; if (p.respawnT <= 0) this.respawn(p); }
    }
  }

  /** 存活制流程。回傳 true 表示對戰已結束。 */
  private survival(): boolean {
    if (this.endT >= 0) { this.endT -= DT; if (this.endT < 0) { this.finish(); return true; } return false; }
    this.time += DT;
    this.absent();
    const n = this.players.filter((p) => p.out < 0).length;
    if (n <= 1) this.endT = BAL.endSeconds;
    else if (n === 2 && this.players.length > 2 && this.phase === 'play') this.setPhase('bell');
    return false;
  }
  /** 累計離線時間,過久視為出局 */
  private absent(): void {
    for (const p of this.players) {
      if (p.connected || p.out >= 0) { p.gone = 0; continue; }
      p.gone += DT; if (p.gone > BAL.forfeitSeconds) this.forfeit(p.id);
    }
  }

  // ---------- 炸彈傳遞 ----------
  /** 對外公開的炸彈狀態;還沒到最後幾秒時不透露剩餘時間 */
  bombView(): BombView | null {
    if (this.rules !== 'bomb') return null;
    const b = this.bomb;
    return { jam: this.jam, holder: b.holder, left: b.holder >= 0 && b.fuse <= BOMB.revealSeconds ? Math.max(0, b.fuse) : -1, boom: b.stage === 'boom', lives: this.players.map((p) => p.lives), immune: this.players.map((p) => p.immune > 0) };
  }
  /** 整場時間與勝負。回傳 true 表示對戰已結束。 */
  private bombClock(): boolean {
    if (this.endT >= 0) { this.endT -= DT; if (this.endT < 0) { this.finish(); return true; } return false; }
    this.time = Math.max(0, this.time - DT); this.absent();
    // 最後一次爆炸的動畫播完才宣布勝負
    if (this.bomb.stage !== 'boom' && this.players.filter((p) => p.out < 0).length <= 1) { this.setHolder(-1); this.endT = BAL.endSeconds; return false; }
    if (this.time < 1e-6) { this.setHolder(-1); this.finish(); return true; }
    return false;
  }
  /** 唯一能改變持有者的地方,保證同時最多一人持有 */
  private setHolder(id: number): void { this.bomb.holder = id; for (const p of this.players) { p.bomb = p.id === id; if (!p.bomb) { p.slapT = 0; p.rush = 1; } } }
  private stepBomb(): void {
    const b = this.bomb;
    for (const p of this.players) p.immune = Math.max(0, p.immune - DT);
    this.stepJam(); if (this.endT >= 0) return;
    const able = this.players.filter((p) => p.alive && p.gone <= BOMB.offlineSeconds);
    if (b.stage !== 'hold') {
      if ((b.t -= DT) > 0) return;
      if (b.stage === 'boom') { b.stage = 'gap'; b.t = BOMB.gapSeconds; return; }
      if (able.length < 2) return;
      const p = able[Math.floor(this.rand() * able.length)];
      b.fuse = BOMB.fuseMin + this.rand() * (BOMB.fuseMax - BOMB.fuseMin); b.stage = 'hold';
      this.setHolder(p.id); this.events.push({ e: 'give', v: p.id }); return;
    }
    const h = this.players[b.holder];
    // 持有者離開或離線過久、或沒有人可以傳:收回重抽,不扣命也不讓別人平白接到快爆的炸彈
    if (!able.includes(h) || able.length < 2) { this.setHolder(-1); b.stage = 'gap'; b.t = BOMB.gapSeconds; this.events.push({ e: 'defuse', v: h.id }); return; }
    // 先判定拍擊再扣引信:最後一刻拍到就算傳出去
    if (h.slapT > 0) { h.slapT -= DT; const q = this.slapTarget(h); if (q) this.passBomb(h, q); }
    b.fuse -= DT; const v = this.players[b.holder]; v.rush = rushScale(b.fuse <= BOMB.revealSeconds ? b.fuse : -1);
    if (b.fuse <= 0) this.explode(this.players[b.holder]);
  }
  /** 干擾事件:同時最多一種;爆炸動畫與結算期間不觸發新的。完全不碰炸彈倒數與傳遞判定。 */
  private stepJam(): void {
    const j = this.jam;
    if (j) { j.left -= DT; if (j.left <= 0 || this.endT >= 0 || (j.target >= 0 && !this.players[j.target].alive)) this.jam = null; }
    if (this.endT >= 0 || (this.jamT -= DT) > 0 || this.jam || this.bomb.stage !== 'hold') return;
    this.startJam(this.rand() < JAM.inkChance ? 'ink' : 'fog');
  }
  /** 開始一次干擾(開發測試也走這裡)。墨水的對象與是否持有炸彈無關。 */
  startJam(kind: JamKind, target = -1): void {
    const on = this.players.filter((p) => p.alive); if (this.rules !== 'bomb' || !on.length) return;
    const ink = kind === 'ink', total = ink ? JAM.inkMin + this.rand() * (JAM.inkMax - JAM.inkMin) : JAM.fogMin + this.rand() * (JAM.fogMax - JAM.fogMin), v = !ink ? -1 : target >= 0 ? target : on[Math.floor(this.rand() * on.length)].id;
    this.jam = { kind, target: v, left: total, total, seed: Math.floor(this.rand() * 65536) }; this.jamT = JAM.everyMin + this.rand() * (JAM.everyMax - JAM.everyMin);
    this.events.push({ e: 'jam', k: kind, v });
  }
  /** 依持有者當時看到的畫面判定拍到誰;一次最多一人 */
  private slapTarget(h: Player): Player | null {
    const lag = Math.max(0, Math.min(BOMB.rewindTicks, Math.round(h.view >= 0 ? this.tick - h.view : h.viewLag))), i = (this.tick - lag + HIST * 8) % HIST;
    let best: Player | null = null, bs = Infinity;
    for (const q of this.players) {
      if (q === h || !q.alive || (h.cat ? q.cat : !q.connected || q.immune > 0)) continue;
      const v = reach(this.arena, h, { x: q.hx[i], y: q.hy[i], z: q.hz[i] }, BOMB.passGrace);
      // 補償只補網路延遲:對方實際位置若已跑遠或躲到牆後就不算
      if (v < 0 || v >= bs || Math.hypot(q.x - h.x, q.z - h.z) > BOMB.passRange + Math.min(BOMB.rewindSlack, 0.4 + lag * DT * BAL.moveSpeed) || !lineClear(this.arena, h.x, h.y + 1.05, h.z, q.x, q.y + 1.05, q.z)) continue;
      if (q.inv > 0) { this.events.push({ e: 'evade', v: q.id, o: h.id }); h.slapT = 0; return null; }
      bs = v; best = q;
    }
    return best;
  }
  private passBomb(h: Player, q: Player): void {
    h.immune = BOMB.immuneSeconds; h.kos++; this.setHolder(q.id);
    this.events.push({ e: 'pass', f: h.id, v: q.id, p: [r2(h.x), r2(h.y), r2(h.z)] });
  }
  private explode(v: Player): void {
    const a = this.rand() * 6.283, dx = Math.sin(a), dz = Math.cos(a);
    this.setHolder(-1); this.bomb.stage = 'boom'; this.bomb.t = BOMB.boomSeconds;
    v.lives--; v.deaths++; v.stun = BOMB.boomSeconds; v.dodgeT = 0; v.vx = v.vz = 0; v.kx = dx * BOMB.blastSpeed; v.kz = dz * BOMB.blastSpeed; v.vy = BOMB.blastUp;
    if (v.lives <= 0) { v.lives = 0; v.alive = false; v.out = this.tick; }
    this.events.push({ e: 'boom', v: v.id, l: v.lives, p: [r2(v.x), r2(v.y), r2(v.z)], d: [r2(dx), r2(dz)] });
  }

  // ---------- 貓咪感染 ----------
  private cat = { round: 0, stage: 'gap' as CatView['stage'], t: 0, order: [] as number[] }; private catLen = 0;
  /** 測試局只給很短的時間時打一回合就結束 */
  private get rounds(): number { return this.catLen < CAT.roundSeconds[this.mode] / 2 ? 1 : CAT.rounds[this.mode]; }
  catView(): CatView | null {
    if (this.rules !== 'cat') return null; const c = this.cat;
    return { cats: this.players.map((p) => p.cat), round: Math.max(1, c.round), rounds: this.rounds, stage: c.stage, left: Math.max(0, c.stage === 'hunt' ? this.time : c.t) };
  }
  private catClock(): boolean {
    this.absent(); const on = this.players.filter((p) => p.out < 0);
    if (this.endT >= 0) { this.endT -= DT; if (this.endT < 0) { this.finish(); return true; } return false; }
    if (on.length <= 1) { this.endT = BAL.endSeconds; return false; }
    if (this.cat.stage === 'gap' && (this.cat.t -= DT) <= 0) { if (this.cat.round >= this.rounds) { this.finish(); return true; } this.newRound(on); }
    return false;
  }
  /** 新回合:回到各自起點,輪到的人戴上頭套並等大家先跑 */
  private newRound(on: Player[]): void {
    const c = this.cat; c.round++; c.stage = 'hide'; c.t = CAT.hideSeconds; this.time = this.catLen;
    // 每人輪流當第一隻貓;離線的人跳過
    const ready = on.filter((p) => p.connected), pool = ready.length ? ready : on; c.order = c.order.filter((i) => pool.some((p) => p.id === i));
    if (!c.order.length) { c.order = pool.map((p) => p.id); for (let i = c.order.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [c.order[i], c.order[j]] = [c.order[j], c.order[i]]; } }
    const first = this.players[c.order.shift()!];
    if (c.round > 1) for (const p of on) { const s = this.arena.spawns[p.id]; Object.assign(p, newBody(), { x: s.x, z: s.z, yaw: s.yaw, btn: p.btn, tag: true }); p.slapT = 0; p.hx.fill(p.x); p.hy.fill(0); p.hz.fill(p.z); this.events.push({ e: 'spawn', v: p.id, x: p.x, z: p.z, yaw: p.yaw }); }
    first.cat = true; first.stun = CAT.hideSeconds; this.pack(); this.events.push({ e: 'round', n: c.round, v: first.id });
  }
  private pack(): void { const cats = this.players.filter((p) => p.cat && p.alive), k = cats.length > 1 ? CAT.packScale : CAT.aloneScale; for (const p of this.players) p.rush = p.cat ? k : 1; }
  private stepCat(): void {
    const c = this.cat; if (this.endT >= 0 || c.stage === 'gap') return;
    const on = this.players.filter((p) => p.alive);
    if (c.stage === 'hide') { if ((c.t -= DT) > 0) return; c.stage = 'hunt'; }
    // 貓都斷線了:這回合換一個人當,不讓大家空等
    if (!on.some((p) => p.cat && p.gone <= BOMB.offlineSeconds)) { const q = on.filter((p) => !p.cat && p.connected); if (q.length > 1) this.infect(q[Math.floor(this.rand() * q.length)], -1); }
    for (const h of on) if (h.cat && h.slapT > 0) { h.slapT -= DT; const q = this.slapTarget(h); if (q) { h.slapT = 0; h.kos++; h.score += CAT.catchPoints; this.infect(q, h.id); } }
    const left = on.filter((p) => !p.cat); for (const p of left) p.safe += DT;
    this.time = Math.max(0, this.time - DT); if (left.length && this.time > 1e-6) return;
    const w = left.filter((p) => p.connected); for (const p of w) { p.score += CAT.safePoints; p.hits++; }
    c.stage = 'gap'; c.t = CAT.gapSeconds; for (const p of this.players) p.slapT = 0; this.events.push({ e: 'safe', w: w.map((p) => p.id) });
  }
  private infect(p: Player, f: number): void { p.cat = true; p.deaths++; p.slapT = 0; p.dodgeT = 0; p.vx = p.vz = 0; p.stun = CAT.turnSeconds; this.pack(); this.events.push({ e: 'turn', v: p.id, f, p: [r2(p.x), r2(p.y), r2(p.z)] }); }
  /** 測試用:直接開始抓人,指定誰是貓 */
  setCats(...ids: number[]): void { this.cat.stage = 'hunt'; this.cat.round = Math.max(1, this.cat.round); for (const p of this.players) { p.cat = ids.includes(p.id); p.stun = 0; } this.pack(); }

  /** 測試用:直接指定持有者與引信 */
  setBomb(id: number, fuse: number): void { this.bomb.stage = 'hold'; this.bomb.fuse = fuse; this.setHolder(id); this.players[id].rush = rushScale(fuse <= BOMB.revealSeconds ? fuse : -1); }

  /** 主動離開或離線過久:直接出局 */
  forfeit(id: number): void {
    const p = this.players[id];
    if (!p || p.out >= 0 || this.rules === 'timed' || this.phase === 'over') return;
    p.lives = 0;
    if (this.rules === 'bomb' || this.rules === 'cat') { p.alive = false; p.cat = false; p.out = this.tick; this.events.push({ e: 'ko', v: p.id, k: -1, pts: 0, fall: false, st: 0, b: 0, c: 0, p: [r2(p.x), r2(p.y), r2(p.z)], d: [0, 1] }); return; }
    if (p.alive) { p.lastHitBy = -1; this.knockOut(p, null); } else { p.out = this.tick; p.respawnT = 0; }
  }

  private apply(p: Player, c: Cmd): void {
    const o = stepBody(p, c, this.arena, this.bell, this.frozen);
    if (o.dodged) this.events.push({ e: 'dodge', v: p.id, d: [r2(p.ddx), r2(p.ddz)] });
    if (o.fell) this.events.push({ e: 'fall', v: p.id });
    if (o.slap) { p.slapT = BOMB.passWindow; this.events.push({ e: 'slap', v: p.id }); }
    if (o.fired >= 0) {
      const kind = o.kind, fired = o.fired; p.shots++;
      // 出手即解除重生保護,避免無敵攻擊
      if (p.protect) { p.protect = false; p.inv = 0; }
      shotSpread(kind).forEach((a, i) => {
        const b = launchBand(this.arena, this.nextBand++, p.id, p.x, p.y, p.z, p.yaw + a, p.pitch, fired, kind);
        this.bands.push(b);
        if (p.viewLag > 0) this.rewind.set(b.id, Math.min(BAL.maxRewindTicks, p.viewLag));
        this.events.push({ e: 'shot', id: b.id, o: p.id, seq: c.seq, p: [b.x, b.y, b.z], v: [b.vx, b.vy, b.vz], c: b.charge, k: kind, i });
      });
    }
  }

  /** 場上道具:定時補充、先到先得 */
  private stepItems(): void {
    this.itemT -= DT;
    if (this.itemT <= 0) { this.dropItem(); this.itemT = ITEMS.every; }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.air > 0) { it.air = Math.max(0, it.air - DT); continue; }
      let who: Player | null = null, bd: number = ITEMS.pickRadius;
      for (const p of this.players) {
        if (!p.alive || p.falling || Math.abs(p.y - it.y) > 1.1) continue;
        const d = Math.hypot(p.x - it.x, p.z - it.z);
        if (d < bd) { bd = d; who = p; }
      }
      if (who) { this.items.splice(i, 1); this.take(who, it); }
    }
  }
  dropItem(kind?: ItemKind): void {
    if (this.items.length >= ITEMS.max[this.mode]) return;
    // 不在玩家腳邊憑空出現,也不重複同一個位置
    const free = navFor(this.arena).itemPads.filter((s) => !this.items.some((i) => Math.hypot(i.x - s.x, i.z - s.z) < 8) && !this.players.some((p) => p.alive && Math.hypot(p.x - s.x, p.z - s.z) < 2.5));
    if (!free.length) return;
    const s = free[Math.floor(this.rand() * free.length)];
    const k = kind ?? this.roll();
    this.items.push({ id: (this.nextItem = (this.nextItem % 250) + 1), k, x: s.x, y: s.y, z: s.z, air: ITEMS.fallSeconds });
    this.events.push({ e: 'drop', k, p: [s.x, s.y, s.z] });
  }
  private roll(): ItemKind {
    let sum = 0; for (const k of ITEM_KINDS) sum += ITEMS.weight[k];
    let v = this.rand() * sum;
    for (const k of ITEM_KINDS) if ((v -= ITEMS.weight[k]) < 0) return k;
    return 'mystery';
  }
  private take(p: Player, it: Item): void {
    let g: ItemEffect;
    if (it.k === 'mystery') { const pool: ItemEffect[] = ['shield', 'fast', 'glue', 'triple', 'giant', 'bouncy', 'heal', 'ghost', 'swap', 'stuck', 'stuck', 'stuck']; g = pool[Math.floor(this.rand() * pool.length)]; } else g = it.k;
    let o = -1;
    const others = this.players.filter((q) => q.id !== p.id && q.alive && !q.falling);
    switch (g) {
      case 'shield': p.shield = ITEMS.shieldSeconds; p.slow = 0; break;
      case 'fast': p.fast = ITEMS.fastSeconds; p.slow = 0; break;
      case 'stuck': p.slow = ITEMS.slowSeconds; p.fast = 0; break;
      case 'glue': for (const q of others) if (q.shield <= 0) { q.slow = ITEMS.slowSeconds; q.fast = 0; } break;
      case 'triple': p.ammo = 1; p.ammoN = ITEMS.tripleShots; break;
      case 'giant': p.ammo = 2; p.ammoN = ITEMS.giantShots; break;
      case 'bouncy': p.ammo = 3; p.ammoN = ITEMS.bouncyShots; break;
      case 'heal': p.hp = Math.min(BAL.maxHp, p.hp + ITEMS.heal); break;
      case 'ghost': p.ghost = ITEMS.ghostSeconds; break;
      case 'swap': {
        const q = others[Math.floor(this.rand() * others.length)];
        if (!q) break;
        o = q.id;
        for (const k of ['x', 'y', 'z'] as const) { const t = p[k]; p[k] = q[k]; q[k] = t; }
        // 位置歷史一併重設,延遲補償才不會打到換位前的殘影
        for (const s of [p, q]) { s.vx = s.vz = s.kx = s.kz = s.vy = s.dodgeT = 0; s.hx.fill(s.x); s.hy.fill(s.y); s.hz.fill(s.z); }
      }
    }
    this.events.push({ e: 'take', v: p.id, k: it.k, g, o, p: [r2(it.x), r2(it.y), r2(it.z)] });
  }

  /** 玩家互推,避免重疊 */
  private separate(): void {
    const ps = this.players, R = BAL.playerRadius * 2;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      if (!a.alive || !b.alive || a.falling || b.falling || a.dodgeT > 0 || b.dodgeT > 0 || Math.abs(a.y - b.y) > 1.2) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 >= R * R) continue;
      const d = Math.sqrt(d2) || 1e-3, k = (R - d) * 0.25;
      const nx = d2 > 1e-6 ? dx / d : 1, nz = d2 > 1e-6 ? dz / d : 0;
      const ax = a.x, az = a.z, bx = b.x, bz = b.z; a.x -= nx * k; a.z -= nz * k; b.x += nx * k; b.z += nz * k;
      pushOut(a, BAL.playerRadius, this.arena, a.y); pushOut(b, BAL.playerRadius, this.arena, b.y);
      if (this.arena.sink) { if (overWater(this.arena, a.x, a.z, a.y)) { a.x = ax; a.z = az; } if (overWater(this.arena, b.x, b.z, b.y)) { b.x = bx; b.z = bz; } }
    }
  }

  private stepBands(): void {
    const keep: Band[] = [];
    for (const b of this.bands) {
      let lag = this.rewind.get(b.id) ?? 0;
      const back = Math.floor(lag);
      const end = stepBand(b, DT, this.arena, (x, y, z, dx, dy, dz) => {
        let bt = 2, victim: Player | null = null;
        for (const p of this.players) {
          if (p.id === b.owner || !p.alive || p.falling) continue;
          const i = (this.tick - back + HIST * 8) % HIST;
          const t = sweepPlayer(x, y, z, dx, dy, dz, p.hx[i], p.hy[i], p.hz[i], BAL.playerHitRadius, BAL.playerHeight, bandRadius(b.kind));
          if (t < 0 || t >= bt) continue;
          if (p.inv > 0) {
            const bit = 1 << p.id, seen = this.evaded.get(b.id) ?? 0;
            if (!p.protect && !(seen & bit)) { this.evaded.set(b.id, seen | bit); this.events.push({ e: 'evade', v: p.id, o: b.owner }); }
            continue;
          }
          bt = t; victim = p;
        }
        if (!victim) return false;
        this.hit(b, victim, x + dx * bt, y + dy * bt, z + dz * bt);
        return true;
      });
      if (lag > 0) { lag = Math.max(0, lag - 0.5); this.rewind.set(b.id, lag); }
      if (end) { this.evaded.delete(b.id); this.rewind.delete(b.id); } else keep.push(b);
    }
    this.bands = keep;
  }

  private hit(b: Band, v: Player, x: number, y: number, z: number): void {
    if (v.shield > 0) { this.events.push({ e: 'block', id: b.id, v: v.id, p: [r2(x), r2(y), r2(z)] }); return; }
    const atk = this.players[b.owner];
    const dmg = Math.min(v.hp, bandDamage(b.charge, b.bounces, b.kind));
    v.hp -= dmg; atk.damage += dmg; atk.hits++;
    v.lastHitBy = atk.id; v.lastHitTick = this.tick;
    const l = Math.hypot(b.vx, b.vz) || 1;
    let kn = (BAL.knockMin + (BAL.knockMax - BAL.knockMin) * b.charge) * 0.85 ** b.bounces * (b.kind === 2 ? ITEMS.giantKnock : b.kind === 1 ? ITEMS.tripleDamage : 1);
    if (v.hp <= 0) kn *= 1.25;
    const kx = (b.vx / l) * kn, kz = (b.vz / l) * kn;
    v.kx += kx; v.kz += kz;
    this.events.push({ e: 'hit', id: b.id, f: atk.id, t: v.id, d: dmg, hp: v.hp, p: [r2(x), r2(y), r2(z)], k: [r2(kx), r2(kz)], c: r2(b.charge), b: b.bounces });
    if (v.hp <= 0) this.knockOut(v, b);
  }

  private knockOut(v: Player, b: Band | null): void {
    if (!v.alive) return;
    v.alive = false; v.hp = 0; v.deaths++; v.streak = 0; v.respawnT = BAL.respawnSeconds; v.charging = false; v.charge = 0; v.dodgeT = 0;
    v.fast = v.slow = v.shield = v.ghost = v.ammoN = 0; v.ammo = 0;
    if (this.rules === 'survival' && --v.lives <= 0) { v.lives = 0; v.out = this.tick; v.respawnT = 0; }
    let killer: Player | null = null;
    if (b) killer = this.players[b.owner];
    else if (v.lastHitBy >= 0 && this.tick - v.lastHitTick < BAL.fallCreditSeconds * TICK_RATE) killer = this.players[v.lastHitBy];
    let pts = 0;
    if (killer && killer.id !== v.id) {
      pts = this.bell ? BAL.bellKoPoints : BAL.koPoints;
      killer.score += pts; killer.kos++; killer.streak++;
    }
    const kl = Math.hypot(v.kx, v.kz) || 1;
    this.events.push({ e: 'ko', v: v.id, k: killer ? killer.id : -1, pts, fall: !b, st: killer?.streak ?? 0, b: b?.bounces ?? 0, c: r2(b?.charge ?? 0), p: [r2(v.x), r2(v.y), r2(v.z)], d: [r2(v.kx / kl), r2(v.kz / kl)] });
    v.lastHitBy = -1;
    const top = [...this.players].sort((a, c) => c.score - a.score || c.damage - a.damage)[0];
    if (top.score > 0 && top.id !== this.leader) { this.leader = top.id; this.events.push({ e: 'lead', v: top.id }); }
  }

  private respawn(p: Player): void {
    const foes = this.players.filter((q) => q.id !== p.id && q.alive && !q.falling);
    let best = this.arena.spawns[0], bs = -Infinity;
    for (const s of this.arena.spawns) {
      let near = 40, seen = 0;
      for (const f of foes) {
        near = Math.min(near, Math.hypot(f.x - s.x, f.z - s.z));
        if (lineClear(this.arena, f.x, 1.4, f.z, s.x, 1.1, s.z)) seen++;
      }
      const v = Math.min(near, 22) - seen * 4 + this.rand() * 5;
      if (v > bs) { bs = v; best = s; }
    }
    Object.assign(p, newBody(), { x: best.x, z: best.z, yaw: best.yaw, btn: p.btn });
    p.hp = BAL.maxHp; p.inv = BAL.respawnProtect; p.protect = true; p.lastHitBy = -1;
    p.hx.fill(p.x); p.hy.fill(0); p.hz.fill(p.z);
    this.events.push({ e: 'spawn', v: p.id, x: p.x, z: p.z, yaw: p.yaw });
  }

  private setPhase(s: Phase): void { this.phase = s; this.events.push({ e: 'phase', s }); }
  private finish(): void { this.bands = []; this.setPhase('over'); }

  results(): ResultRow[] {
    const rows = this.players.map((p) => ({ id: p.id, name: p.name, bot: p.bot, score: p.score, kos: p.kos, deaths: p.deaths, damage: p.damage, shots: p.shots, hits: p.hits, rank: 0, time: Math.max(0, Math.round(((p.out < 0 ? this.tick : p.out) * DT - BAL.countdownSeconds) * 10) / 10), lives: p.lives, order: this.rules === 'timed' ? 0 : p.out >= 0 ? p.out : this.rules === 'bomb' ? 1e9 + p.lives : Infinity }));
    // 炸彈傳遞:比剩餘生命,出局者比誰撐得久;生命相同就並列
    if (this.rules === 'bomb') { rows.sort((a, b) => b.order - a.order || a.id - b.id); rows.forEach((r, i) => { r.rank = i && rows[i - 1].order === r.order ? rows[i - 1].rank : i + 1; }); return rows.map(({ order: _o, ...r }) => r); }
    // 貓咪感染:比分數,同分比沒被抓到的時間;中途離開的排最後
    if (this.rules === 'cat') { const gone = (id: number) => (this.players[id].out >= 0 ? 1 : 0), sec = (id: number) => Math.round(this.players[id].safe * 10) / 10; rows.sort((a, b) => gone(a.id) - gone(b.id) || b.score - a.score || sec(b.id) - sec(a.id) || a.id - b.id); rows.forEach((r, i) => { const q = rows[i - 1]; r.time = sec(r.id); r.rank = q && gone(q.id) === gone(r.id) && q.score === r.score && sec(q.id) === sec(r.id) ? q.rank : i + 1; }); return rows.map(({ order: _o, ...r }) => r); }
    // 存活制先比誰撐得久,再比擊倒與傷害;計時制只比積分與傷害
    rows.sort((a, b) => (a.order === b.order ? 0 : b.order - a.order) || b.score - a.score || b.damage - a.damage || a.id - b.id);
    rows.forEach((r, i) => {
      const q = rows[i - 1];
      r.rank = q && q.order === r.order && q.score === r.score && q.damage === r.damage ? q.rank : i + 1;
    });
    return rows.map(({ order: _o, ...r }) => r);
  }
}
