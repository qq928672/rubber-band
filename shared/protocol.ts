import { ITEM_KINDS, type Ammo, type Difficulty, type JamKind, type Pick, type MapId, type MapPick, type Mode, type Rules } from './config';
import type { BombView, CatView } from './bomb';
import type { Body, Cmd, Game, Item, GameEvent, Phase, ResultRow } from './sim';

/** 二進位格式:輸入每指令 11 bytes,快照每玩家 35 bytes、每個道具 6 bytes。 */
const MSG_INPUT = 1, MSG_SNAP = 2;
/** 輸入封包的標頭長度 */
const IN = 7;
const TAU = Math.PI * 2;
export const qYaw = (v: number) => (Math.round((((v % TAU) + TAU) % TAU) / TAU * 65536) & 65535) / 65536 * TAU;
export const qPitch = (v: number) => Math.round(v * 20000) / 20000;
export const qAxis = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 120) / 120;

/** view = 送出時畫面正播到的伺服器 tick */
export function encodeInputs(cmds: Cmd[], viewLagTicks: number, view = -1): ArrayBuffer {
  const buf = new ArrayBuffer(IN + cmds.length * 11), v = new DataView(buf);
  v.setUint8(0, MSG_INPUT); v.setUint8(1, cmds.length); v.setUint8(2, Math.max(0, Math.min(255, Math.round(viewLagTicks * 4)))); v.setFloat32(3, view);
  cmds.forEach((c, i) => {
    const o = IN + i * 11;
    v.setUint32(o, c.seq); v.setInt8(o + 4, Math.round(c.mx * 120)); v.setInt8(o + 5, Math.round(c.mz * 120));
    v.setUint16(o + 6, Math.round(c.yaw / TAU * 65536) & 65535); v.setInt16(o + 8, Math.round(c.pitch * 20000)); v.setUint8(o + 10, c.btn);
  });
  return buf;
}
export function decodeInputs(buf: ArrayBuffer): { cmds: Cmd[]; viewLag: number; view: number } | null {
  if (buf.byteLength < IN) return null;
  const v = new DataView(buf), n = v.getUint8(1);
  if (v.getUint8(0) !== MSG_INPUT || n > 12 || buf.byteLength !== IN + n * 11) return null;
  const cmds: Cmd[] = [];
  for (let i = 0; i < n; i++) {
    const o = IN + i * 11;
    cmds.push({
      seq: v.getUint32(o), mx: Math.max(-1, Math.min(1, v.getInt8(o + 4) / 120)), mz: Math.max(-1, Math.min(1, v.getInt8(o + 5) / 120)),
      yaw: v.getUint16(o + 6) / 65536 * TAU, pitch: v.getInt16(o + 8) / 20000, btn: v.getUint8(o + 10) & 3,
    });
  }
  const view = v.getFloat32(3); return { cmds, viewLag: v.getUint8(2) / 4, view: Number.isFinite(view) ? view : -1 };
}

export interface SnapPlayer {
  id: number; alive: boolean; charging: boolean; dodging: boolean; inv: boolean; falling: boolean; connected: boolean; protect: boolean;
  x: number; y: number; z: number; vx: number; vz: number; yaw: number; pitch: number;
  charge: number; hp: number; score: number; kos: number; damage: number; respawn: number;
  shield: boolean; fast: boolean; slow: boolean; ghost: boolean; ammo: Ammo;
}
export interface Snapshot {
  tick: number; phase: Phase; time: number; countdown: number; players: SnapPlayer[]; items: Item[];
  self: { seq: number; body: Body } | null;
  /** 只有炸彈傳遞模式才有 */
  bomb: BombView | null;
  /** 只有貓咪感染模式才有 */
  cat: CatView | null;
}
const STAGES: CatView['stage'][] = ['hide', 'hunt', 'gap'];
const PHASES: Phase[] = ['countdown', 'play', 'bell', 'over'];

