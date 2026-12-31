import type { MapId, MapPick, Mode, Pick, Rules } from '../../../shared/config';
import { decodeSnapshot, type ClientMsg, type RoomState, type ServerMsg, type Snapshot } from '../../../shared/protocol';
import type { GameEvent } from '../../../shared/sim';

/** 前端與伺服器分開部署(例如 Cloudflare Pages + Worker)時,以 VITE_API_ORIGIN 指定伺服器。 */
const API = (import.meta.env.VITE_API_ORIGIN as string | undefined)?.replace(/\/$/, '') ?? '';
const wsOrigin = () => (API || location.origin).replace(/^http/, 'ws');

export async function createRoom(mode: Mode, pick: Pick = 'survival', map: MapPick = 'desk'): Promise<string> {
  const r = await fetch(`${API}/api/rooms`, { method: 'POST', body: JSON.stringify({ mode, pick, map }) });
  if (!r.ok) throw new Error('建立房間失敗');
  return ((await r.json()) as { code: string }).code;
}
let origin: Promise<string> | null = null;
/** 給 QR Code 用的網址來源:在 localhost 開局時改用區網 IP */
export function shareOrigin(): Promise<string> {
  return (origin ??= (async () => {
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) {
      try { const i = (await (await fetch(`${API}/api/info`)).json()) as { lanOrigin: string | null }; if (i.lanOrigin) return i.lanOrigin; } catch { /* 沿用目前網址 */ }
    }
    return location.origin;
  })());
}

export type LinkState = 'connecting' | 'open' | 'retry' | 'closed';
export interface RoomHooks {
  welcome(you: number, room: RoomState): void; room(r: RoomState): void; start(mode: Mode, names: string[], bots: boolean[], rules: Rules, map: MapId): void;
  snap(s: Snapshot): void; events(k: number, ev: GameEvent[]): void; error(code: string, msg: string): void; link(s: LinkState): void;
}
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 無痕模式 */ } } };

/** WebSocket 房間連線:自動重連、延遲量測。 */
export class RoomClient {
  ping = 0; bytesIn = 0;
  readonly code: string; private role: 'player' | 'spectator'; private name: string; private h: RoomHooks;
  private ws: WebSocket | null = null; private tries = 0; private dead = false; private timer = 0; private beat = 0; private lastMsg = 0;

  constructor(code: string, role: 'player' | 'spectator', name: string, h: RoomHooks) {
    this.code = code; this.role = role; this.name = name; this.h = h; this.open();
    this.beat = window.setInterval(() => {
      this.send({ t: 'ping', c: performance.now() });
      // 行動網路切換時 socket 可能假死:6 秒沒訊息就主動重連
      if (this.ws?.readyState === 1 && performance.now() - this.lastMsg > 6000) this.ws.close();
    }, 1000);
    addEventListener('online', this.kick); document.addEventListener('visibilitychange', this.kick);
  }
  private kick = (): void => { if (!document.hidden && !this.dead && (!this.ws || this.ws.readyState > 1)) { clearTimeout(this.timer); this.tries = 0; this.open(); } };
  private key(): string { return `rf-token-${this.code}`; }

  private open(): void {
    if (this.dead || (this.ws && this.ws.readyState < 2)) return;
    this.h.link(this.tries ? 'retry' : 'connecting');
    // 伺服器正在喚醒時連線可能一直卡著:20 秒沒接通就換一條
    const stuck = window.setTimeout(() => { if (this.ws?.readyState === 0) this.ws.close(); }, 20000);
    const ws = new WebSocket(`${wsOrigin()}/api/rooms/${this.code}/ws`); this.ws = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => { clearTimeout(stuck); this.lastMsg = performance.now(); this.send({ t: 'join', role: this.role, name: this.name, token: this.role === 'player' ? store.get(this.key()) ?? undefined : undefined }); };
    ws.onmessage = (e) => {
      this.lastMsg = performance.now();
      if (typeof e.data !== 'string') { const b = e.data as ArrayBuffer; this.bytesIn += b.byteLength; const s = decodeSnapshot(b); if (s) this.h.snap(s); return; }
      this.bytesIn += e.data.length;
      const m = JSON.parse(e.data) as ServerMsg;
      switch (m.t) {
        case 'welcome': this.tries = 0; if (m.token) store.set(this.key(), m.token); this.h.link('open'); this.h.welcome(m.you, m.room); break;
        case 'room': this.h.room(m.room); break;
        case 'start': this.h.start(m.mode, m.names, m.bots, m.rules, m.map); break;
        case 'ev': this.h.events(m.k, m.ev); break;
        case 'pong': this.ping = this.ping ? this.ping * 0.7 + (performance.now() - m.c) * 0.3 : performance.now() - m.c; break;
        case 'err': this.close(); this.h.error(m.code, m.msg); break;
      }
    };
    ws.onclose = () => { if (this.dead || this.ws !== ws) return; this.ws = null; this.tries++; this.h.link('retry'); this.timer = window.setTimeout(() => this.open(), Math.min(4000, 300 * 1.7 ** this.tries)); };
  }
  send(m: ClientMsg): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  sendInput(b: ArrayBuffer): void { if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 4096) this.ws.send(b); }
  /** 測試斷線重連用 */
  dropForTest(): void { this.ws?.close(); }
  close(): void { this.dead = true; clearTimeout(this.timer); clearInterval(this.beat); removeEventListener('online', this.kick); document.removeEventListener('visibilitychange', this.kick); this.ws?.close(); this.h.link('closed'); }
  leave(): void { this.send({ t: 'leave' }); setTimeout(() => this.close(), 60); this.dead = true; }
}
