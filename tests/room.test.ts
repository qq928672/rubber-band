import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomCore, type Sock } from '../server/roomCore';
import { PLAYLIST, drawRules, nextRules } from '../shared/config';
import { decodeSnapshot, type RoomState, type ServerMsg } from '../shared/protocol';

class Fake implements Sock {
  binaryType = ''; bufferedAmount = 0; msgs: ServerMsg[] = []; snaps: ArrayBuffer[] = []; closed = false; private h: Record<string, ((e: never) => void)[]> = {};
  send(d: string | ArrayBuffer): void { if (typeof d === 'string') this.msgs.push(JSON.parse(d) as ServerMsg); else this.snaps.push(d); }
  close(): void { this.closed = true; }
  addEventListener(t: string, f: (e: never) => void): void { (this.h[t] ??= []).push(f); }
  emit(t: string, e: unknown = {}): void { for (const f of this.h[t] ?? []) f(e as never); }
  say(m: object): void { this.emit('message', { data: JSON.stringify(m) }); }
  get room(): RoomState { return [...this.msgs].reverse().flatMap((m) => (m.t === 'room' || m.t === 'welcome' ? [m.room] : []))[0]; }
  get starts(): string[] { return this.msgs.flatMap((m) => (m.t === 'start' ? [m.rules] : [])); }
}
const store = { save: async () => undefined, clear: async () => undefined, alarm: async () => undefined };
async function open(pick: 'survival' | 'bomb' | 'random' | 'each', n = 2, dev = false, test = 1) {
  const core = new RoomCore(store, null, test, dev); await core.init('ABCD', 'duel', pick); const ps = Array.from({ length: n }, () => new Fake());
  for (const [i, p] of ps.entries()) { core.accept(p); p.say({ t: 'join', role: 'player', name: `P${i}` }); } return { core, ps };
}
const begin = (ps: Fake[]) => { for (const p of ps) p.say({ t: 'ready', v: true }); ps[0].say({ t: 'start' }); };

describe('房間', () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

  it('玩法清單:指定、輪流與隨機', () => {
    expect([0, 1, 2, 3].map((r) => nextRules('each', r))).toEqual(['survival', 'bomb', 'survival', 'bomb']); expect(nextRules('random', 0)).toBeNull(); expect(drawRules('bomb', 5)).toBe('bomb');
    expect(new Set(Array.from({ length: 60 }, () => drawRules('random', 0)))).toEqual(new Set(PLAYLIST));
  });
  it('各玩一遍:按再來一局就換下一種,房主才能改玩法', async () => {
    const { ps } = await open('survival'); ps[1].say({ t: 'opts', pick: 'bomb' }); expect(ps[0].room.pick).toBe('survival'); ps[0].say({ t: 'opts', pick: 'each' }); expect(ps[1].room.pick).toBe('each'); ps[0].say({ t: 'opts', pick: '亂填' }); expect(ps[1].room.pick).toBe('each');
    begin(ps); vi.advanceTimersByTime(20000); expect(ps[0].room.status).toBe('result'); expect(ps[0].room.next).toBe('bomb'); for (const p of ps) p.say({ t: 'again' }); expect(ps[0].starts.at(-1)).toBe('bomb'); expect(ps[1].room.rules).toBe('bomb'); expect(ps[1].room.next).toBe('survival');
  });
  it('每秒 30 個快照、60 步物理,不受計時器誤差影響', async () => {
    const { ps } = await open('bomb', 2, false, 60); begin(ps); vi.advanceTimersByTime(1000); const a = ps[0].snaps.length, t0 = decodeSnapshot(ps[0].snaps[a - 1])!.tick; vi.advanceTimersByTime(10000); const n = ps[0].snaps.length - a, t1 = decodeSnapshot(ps[0].snaps.at(-1)!)!.tick;
    expect(n).toBeGreaterThan(296); expect(n).toBeLessThan(304); expect(t1 - t0).toBeGreaterThan(594); expect(t1 - t0).toBeLessThan(606);
  });
  it('網路塞住的人不再堆積快照,暢通後直接拿到最新狀態', async () => {
    const { ps } = await open('bomb', 2, false, 60); begin(ps); vi.advanceTimersByTime(500); ps[1].bufferedAmount = 99999; const n = ps[1].snaps.length, m = ps[0].snaps.length; vi.advanceTimersByTime(1000); expect(ps[1].snaps.length).toBe(n); expect(ps[0].snaps.length).toBeGreaterThan(m + 25); ps[1].bufferedAmount = 0; vi.advanceTimersByTime(70); expect(decodeSnapshot(ps[1].snaps.at(-1)!)!.tick).toBe(decodeSnapshot(ps[0].snaps.at(-1)!)!.tick);
  });
  it('所有人斷線就暫停比賽,回來接著打;超過 30 秒才放棄並可回收', async () => {
    const { core, ps } = await open('bomb', 2, false, 60); begin(ps); vi.advanceTimersByTime(4000); const tick = decodeSnapshot(ps[0].snaps.at(-1)!)!.tick, tok = ps[0].msgs.flatMap((m) => (m.t === 'welcome' && m.token ? [m.token] : [])).at(-1); for (const p of ps) p.emit('close'); vi.advanceTimersByTime(8000);
    const q = new Fake(); core.accept(q); q.say({ t: 'join', role: 'player', name: 'P0', token: tok }); vi.advanceTimersByTime(1200); const t = decodeSnapshot(q.snaps[0])!.tick; expect(t - tick).toBeLessThan(10); expect(core.idle).toBe(false);
    q.emit('close'); vi.advanceTimersByTime(32000); expect(core.idle).toBe(true); vi.advanceTimersByTime(60000); expect(core.idleFor(Date.now())).toBeGreaterThan(55000);
  });
  it('房間狀態沒變不重送;測試用干擾指令預設不接受', async () => {
    const { ps } = await open('bomb', 2, false, 60); begin(ps); vi.advanceTimersByTime(4000); const n = ps[1].msgs.filter((m) => m.t === 'room').length; ps[0].say({ t: 'opts', pick: 'bomb' }); ps[0].say({ t: 'dev', jam: 'fog' }); vi.advanceTimersByTime(200); expect(ps[1].msgs.filter((m) => m.t === 'room').length).toBe(n); expect(decodeSnapshot(ps[1].snaps.at(-1)!)!.bomb!.jam).toBeNull();
    const d = await open('bomb', 2, true, 60); begin(d.ps); vi.advanceTimersByTime(4000); d.ps[1].say({ t: 'dev', jam: 'ink' }); vi.advanceTimersByTime(100); expect(decodeSnapshot(d.ps[0].snaps.at(-1)!)!.bomb!.jam).toMatchObject({ kind: 'ink', target: 1 });
  });
});
