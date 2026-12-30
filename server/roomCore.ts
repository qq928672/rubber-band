import { BAL, BOT_NAMES, DT, MODE_INFO, SNAPSHOT_EVERY, cleanName, type Difficulty, type Mode } from '../shared/config';
import { Game, type ResultRow } from '../shared/sim';
import { decodeInputs, encodeSnapshot, type ClientMsg, type RoomState, type ServerMsg } from '../shared/protocol';

interface SeatRec { slot: number; name: string; token: string; ready: boolean }
export interface Meta { code: string; mode: Mode; seats: SeatRec[]; host: string; fillBots: boolean; difficulty: Difficulty; expires: number }
/** Cloudflare 與 Node(ws 套件)共通的 WebSocket 介面 */
export interface Sock {
  binaryType: string;
  send(d: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  addEventListener(t: 'message', f: (e: { data: unknown }) => void): void;
  addEventListener(t: 'close' | 'error', f: () => void): void;
}
/** 座位資料的保存方式,由執行平台提供 */
export interface Store { save(m: Meta): Promise<void>; clear(): Promise<void>; alarm(at: number): Promise<void> }
interface Conn { ws: Sock; slot: number; spectator: boolean; joined: boolean; msgs: number; msgT: number }

const ROOM_TTL = 2 * 3600_000;
/** 大廳中斷線後保留座位的時間 */
const LOBBY_GRACE = 25_000;
const MAX_SPECTATORS = 8;

/**
 * 房間核心邏輯,與執行平台無關(Cloudflare 見 room.ts,Render / Node 見 node/server.ts)。
 * 對戰狀態只存在記憶體並以固定 60Hz 推進;座位資料交給 Store 保存,
 * 所以物件被回收或重新部署後,玩家仍能用 token 回到原座位。
 */
export class RoomCore {
  private meta: Meta | null;
  private store: Store;
  private testSeconds: number;
  private conns = new Map<Sock, Conn>();
  private left = new Map<string, number>();
  private game: Game | null = null;
  private results: ResultRow[] | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;

  constructor(store: Store, meta: Meta | null, testSeconds = 0) { this.store = store; this.meta = meta; this.testSeconds = testSeconds; }

  /** 沒有連線、也沒有對局,可以回收 */
  get idle(): boolean { return !this.conns.size && !this.game; }

  async init(code: string, mode: Mode): Promise<boolean> {
    if (this.meta && this.meta.expires > Date.now()) return false;
    this.meta = { code, mode, seats: [], host: '', fillBots: mode === 'solo', difficulty: 'normal', expires: Date.now() + ROOM_TTL };
    await this.save();
    await this.store.alarm(this.meta.expires);
    return true;
  }

  async info(): Promise<{ mode: Mode; status: string } | null> {
    return this.meta && this.meta.expires > Date.now() ? { mode: this.meta.mode, status: this.status() } : null;
  }

  async alarm(): Promise<void> {
    if (!this.meta) return;
    if (this.conns.size) {
      this.meta.expires = Date.now() + ROOM_TTL;
      await this.save(); await this.store.alarm(this.meta.expires);
      return;
    }
    this.meta = null;
    await this.store.clear();
  }

  private save(): Promise<void> { return this.meta ? this.store.save(this.meta) : Promise.resolve(); }
  private status(): RoomState['status'] { return this.game ? 'playing' : this.results ? 'result' : 'lobby'; }

  /** 接手一條已建立的 WebSocket */
  accept(server: Sock): void {
    server.binaryType = 'arraybuffer';
    const c: Conn = { ws: server, slot: -1, spectator: false, joined: false, msgs: 0, msgT: 0 };
    this.conns.set(server, c);
    server.addEventListener('message', (e) => { try { this.onMessage(c, e.data as string | ArrayBuffer); } catch (err) { console.error('message', err); } });
    const close = () => this.drop(c);
    server.addEventListener('close', close);
    server.addEventListener('error', close);
  }

  private send(c: Conn, m: ServerMsg | ArrayBuffer): void {
    try { c.ws.send(m instanceof ArrayBuffer ? m : JSON.stringify(m)); } catch { /* 連線已關閉,close 事件會處理 */ }
  }
  private broadcast(m: ServerMsg): void {
    const s = JSON.stringify(m);
    for (const c of this.conns.values()) if (c.joined) { try { c.ws.send(s); } catch { /* 同上 */ } }
  }

  private connected(slot: number): boolean {
    for (const c of this.conns.values()) if (c.joined && !c.spectator && c.slot === slot) return true;
    return false;
  }

  private state(): RoomState {
    const m = this.meta!;
    const seats = m.seats.map((s) => ({ slot: s.slot, name: s.name, ready: s.ready, connected: this.connected(s.slot), bot: false, host: s.token === m.host }));
    let spectators = 0;
    for (const c of this.conns.values()) if (c.spectator) spectators++;
    return { code: m.code, mode: m.mode, status: this.status(), seats, spectators, fillBots: m.fillBots, difficulty: m.difficulty, results: this.results, canStart: this.canStart() };
  }

