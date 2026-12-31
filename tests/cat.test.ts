import { describe, expect, it } from 'vitest';
import { BAL, BOMB, CAT, DT, type Difficulty, type Mode } from '../shared/config';
import { BTN_FIRE, Game, type GameEvent } from '../shared/sim';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol';
import { cmd, rng } from './util';

const seq = [0, 0, 0, 0], Z = -13.4, E = -Math.PI / 2;
function make(n = 4, seed = 1): Game { const g = new Game(n === 2 ? 'duel' : 'ffa', Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: false })), rng(seed), 'cat'); while (g.phase === 'countdown') g.step(); g.drain(); return g; }
function place(g: Game, i: number, x: number, z: number, yaw = 0): void { const p = g.players[i]; Object.assign(p, { x, y: 0, z, yaw, vx: 0, vz: 0 }); p.hx.fill(x); p.hy.fill(0); p.hz.fill(z); }
function run(g: Game, n: number, f: (i: number, t: number) => { btn?: number; yaw?: number; mz?: number } = () => ({})): GameEvent[] { const ev: GameEvent[] = []; for (let t = 0; t < n && g.phase !== 'over'; t++) { g.players.forEach((p, i) => { if (!p.bot) g.push(i, cmd(++seq[i], { yaw: p.yaw, ...f(i, t) })); }); g.step(); ev.push(...g.drain()); } return ev; }
const tap = (...who: number[]) => (i: number, t: number) => ({ btn: who.includes(i) && t < 3 ? BTN_FIRE : 0 });

describe('貓咪感染', () => {
  it('每回合一隻貓,戴頭套期間不能動也不能抓;每人輪流先當', () => {
    const g = make(), first: number[] = []; let ev = run(g, 2);
    for (let r = 1; r <= 4; r++) {
      const e = ev.find((x) => x.e === 'round') as Extract<GameEvent, { e: 'round' }>; expect(e.n).toBe(r); first.push(e.v); expect(g.catView()!.cats.filter(Boolean).length).toBe(1);
      const c = g.players[e.v], x = c.x, z = c.z; run(g, 60, (i) => ({ mz: 1, btn: i === e.v ? BTN_FIRE : 0 })); expect(Math.hypot(c.x - x, c.z - z)).toBeLessThan(0.01); expect(g.catView()!.stage).toBe('hide');
      ev = run(g, Math.ceil((CAT.hideSeconds + CAT.roundSeconds.ffa + CAT.gapSeconds) / DT) - 55);
    }
    expect([...first].sort()).toEqual([0, 1, 2, 3]); run(g, 400); expect(g.phase).toBe('over'); expect(g.results().every((r) => r.score === CAT.safePoints * 3)).toBe(true);
  });
  it('拍到就變成貓並得分;剛變身的人暫時不能動;全部變貓立刻換回合', () => {
    const g = make(); run(g, 2); g.setCats(0); place(g, 0, -3, Z, E); place(g, 1, -1.6, Z, E); place(g, 2, 0.2, Z, E); place(g, 3, 9, Z);
    const ev = run(g, 6, tap(0)); expect(ev.filter((e) => e.e === 'turn')).toEqual([expect.objectContaining({ v: 1, f: 0 })]); expect(g.players[0].score).toBe(CAT.catchPoints); expect(g.catView()!.cats).toEqual([true, true, false, false]);
    expect(run(g, 40, tap(1)).some((e) => e.e === 'turn')).toBe(false); run(g, 40); expect(run(g, 6, tap(1)).filter((e) => e.e === 'turn')).toEqual([expect.objectContaining({ v: 2, f: 1 })]);
    // 貓不能抓貓,也不能抓離太遠的人
    expect(run(g, 60, tap(0, 1)).some((e) => e.e === 'turn')).toBe(false); place(g, 3, g.players[0].x + 1.3, Z); const end = run(g, 6, tap(0)); expect(end.some((e) => e.e === 'turn')).toBe(true); expect(end.find((e) => e.e === 'safe')).toMatchObject({ w: [] }); expect(g.catView()!.stage).toBe('gap');
  });
  it('兩隻貓同時拍同一人:只算一次', () => { const g = make(); run(g, 2); g.setCats(0, 1); place(g, 0, -3, Z, E); place(g, 1, -0.4, Z, -E); place(g, 2, -1.7, Z); place(g, 3, 9, Z); const ev = run(g, 14, tap(0, 1)); expect(ev.filter((e) => e.e === 'turn').length).toBe(1); expect(g.players[0].score + g.players[1].score).toBe(1); });
  it('撐到時間到得 2 分;時間與狀態可由快照完整還原', () => {
    const g = make(); run(g, 2); g.setCats(0); place(g, 0, 14, 10); g.time = 1; const s = decodeSnapshot(encodeSnapshot(g, 0))!; expect(s.bomb).toBeNull(); expect(s.cat).toEqual({ cats: [true, false, false, false], round: 1, rounds: 4, stage: 'hunt', left: 1 }); expect(s.self!.body.cat).toBe(true); expect(s.self!.body.rush).toBeCloseTo(CAT.aloneScale, 5);
    const ev = run(g, 70); expect(ev.find((e) => e.e === 'safe')).toMatchObject({ w: [1, 2, 3] }); expect(g.players.map((p) => p.score)).toEqual([0, 2, 2, 2]); expect(decodeSnapshot(encodeSnapshot(make(2), 1))!.cat!.stage).toBe('gap');
  });
  it('單獨一隻跑得較快,有同伴後放慢;沒有橡皮筋與空投', () => { const g = make(); run(g, 2); g.setCats(0); expect(g.players[0].rush).toBe(CAT.aloneScale); g.setCats(0, 1); expect(g.players[0].rush).toBe(CAT.packScale); expect(g.players[2].rush).toBe(1); expect(run(g, 600, (_i, t) => ({ btn: t % 20 < 9 ? BTN_FIRE : 0 })).some((e) => e.e === 'shot' || e.e === 'drop')).toBe(false); });
  it('貓斷線就換人當;只剩一人在場立即結束,離開的人排最後', () => {
    const g = make(); run(g, 2); g.setCats(0); for (let i = 0; i < 4; i++) place(g, i, -12 + i * 7, i % 2 ? 9 : Z); g.players[0].connected = false; const ev = run(g, 60 * (BOMB.offlineSeconds + 0.5)); expect(ev.filter((e) => e.e === 'turn' && e.f === -1).length).toBe(1);
    const d = make(2); run(d, 10); d.players[1].connected = false; run(d, 60 * 25); expect(d.phase).toBe('over'); expect(d.results()[0].id).toBe(0); expect(d.results()[1].rank).toBe(2);
  });
});