export function encodeSnapshot(g: Game, selfId: number): ArrayBuffer {
  const n = g.players.length, self = selfId >= 0 ? g.players[selfId] : null, bomb = g.bombView(), cat = g.catView();
  const buf = new ArrayBuffer(15 + n * 35 + (self ? 104 : 0) + 1 + g.items.length * 6 + (bomb ? 7 + n + (bomb.jam ? 8 : 0) : cat ? 9 : 0)), v = new DataView(buf);
  v.setUint8(0, MSG_SNAP); v.setUint32(1, g.tick); v.setUint8(5, PHASES.indexOf(g.phase));
  v.setFloat32(6, g.time); v.setFloat32(10, Math.max(0, g.countdown)); v.setUint8(14, n | (self ? 128 : 0));
  let o = 15;
  for (const p of g.players) {
    v.setUint8(o, p.id);
    v.setUint8(o + 1, (p.alive ? 1 : 0) | (p.charging ? 2 : 0) | (p.dodgeT > 0 ? 4 : 0) | (p.inv > 0 ? 8 : 0) | (p.falling ? 16 : 0) | (p.connected ? 32 : 0) | (p.protect ? 64 : 0) | (p.shield > 0 ? 128 : 0));
    v.setFloat32(o + 2, p.x); v.setFloat32(o + 6, p.y); v.setFloat32(o + 10, p.z);
    v.setInt16(o + 14, Math.round((p.vx + p.kx) * 400)); v.setInt16(o + 16, Math.round((p.vz + p.kz) * 400));
    v.setUint16(o + 18, Math.round((((p.yaw % TAU) + TAU) % TAU) / TAU * 65536) & 65535); v.setInt16(o + 20, Math.round(p.pitch * 20000));
    v.setUint8(o + 22, Math.round(p.charge / 0.8 * 255)); v.setUint8(o + 23, p.hp); v.setUint16(o + 24, p.score); v.setUint16(o + 26, p.kos);
    v.setUint32(o + 28, p.damage); v.setUint16(o + 32, Math.max(0, Math.round(p.respawnT * 1000)));
    v.setUint8(o + 34, (p.fast > 0 ? 1 : 0) | (p.slow > 0 ? 2 : 0) | (p.ghost > 0 ? 4 : 0) | (p.ammo << 3));
    o += 35;
  }
  if (self) {
    v.setUint32(o, self.lastSeq); o += 4;
    for (const f of [self.x, self.y, self.z, self.vx, self.vz, self.kx, self.kz, self.vy, self.yaw, self.pitch, self.charge, self.fireCd, self.dodgeCd, self.dodgeT, self.ddx, self.ddz, self.inv, self.fast, self.slow, self.shield, self.ghost, self.stun, self.boost, self.rush]) { v.setFloat32(o, f); o += 4; }
    v.setUint8(o, (self.charging ? 1 : 0) | (self.alive ? 2 : 0) | (self.falling ? 4 : 0) | (self.tag ? 8 : 0) | (self.bomb ? 16 : 0) | (self.cat ? 32 : 0)); v.setUint8(o + 1, self.btn); v.setUint8(o + 2, self.ammo); v.setUint8(o + 3, self.ammoN); o += 4;
  }
  v.setUint8(o++, g.items.length);
  for (const it of g.items) { v.setUint8(o, it.id); v.setUint8(o + 1, ITEM_KINDS.indexOf(it.k)); v.setInt8(o + 2, it.x); v.setInt8(o + 3, it.z); v.setUint8(o + 4, Math.round(it.y * 50)); v.setUint8(o + 5, Math.ceil(it.air * 50)); o += 6; }
  if (bomb) {
    v.setUint8(o, bomb.holder < 0 ? 255 : bomb.holder); v.setFloat32(o + 1, bomb.left); v.setUint8(o + 5, bomb.boom ? 1 : 0); v.setUint8(o + 6, bomb.immune.reduce((a, x, i) => a | (x ? 1 << i : 0), 0)); o += 7;
    for (const l of bomb.lives) v.setUint8(o++, l);
    const j = bomb.jam; if (j) { v.setUint8(o, j.kind === 'ink' ? 1 : 2); v.setUint8(o + 1, j.target < 0 ? 255 : j.target); v.setUint16(o + 2, Math.max(0, Math.round(j.left * 1000))); v.setUint16(o + 4, Math.round(j.total * 1000)); v.setUint16(o + 6, j.seed); }
  }
  // 第一個 byte 固定 254,和炸彈區塊的持有者編號(0~3 或 255)區分
  if (cat) { v.setUint8(o, 254); v.setUint8(o + 1, cat.cats.reduce((a, x, i) => a | (x ? 1 << i : 0), 0)); v.setUint8(o + 2, cat.round); v.setUint8(o + 3, cat.rounds); v.setUint8(o + 4, STAGES.indexOf(cat.stage)); v.setFloat32(o + 5, cat.left); }
  return buf;
}
export function decodeSnapshot(buf: ArrayBuffer): Snapshot | null {
  const v = new DataView(buf);
  if (v.getUint8(0) !== MSG_SNAP) return null;
  const n = v.getUint8(14) & 127, hasSelf = !!(v.getUint8(14) & 128), players: SnapPlayer[] = [];
  let o = 15;
  for (let i = 0; i < n; i++, o += 35) {
    const f = v.getUint8(o + 1), x = v.getUint8(o + 34);
    players.push({
      id: v.getUint8(o), alive: !!(f & 1), charging: !!(f & 2), dodging: !!(f & 4), inv: !!(f & 8), falling: !!(f & 16), connected: !!(f & 32), protect: !!(f & 64),
      x: v.getFloat32(o + 2), y: v.getFloat32(o + 6), z: v.getFloat32(o + 10), vx: v.getInt16(o + 14) / 400, vz: v.getInt16(o + 16) / 400,
      yaw: v.getUint16(o + 18) / 65536 * TAU, pitch: v.getInt16(o + 20) / 20000, charge: v.getUint8(o + 22) / 255, hp: v.getUint8(o + 23),
      score: v.getUint16(o + 24), kos: v.getUint16(o + 26), damage: v.getUint32(o + 28), respawn: v.getUint16(o + 32) / 1000,
      shield: !!(f & 128), fast: !!(x & 1), slow: !!(x & 2), ghost: !!(x & 4), ammo: ((x >> 3) & 3) as Ammo,
    });
  }
  let self: Snapshot['self'] = null;
  if (hasSelf) {
    const seq = v.getUint32(o); o += 4;
    const f = () => { const r = v.getFloat32(o); o += 4; return r; };
    const body: Body = { x: f(), y: f(), z: f(), vx: f(), vz: f(), kx: f(), kz: f(), vy: f(), yaw: f(), pitch: f(), charge: f(), fireCd: f(), dodgeCd: f(), dodgeT: f(), ddx: f(), ddz: f(), inv: f(), fast: f(), slow: f(), shield: f(), ghost: f(), stun: f(), boost: f(), rush: f(), ammo: 0, ammoN: 0, charging: false, alive: true, falling: false, btn: 0, tag: false, bomb: false, cat: false };
    const fl = v.getUint8(o);
    body.charging = !!(fl & 1); body.alive = !!(fl & 2); body.falling = !!(fl & 4); body.tag = !!(fl & 8); body.bomb = !!(fl & 16); body.cat = !!(fl & 32); body.btn = v.getUint8(o + 1); body.ammo = v.getUint8(o + 2) as Ammo; body.ammoN = v.getUint8(o + 3); o += 4;
    self = { seq, body };
  }
  const items: Item[] = [];
  for (let i = v.getUint8(o++); i > 0; i--, o += 6) items.push({ id: v.getUint8(o), k: ITEM_KINDS[v.getUint8(o + 1)], x: v.getInt8(o + 2), z: v.getInt8(o + 3), y: v.getUint8(o + 4) / 50, air: v.getUint8(o + 5) / 50 });
  let bomb: BombView | null = null, cat: CatView | null = null;
  if (o < buf.byteLength && v.getUint8(o) === 254) { const m = v.getUint8(o + 1); cat = { cats: players.map((_, i) => !!(m & (1 << i))), round: v.getUint8(o + 2), rounds: v.getUint8(o + 3), stage: STAGES[v.getUint8(o + 4)], left: v.getFloat32(o + 5) }; }
  else if (o < buf.byteLength) {
    const h = v.getUint8(o), im = v.getUint8(o + 6), q = o + 7 + n, t = q < buf.byteLength ? v.getUint8(q + 1) : 0;
    bomb = { jam: q < buf.byteLength ? { kind: v.getUint8(q) === 1 ? 'ink' : 'fog', target: t === 255 ? -1 : t, left: v.getUint16(q + 2) / 1000, total: v.getUint16(q + 4) / 1000, seed: v.getUint16(q + 6) } : null, holder: h === 255 ? -1 : h, left: v.getFloat32(o + 1), boom: v.getUint8(o + 5) === 1, immune: players.map((_, i) => !!(im & (1 << i))), lives: players.map((_, i) => v.getUint8(o + 7 + i)) };
  }
  return { bomb, cat, tick: v.getUint32(1), phase: PHASES[v.getUint8(5)], time: v.getFloat32(6), countdown: v.getFloat32(10), players, items, self };
}