  private canStart(): boolean {
    const m = this.meta!;
    const on = m.seats.filter((s) => this.connected(s.slot));
    if (this.game || !on.length || !on.every((s) => s.ready)) return false;
    if (m.mode === 'solo' || (m.mode === 'ffa' && m.fillBots)) return true;
    return on.length >= 2;
  }

  private onMessage(c: Conn, data: string | ArrayBuffer): void {
    if (!this.meta) { this.send(c, { t: 'err', code: 'nofound', msg: '房間不存在或已過期' }); c.ws.close(4004, 'no room'); return; }
    // 每連線每秒上限,避免惡意灌爆
    const now = Date.now();
    if (now - c.msgT > 1000) { c.msgT = now; c.msgs = 0; }
    if (++c.msgs > 150) return;

    if (typeof data !== 'string') {
      if (!c.joined || c.spectator || !this.game) return;
      const d = decodeInputs(data), p = this.game.players[c.slot];
      if (!d || !p || p.bot) return;
      p.viewLag = Math.min(BAL.maxRewindTicks, d.viewLag);
      for (const cmd of d.cmds) this.game.push(c.slot, cmd);
      return;
    }
    if (data.length > 600) return;
    let m: ClientMsg;
    try { m = JSON.parse(data) as ClientMsg; } catch { return; }
    if (m.t === 'ping') { this.send(c, { t: 'pong', c: Number(m.c) || 0 }); return; }
    if (m.t === 'join') { this.join(c, m); return; }
    if (!c.joined || c.spectator) return;

    const seat = this.meta.seats.find((s) => s.slot === c.slot);
    if (!seat) return;
    const host = seat.token === this.meta.host;
    switch (m.t) {
      case 'ready':
        if (this.game) return;
        seat.ready = !!m.v; break;
      case 'again':
        if (this.game) return;
        seat.ready = true;
        // 結算畫面:所有在線玩家都按下再玩一次,立即開打
        if (this.results && this.canStart()) { this.start(); return; }
        break;
      case 'start':
        if (host && this.canStart()) this.start();
        return;
      case 'opts':
        if (!host || this.game) return;
        if (typeof m.fillBots === 'boolean' && this.meta.mode === 'ffa') this.meta.fillBots = m.fillBots;
        if (m.difficulty === 'easy' || m.difficulty === 'normal' || m.difficulty === 'hard') this.meta.difficulty = m.difficulty;
        break;
      case 'lobby':
        if (this.game || !this.results) return;
        this.results = null; for (const s of this.meta.seats) s.ready = false; break;
      case 'leave': {
        this.meta.seats = this.meta.seats.filter((s) => s !== seat);
        if (this.game?.players[c.slot]) { this.game.players[c.slot].connected = false; this.game.forfeit(c.slot); }
        c.joined = false; c.slot = -1;
        c.ws.close(1000, 'bye'); this.conns.delete(c.ws);
        this.pickHost(); break;
      }
    }
    void this.save();
    this.syncRoom();
  }

  private join(c: Conn, m: Extract<ClientMsg, { t: 'join' }>): void {
    if (c.joined) return;
    const meta = this.meta!;
    if (m.role === 'spectator') {
      let n = 0;
      for (const o of this.conns.values()) if (o.spectator) n++;
      if (n >= MAX_SPECTATORS) { this.send(c, { t: 'err', code: 'full', msg: '觀戰名額已滿' }); return; }
      c.spectator = true; c.joined = true;
      this.welcome(c, '');
      this.syncRoom();
      return;
    }
    let seat = m.token ? meta.seats.find((s) => s.token === m.token) : undefined;
    if (seat) {
      // 同一人從新分頁或斷線後回來:踢掉舊連線
      for (const o of [...this.conns.values()]) if (o !== c && o.joined && !o.spectator && o.slot === seat.slot) {
        this.send(o, { t: 'err', code: 'replaced', msg: '你已在其他視窗加入' });
        o.joined = false; o.ws.close(4001, 'replaced'); this.conns.delete(o.ws);
      }
      if (m.name && !this.game) seat.name = cleanName(m.name, seat.name);
    } else {
      if (this.game) { this.send(c, { t: 'err', code: 'started', msg: '對戰進行中,請稍候或改用觀戰' }); return; }
      this.sweep();
      const cap = MODE_INFO[meta.mode].humans;
      let slot = 0;
      while (meta.seats.some((s) => s.slot === slot)) slot++;
      if (slot >= cap) { this.send(c, { t: 'err', code: 'full', msg: '房間已滿,可改用觀戰加入' }); return; }
      seat = { slot, name: cleanName(m.name, `玩家${slot + 1}`), token: crypto.randomUUID(), ready: false };
      meta.seats.push(seat); meta.seats.sort((a, b) => a.slot - b.slot);
    }
    c.joined = true; c.slot = seat.slot;
    this.left.delete(seat.token);
    const p = this.game?.players[seat.slot];
    if (p && !p.bot) { p.connected = true; p.queue.length = 0; p.lastSeq = 0; }
    if (!meta.host) meta.host = seat.token;
    this.pickHost();
    void this.save();
    this.welcome(c, seat.token);
    this.syncRoom();
  }