describe('貓咪感染 AI', () => {
  const play = (mode: Mode, d: Difficulty, seed: number) => {
    const n = mode === 'duel' ? 2 : 4, g = new Game(mode, Array.from({ length: n }, () => ({ name: '', bot: true, difficulty: d })), rng(seed), 'cat'), s = { turn: 0, slap: 0, safe: 0, rounds: 0, stuck: 0, first: [] as number[], fast: 0, sec: 0 }; let hunt = 0, got = false; const at = g.players.map((p) => ({ x: p.x, z: p.z, t: 0 }));
    while (g.phase !== 'over') {
      const was = g.players.map((p) => ({ x: p.x, z: p.z, r: g.catView()!.round })); g.step(); s.sec += DT; if (g.catView()!.stage === 'hunt') hunt += DT;
      for (const e of g.drain()) { if (e.e === 'round') { hunt = 0; got = false; } if (e.e === 'turn') { s.turn++; if (!got) { got = true; s.first.push(hunt); } } if (e.e === 'slap') s.slap++; if (e.e === 'safe') { s.rounds++; if (e.w.length) s.safe++; } }
      g.players.forEach((p, i) => { if (g.frozen || p.stun > 0 || g.catView()!.stage === 'gap') { at[i].t = 0; return; } if (was[i].r === g.catView()!.round) s.fast = Math.max(s.fast, Math.hypot(p.x - was[i].x, p.z - was[i].z) / DT); if (Math.hypot(p.x - at[i].x, p.z - at[i].z) > 1.4) at[i] = { x: p.x, z: p.z, t: 0 }; else if (++at[i].t === 60 * 5) s.stuck++; });
    }
    return s;
  };
  it('抓得到也逃得掉,不會卡住', () => {
    const rows: string[] = []; let stuck = 0;
    for (const mode of ['solo', 'duel'] as const) for (const d of ['easy', 'normal', 'hard'] as const) {
      const r = Array.from({ length: 10 }, (_, i) => play(mode, d, 300 + i)), sum = (f: (s: (typeof r)[0]) => number) => r.reduce((a, s) => a + f(s), 0), first = r.flatMap((s) => s.first).sort((a, b) => a - b), safe = sum((s) => s.safe) / sum((s) => s.rounds); stuck += sum((s) => s.stuck);
      expect(Math.max(...r.map((s) => s.fast))).toBeLessThan(BAL.dodgeSpeed + 6); if (!process.env.STATS) { if (mode === 'solo') expect(safe).toBeGreaterThan(0.12); expect(safe).toBeLessThan(0.9); }
      rows.push(`${mode} ${d}: 每場 ${(sum((s) => s.sec) / 10).toFixed(0)} 秒 每回合抓到 ${(sum((s) => s.turn) / sum((s) => s.rounds)).toFixed(1)} 人 有人撐過的回合 ${Math.round(safe * 100)}% 第一次抓到中位數 ${first[first.length >> 1]?.toFixed(1)} 秒 揮空率 ${(1 - sum((s) => s.turn) / sum((s) => s.slap)).toFixed(2)} 卡住 ${sum((s) => s.stuck)}`);
    }
    if (process.env.STATS) throw new Error(rows.join('\n')); expect(stuck).toBe(0);
  }, 60000);
});