// ---- JSON 控制訊息 ----
export interface SeatInfo { slot: number; name: string; ready: boolean; connected: boolean; bot: boolean; host: boolean }
export interface RoomState {
  code: string; mode: Mode; /** 進行中或剛結束那局的玩法;大廳時為下一局(隨機時為 survival,以 next 為準) */ rules: Rules; pick: Pick; /** 下一局玩法,null = 隨機 */ next: Rules | null; /** 已打幾局(各玩一遍用) */ round: number; /** 地圖:指定一張或每局輪流 */ map: MapPick; status: 'lobby' | 'playing' | 'result'; seats: SeatInfo[]; spectators: number;
  fillBots: boolean; difficulty: Difficulty; results: ResultRow[] | null; canStart: boolean;
}
export type ClientMsg =
  | { t: 'join'; role: 'player' | 'spectator'; name?: string; token?: string }
  | { t: 'ready'; v: boolean }
  | { t: 'start' }
  | { t: 'again' }
  | { t: 'opts'; fillBots?: boolean; difficulty?: Difficulty; pick?: Pick; map?: MapPick }
  | { t: 'lobby' }
  | { t: 'leave' }
  | { t: 'ping'; c: number }
  /** 開發測試:手動觸發干擾事件,伺服器設定 DEV_TOOLS=1 才接受 */
  | { t: 'dev'; jam: JamKind };
export type ServerMsg =
  | { t: 'welcome'; you: number; token: string; room: RoomState }
  | { t: 'room'; room: RoomState }
  | { t: 'start'; mode: Mode; rules: Rules; map: MapId; names: string[]; bots: boolean[] }
  | { t: 'ev'; k: number; ev: GameEvent[] }
  | { t: 'pong'; c: number }
  | { t: 'err'; code: 'full' | 'started' | 'nofound' | 'replaced'; msg: string };