  private welcome(c: Conn, token: string): void {
    this.send(c, { t: 'welcome', you: c.slot, token, room: this.state() });
    if (this.game) this.send(c, this.startMsg());
  }

  private startMsg(): ServerMsg {
    const g = this.game!;
    return { t: 'start', mode: g.mode, rules: g.rules, names: g.players.map((p) => p.name), bots: g.players.map((p) => p.bot) };
  }

  private syncRoom(): void { if (this.meta) this.broadcast({ t: 'room', room: this.state() }); }

  private pickHost(): void {
    const m = this.meta!;
    const cur = m.seats.find((s) => s.token === m.host);
    if (cur && this.connected(cur.slot)) return;
    // 房主離線超過緩衝時間才移交
    if (cur && Date.now() - (this.left.get(cur.token) ?? 0) < 6000) return;
    const next = m.seats.find((s) => this.connected(s.slot));
    if (next) m.host = next.token; else if (!cur) m.host = '';
  }

  /** 清掉大廳中離線過久的座位 */
  private sweep(): void {
    const m = this.meta;
    if (!m || this.game) return;
    const now = Date.now();
    for (const s of m.seats) if (!this.connected(s.slot) && !this.left.has(s.token)) this.left.set(s.token, now);
    m.seats = m.seats.filter((s) => this.connected(s.slot) || now - this.left.get(s.token)! < LOBBY_GRACE);
    this.pickHost();
  }

  private drop(c: Conn): void {
    if (!this.conns.delete(c.ws) || !this.meta || !c.joined) return;
    if (!c.spectator) {
      const s = this.meta.seats.find((q) => q.slot === c.slot);
      if (s) this.left.set(s.token, Date.now());
      const p = this.game?.players[c.slot];
      if (p) p.connected = false;
      if (this.conns.size) {
        for (const ms of [6500, LOBBY_GRACE + 500]) setTimeout(() => { if (this.meta) { this.sweep(); this.pickHost(); void this.save(); this.syncRoom(); } }, ms);
      }
    }
    this.syncRoom();
    if (!this.conns.size && !this.game) this.stop();
  }

  private start(): void {
    const m = this.meta!;
    this.sweep();
    for (const s of m.seats) if (!this.connected(s.slot)) m.seats = m.seats.filter((q) => q !== s);
    const n = m.mode === 'duel' ? 2 : 4;
    const fill = m.mode === 'solo' || m.fillBots;
    // 沒有補電腦時壓縮座位編號,避免出現空角色
    if (!fill) m.seats.forEach((s, i) => { const c = [...this.conns.values()].find((q) => q.joined && !q.spectator && q.slot === s.slot); s.slot = i; if (c) { c.slot = i; } });
    const seats = [];
    let bot = 0;
    for (let i = 0; i < n; i++) {
      const s = m.seats.find((q) => q.slot === i);
      if (s) seats.push({ name: s.name, bot: false });
      else if (fill) seats.push({ name: BOT_NAMES[bot++], bot: true, difficulty: m.difficulty });
    }
    const test = this.testSeconds;
    this.results = null;
    this.game = test ? new Game(m.mode, seats, Math.random, 'timed', test) : new Game(m.mode, seats);
    for (const s of m.seats) s.ready = false;
    void this.save();
    for (const c of this.conns.values()) if (c.joined && !c.spectator) this.send(c, { t: 'welcome', you: c.slot, token: m.seats.find((s) => s.slot === c.slot)?.token ?? '', room: this.state() });
    this.syncRoom();
    this.broadcast(this.startMsg());
    this.last = Date.now(); this.acc = 0;
    this.stop();
    this.timer = setInterval(() => this.loop(), 1000 / 60);
  }

  private stop(): void { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  private loop(): void {
    const g = this.game;
    if (!g) { this.stop(); return; }
    const now = Date.now();
    this.acc += Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    while (this.acc >= DT && g.phase !== 'over') {
      this.acc -= DT;
      g.step();
      const ev = g.drain();
      if (ev.length) this.broadcast({ t: 'ev', k: g.tick, ev });
      if (g.tick % SNAPSHOT_EVERY === 0 && this.acc < DT * SNAPSHOT_EVERY) this.snapshot(g);
    }
    if (g.phase === 'over') {
      this.snapshot(g);
      this.results = g.results(); this.game = null; this.stop();
      this.syncRoom();
    } else if (!this.conns.size && now - Math.max(0, ...this.left.values()) > 30_000) {
      // 所有人都離開超過 30 秒,放棄這場
      this.game = null; this.stop();
    }
  }

  private snapshot(g: Game): void {
    let shared: ArrayBuffer | null = null;
    for (const c of this.conns.values()) {
      if (!c.joined) continue;
      if (c.spectator) this.send(c, (shared ??= encodeSnapshot(g, -1)));
      else this.send(c, encodeSnapshot(g, c.slot));
    }
  }
}
