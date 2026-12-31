import { describe, expect, it } from 'vitest';
import { BAL, BOMB, JAM, DT, rushScale, type Difficulty, type Mode } from '../shared/config';
import { BTN_DODGE, BTN_FIRE, Game, newBody, stepBody, type GameEvent } from '../shared/sim';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol';
import { cmd, rng } from './util';

const open = { z: -13.4 }; // 沒有遮蔽的走道
function make(n = 2, seed = 1, mode: Mode = n === 2 ? 'duel' : 'ffa') {
  const g = new Game(mode, Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: false })), rng(seed), 'bomb');
  while (g.phase === 'countdown') g.step();
  g.drain(); return g;
}
function place(g: Game, i: number, x: number, z: number, yaw = 0, y = 0) { const p = g.players[i]; Object.assign(p, { x, y, z, yaw, vx: 0, vz: 0, kx: 0, kz: 0 }); p.hx.fill(x); p.hy.fill(y); p.hz.fill(z); }
const seq = [0, 0, 0, 0];
function run(g: Game, ticks: number, btn: (i: number, t: number) => { btn?: number; yaw?: number; mx?: number; mz?: number } = () => ({})) {
  const ev: GameEvent[] = [];
  for (let t = 0; t < ticks && g.phase !== 'over'; t++) { g.players.forEach((p, i) => { if (!p.bot) g.push(i, cmd(++seq[i], { yaw: p.yaw, ...btn(i, t) })); }); g.step(); ev.push(...g.drain()); expect(g.players.filter((p) => p.bomb).length).toBeLessThanOrEqual(1); }
  return ev;
}
const tap = (who: number) => (i: number, t: number) => ({ btn: i === who && t < 3 ? BTN_FIRE : 0 });
const E = -Math.PI / 2, W = Math.PI / 2;
/** 雙人場地裡一段空曠的直線 */
const LANE = -3.6;

describe('炸彈傳遞', () => {
  it('開始後隨機選出一名持有者,引信 10~20 秒,最後 5 秒才公開', () => {
    const first = new Set<number>(); let lo = 99, hi = 0;
    for (let s = 0; s < 60; s++) {
      const g = make(4, s), ev = run(g, 60), give = ev.filter((e) => e.e === 'give'); expect(give.length).toBe(1); first.add((give[0] as { v: number }).v);
      const t0 = g.tick; let shown = -1; while (g.bombView()!.holder >= 0) { const v = g.bombView()!; if (v.left >= 0) { if (shown < 0) shown = v.left; } else expect(shown).toBe(-1); run(g, 1); }
      expect(shown).toBeLessThanOrEqual(BOMB.revealSeconds); expect(shown).toBeGreaterThan(BOMB.revealSeconds - 0.1);
      const sec = (g.tick - t0) * DT; lo = Math.min(lo, sec); hi = Math.max(hi, sec);
    }
    expect(first.size).toBe(4); expect(lo).toBeGreaterThan(8.9); expect(hi).toBeLessThan(20.2); expect(hi - lo).toBeGreaterThan(6);
  });
  it('快照不會洩漏還沒公開的倒數', () => {
    const g = make(); g.setBomb(0, 9); const s = decodeSnapshot(encodeSnapshot(g, 1))!; expect(s.bomb).toMatchObject({ jam: null, holder: 0, left: -1, boom: false, lives: [3, 3], immune: [false, false] });
    g.setBomb(1, 3.25); const q = decodeSnapshot(encodeSnapshot(g, -1))!; expect(q.bomb!.holder).toBe(1); expect(q.bomb!.left).toBeCloseTo(3.25, 3);
    const r = decodeSnapshot(encodeSnapshot(g, 1))!; expect(r.self!.body.bomb).toBe(true); expect(r.self!.body.tag).toBe(true);
    expect(decodeSnapshot(encodeSnapshot(new Game('duel', [{ name: '', bot: false }, { name: '', bot: false }]), 0))!.bomb).toBeNull();
  });
  it('碰到不會自動傳,按下拍擊才傳;引信照走、原持有者 1.5 秒內不會再接到', () => {
    const g = make(); g.setBomb(0, 12); place(g, 0, -3, LANE, E); place(g, 1, -1.9, LANE, W);
    expect(run(g, 30).some((e) => e.e === 'pass')).toBe(false); expect(g.bombView()!.holder).toBe(0);
    const ev = run(g, 6, tap(0)); expect(ev.filter((e) => e.e === 'pass')).toEqual([expect.objectContaining({ f: 0, v: 1 })]); expect(g.bombView()).toMatchObject({ holder: 1, immune: [true, false] });
    run(g, 20); expect(run(g, 10, tap(1)).some((e) => e.e === 'pass')).toBe(false); expect(g.players[0].stun).toBe(0);
    run(g, 60); place(g, 1, -1.9, LANE, W); expect(run(g, 10, tap(1)).some((e) => e.e === 'pass')).toBe(true);
    run(g, 60 * 12, () => ({})); expect(g.players[0].lives).toBe(2); expect(g.tick * DT).toBeLessThan(3 + 12 + 3.5);
  });
  it('太遠、背對、隔牆、高低差太大都傳不到', () => {
    const no = (f: (g: Game) => void) => { const g = make(); g.setBomb(0, 12); place(g, 0, -3, LANE, E); place(g, 1, -1.5, LANE, W); f(g); return run(g, 12, tap(0)).some((e) => e.e === 'pass'); };
    expect(no(() => undefined)).toBe(true);
    expect(no((g) => place(g, 1, -3 + BOMB.passRange + 0.4, LANE))).toBe(false);
    expect(no((g) => place(g, 0, -3, LANE, W))).toBe(false);
    expect(no((g) => place(g, 1, -1.5, LANE, W, 3))).toBe(false);
    // 雙人場地的斜尺:人在兩側,距離夠近但中間隔著尺
    const g = make(), r = g.arena.colliders.find((c) => c.prop === 'ruler')!; g.setBomb(0, 12); const nx = Math.sin(r.yaw), nz = Math.cos(r.yaw);
    place(g, 0, r.x + nx * 0.7, r.z + nz * 0.7, Math.atan2(nx, nz)); place(g, 1, r.x - nx * 0.7, r.z - nz * 0.7);
    expect(Math.hypot(g.players[0].x - g.players[1].x, g.players[0].z - g.players[1].z)).toBeLessThan(BOMB.passRange); expect(run(g, 12, tap(0)).some((e) => e.e === 'pass')).toBe(false);
  });
  it('多人擠在一起:一次拍擊只傳一人,只有持有者能傳,連續傳遞全程只有一顆', () => {
    const g = make(4); g.setBomb(0, 15); place(g, 0, -3, open.z, E); place(g, 1, -1.8, open.z); place(g, 2, -1.9, open.z + 0.95); place(g, 3, -1.9, open.z - 0.95);
    const all = run(g, 14, (_i, t) => ({ btn: t < 3 ? BTN_FIRE : 0 })), p = all.filter((e) => e.e === 'pass'); expect(p.length).toBe(1);
    // 輪流朝最近的人連續拍
    let n = 0; for (let k = 0; k < 40; k++) { const h = g.bombView()!.holder; if (h < 0) break; const me = g.players[h], t = g.players.filter((q) => q.id !== h && q.immune <= 0).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]; if (t) me.yaw = Math.atan2(-(t.x - me.x), -(t.z - me.z)); n += run(g, 8, tap(h)).filter((e) => e.e === 'pass').length; }
    expect(n).toBeGreaterThan(5);
  });
  it('最後一刻拍到算傳出去,由新持有者爆炸;只扣一次命,旁人不受傷', () => {
    const g = make(4); g.setBomb(0, 2.4 * DT); place(g, 0, -3, open.z, E); place(g, 1, -1.8, open.z, W); place(g, 2, -1.8, open.z + 1); place(g, 3, 5, open.z);
    const ev = run(g, 60 * 2, tap(0)); expect(ev.filter((e) => e.e === 'pass').length).toBe(1); expect(ev.filter((e) => e.e === 'boom')).toEqual([expect.objectContaining({ v: 1, l: 2 })]); expect(g.players.map((p) => p.lives)).toEqual([3, 2, 3, 3]); expect(g.players.every((p) => p.hp === BAL.maxHp)).toBe(true);
  });
  it('爆炸後暈眩期間不能動,結束後恢復並重新抽人', () => {
    const g = make(); g.setBomb(0, 2 * DT); place(g, 0, -3, LANE); const ev = run(g, 20); expect(ev.some((e) => e.e === 'boom')).toBe(true); expect(g.players[0].y).toBeGreaterThan(0.5); expect(g.bombView()).toMatchObject({ holder: -1, boom: true });
    run(g, 80); const x = g.players[0].x, z = g.players[0].z; run(g, 30, () => ({ mz: 1 })); expect(Math.hypot(g.players[0].x - x, g.players[0].z - z)).toBeLessThan(0.05);
    const later = run(g, 60, () => ({ mz: 1, yaw: E })); expect(later.filter((e) => e.e === 'give').length).toBe(1); expect(Math.hypot(g.players[0].x - x, g.players[0].z - z)).toBeGreaterThan(1);
  });
  it('翻滾的無敵瞬間拍不到', () => {
    const g = make(); g.setBomb(0, 12); place(g, 0, -3, LANE, E); place(g, 1, -1.6, LANE); g.players[1].inv = 0.3; const ev = run(g, 8, tap(0)); expect(ev.some((e) => e.e === 'pass')).toBe(false); expect(ev.filter((e) => e.e === 'evade').length).toBe(1);
  });
  it('三條命用完出局,最後存活者獲勝', () => {
    const g = make(); const ev: GameEvent[] = []; for (let i = 0; i < 3; i++) { g.setBomb(1, DT); ev.push(...run(g, 60 * 3)); } ev.push(...run(g, 60 * 5));
    expect(ev.filter((e) => e.e === 'boom').map((e) => (e as { l: number }).l)).toEqual([2, 1, 0]); expect(g.phase).toBe('over'); expect(g.results().map((r) => [r.id, r.rank, r.lives])).toEqual([[0, 1, 3], [1, 2, 0]]);
  });
  it('120 秒時間到比剩餘生命,相同並列', () => {
    const g = make(4); g.players[2].lives = 2; g.players[3].lives = 1; let n = 0; while (g.phase !== 'over') { g.setBomb(0, 99); run(g, 1); n++; }
    expect(n * DT).toBeCloseTo(BOMB.matchSeconds, 0); expect(g.results().map((r) => [r.id, r.rank])).toEqual([[0, 1], [1, 1], [2, 3], [3, 4]]);
  });
  it('持有者斷線:收回重抽、不扣命;離線者不會被傳到,過久出局', () => {
    const g = make(4); g.setBomb(0, 12); g.players[0].connected = false; const ev = run(g, 60 * 4); expect(ev.filter((e) => e.e === 'defuse').length).toBe(1); expect(g.bombView()!.holder).toBeGreaterThan(0); expect(g.players[0].lives).toBe(3);
    g.setBomb(1, 30); place(g, 1, -3, open.z, E); place(g, 0, -1.8, open.z); place(g, 2, 8, open.z); place(g, 3, 12, open.z); expect(run(g, 20, tap(1)).some((e) => e.e === 'pass')).toBe(false);
    g.players[0].connected = true; run(g, 30); expect(run(g, 12, tap(1)).some((e) => e.e === 'pass')).toBe(true);
    g.players[2].connected = false; run(g, 60 * 16); expect(g.players[2].alive).toBe(false); expect(g.players[2].lives).toBe(0);
  });
  it('雙人時對手離線:不讓留下的人被炸,對方沒回來就獲勝', () => {
    const g = make(); g.setBomb(0, 5); g.players[1].connected = false; run(g, 60 * 25); expect(g.phase).toBe('over'); expect(g.players[0].lives).toBe(3); expect(g.results()[0].id).toBe(0);
  });
  it('此模式沒有橡皮筋與空投,翻滾照常', () => {
    const g = make(); const ev = run(g, 60 * 9, (_i, t) => ({ btn: (t % 20 < 10 ? BTN_FIRE : 0) | (t === 100 ? BTN_DODGE : 0), mz: 1 })); expect(ev.some((e) => e.e === 'shot' || e.e === 'drop')).toBe(false); expect(g.items.length).toBe(0); expect(ev.some((e) => e.e === 'dodge')).toBe(true);
  });
});

describe('危急加速', () => {
  it('倒數公開前固定 1.05 倍,5/3/1 秒為 1.10/1.15/1.20,之間平滑且不超過上限', () => {
    expect([-1, 20, 5.01, 5, 3, 1, 0].map((l) => +rushScale(l).toFixed(3))).toEqual([1.05, 1.05, 1.05, 1.1, 1.15, 1.2, 1.2]); let last = rushScale(5);
    for (let l = 5; l > 0; l -= DT) { const v = rushScale(l); expect(v - last).toBeGreaterThanOrEqual(-1e-9); expect(v - last).toBeLessThan(0.002); expect(v).toBeLessThanOrEqual(1.2 + 1e-9); last = v; }
  });
  it('實際跑速符合倍率;每一格變化都很小,傳出後平滑降回,新持有者接手目前倍率且倒數不重置', () => {
    const g = make(2, 3); g.setBomb(0, 8); let top = 0, step = 0, prev = 1; const at: Record<string, number> = {};
    for (let t = 0; t < 60 * 7.4; t++) { g.players[0].x = -5; g.players[0].z = LANE; place(g, 1, 6, LANE); run(g, 1, (i) => (i ? {} : { mz: 1, yaw: E })); const p = g.players[0], v = Math.hypot(p.vx, p.vz) / BAL.moveSpeed; top = Math.max(top, v); step = Math.max(step, Math.abs(p.boost - prev)); prev = p.boost; for (const s of [6, 4.7, 2.95, 0.95]) if (Math.abs(8 - (t + 1) * DT - s) < DT / 2) at[s] = v; }
    expect(at[6]).toBeCloseTo(1.05, 2); expect(at[4.7]).toBeCloseTo(1.1, 1); expect(at[2.95]).toBeCloseTo(1.15, 1); expect(at[0.95]).toBeCloseTo(1.2, 1); expect(top).toBeLessThanOrEqual(1.2001); expect(step).toBeLessThanOrEqual(BOMB.rushRate * DT + 1e-9);
    const left = g.bombView()!.left; place(g, 0, -3, LANE, E); place(g, 1, -1.9, LANE, W); expect(run(g, 2, tap(0)).some((e) => e.e === 'pass')).toBe(true); expect(g.bombView()!.left).toBeCloseTo(left - 2 * DT, 5); expect(g.players[1].rush).toBeGreaterThan(1.19); expect(g.players[0].rush).toBe(1); expect(g.players[0].boost).toBeGreaterThan(1.1);
    run(g, 20); expect(g.players[1].boost).toBeGreaterThan(1.05);
  });
  it('只影響跑速:翻滾、跳落、轉向與冷卻都不變;客戶端用快照能算出一模一樣的移動', () => {
    const g = make(2, 5), roll = (b: number) => { const p = { ...newBody(), x: -5, z: LANE, tag: true, boost: b, rush: b }; let d = 0; for (let t = 0; t < 14; t++) { const x = p.x; stepBody(p, cmd(t + 1, { mz: 1, yaw: E, btn: BTN_DODGE }), g.arena, false, false); d += p.dodgeT > 0 ? p.x - x : 0; } return [d, p.dodgeCd]; }; expect(roll(1.2)).toEqual(roll(1));
    g.setBomb(0, 5.4); place(g, 0, -6, LANE, E); run(g, 30, (i) => (i ? {} : { mz: 1 })); const s = decodeSnapshot(encodeSnapshot(g, 0))!.self!.body; for (let t = 0; t < 8; t++) stepBody(s, cmd(t, { mz: 1, yaw: g.players[0].yaw }), g.arena, false, false); run(g, 8, (i) => (i ? {} : { mz: 1 })); expect(Math.abs(s.x - g.players[0].x)).toBeLessThan(0.02);
  });
  it('墨水與煙霧期間照常加速', () => { const f = (jam?: 'ink' | 'fog') => { const g = make(2, 9); g.setBomb(0, 4); place(g, 0, -6, LANE, E); if (jam) g.startJam(jam, jam === 'ink' ? 0 : -1); run(g, 80, (i) => (i ? {} : { mz: 1 })); return g.players[0].x; }; expect(f('ink')).toBeCloseTo(f(), 5); expect(f('fog')).toBeCloseTo(f(), 5); });
});

describe('炸彈傳遞 AI', () => {
  const play = (mode: Mode, d: Difficulty, seed: number) => {
    const n = mode === 'duel' ? 2 : 4, g = new Game(mode, Array.from({ length: n }, () => ({ name: '', bot: true, difficulty: d })), rng(seed), 'bomb'); const s = { pass: 0, boom: 0, slap: 0, evade: 0, dodge: 0, stuck: 0, fast: 0, hold: [] as number[], sec: 0, bunch: 0 }; let since = 0; const at = g.players.map((p) => ({ x: p.x, z: p.z, t: 0 }));
    while (g.phase !== 'over') {
      const was = g.players.map((p) => ({ x: p.x, z: p.z })); g.step(); s.sec += DT;
      for (const e of g.drain()) { if (e.e === 'pass') { s.pass++; s.hold.push((g.tick - since) * DT); since = g.tick; } if (e.e === 'give') since = g.tick; if (e.e === 'boom') s.boom++; if (e.e === 'slap') s.slap++; if (e.e === 'evade') s.evade++; if (e.e === 'dodge') s.dodge++; }
      g.players.forEach((p, i) => { if (!p.alive || g.frozen || p.stun > 0) { at[i].t = 0; return; } s.fast = Math.max(s.fast, Math.hypot(p.x - was[i].x, p.z - was[i].z) / DT); if (Math.hypot(p.x - at[i].x, p.z - at[i].z) > 1.4) at[i] = { x: p.x, z: p.z, t: 0 }; else if (++at[i].t === 60 * 5) s.stuck++; });
    }
    return s;
  };
  it('會追、會傳、會閃,不會卡住或超速,也不會全部擠在一起', () => {
    const rows: string[] = []; let stuck = 0;
    for (const mode of ['solo', 'duel'] as const) for (const d of ['easy', 'normal', 'hard'] as const) {
      const r = Array.from({ length: 8 }, (_, i) => play(mode, d, 40 + i)), sum = (f: (s: (typeof r)[0]) => number) => r.reduce((a, s) => a + f(s), 0), hold = r.flatMap((s) => s.hold).sort((a, b) => a - b);
      stuck += sum((s) => s.stuck); expect(sum((s) => s.pass)).toBeGreaterThan(sum((s) => s.boom)); expect(Math.max(...r.map((s) => s.fast))).toBeLessThan(BAL.dodgeSpeed + BOMB.blastSpeed);
      rows.push(`${mode} ${d}: 每場 ${(sum((s) => s.sec) / 8).toFixed(0)} 秒 傳遞 ${(sum((s) => s.pass) / 8).toFixed(1)} 爆炸 ${(sum((s) => s.boom) / 8).toFixed(1)} 揮空率 ${(1 - sum((s) => s.pass) / Math.max(1, sum((s) => s.slap))).toFixed(2)} 閃過 ${(sum((s) => s.evade) / 8).toFixed(1)} 翻滾 ${(sum((s) => s.dodge) / 8).toFixed(1)} 持有中位數 ${hold[hold.length >> 1]?.toFixed(1)} 秒 卡住 ${sum((s) => s.stuck)}`);
    }
    if (process.env.STATS) throw new Error(rows.join('\n')); expect(stuck).toBe(0);
  }, 60000);
});

describe('隨機干擾事件', () => {
  it('間隔 15~25 秒、兩種各半、同時最多一種;開場與爆炸動畫期間不觸發;墨水與是否持有無關', () => {
    let ink = 0, fog = 0, onHolder = 0; const gaps: number[] = [], who = new Set<number>();
    for (let s = 0; s < 40; s++) {
      const g = make(4, 900 + s); g.players.forEach((p) => { p.lives = 9; }); let last = -1; const t0 = g.tick;
      while (g.phase !== 'over') {
        const before = g.bombView()!; g.step(); const v = g.bombView()!;
        for (const e of g.drain()) if (e.e === 'jam') {
          expect(before.jam).toBeNull(); expect(v.boom).toBe(false); expect((g.tick - t0) * DT).toBeGreaterThan(JAM.first); if (last >= 0) gaps.push((g.tick - last) * DT); last = g.tick;
          if (e.k === 'ink') { ink++; who.add(e.v); if (e.v === v.holder) onHolder++; expect(v.jam!.total).toBeGreaterThanOrEqual(JAM.inkMin); expect(v.jam!.total).toBeLessThanOrEqual(JAM.inkMax); } else { fog++; expect(e.v).toBe(-1); expect(v.jam!.total).toBeGreaterThanOrEqual(JAM.fogMin); expect(v.jam!.total).toBeLessThanOrEqual(JAM.fogMax); }
        }
      }
    }
    const n = ink + fog; expect(n).toBeGreaterThan(150); expect(ink / n).toBeGreaterThan(0.38); expect(ink / n).toBeLessThan(0.62); expect(who.size).toBe(4); expect(onHolder / ink).toBeGreaterThan(0.12); expect(onHolder / ink).toBeLessThan(0.4);
    expect(Math.min(...gaps)).toBeGreaterThan(14.9); expect(gaps.filter((x) => x > 25.1).length / gaps.length).toBeLessThan(0.3); expect(Math.max(...gaps)).toBeLessThan(25 + BOMB.boomSeconds + BOMB.gapSeconds + 0.1);
  });
  it('干擾不影響倒數、速度與傳遞;時間到就恢復,也能由快照完整還原', () => {
    const go = (jam: boolean) => { const g = make(2, 7); g.setBomb(0, 8); place(g, 0, -3, LANE, E); place(g, 1, 4, LANE, W); if (jam) g.startJam('ink', 0); const s = decodeSnapshot(encodeSnapshot(g, 0))!.bomb!.jam; const x = g.players[0].x; run(g, 40, (i) => ({ mz: i ? 0 : 1 })); const moved = g.players[0].x - x; place(g, 0, -3, LANE, E); place(g, 1, -1.6, LANE, W); const ok = run(g, 10, tap(0)).some((e) => e.e === 'pass'); let n = 0; while (g.bombView()!.holder >= 0) { run(g, 1); n++; } return { s, moved, ok, n }; };
    const a = go(false), b = go(true); expect(b.moved).toBeCloseTo(a.moved, 5); expect(b.ok && a.ok).toBe(true); expect(b.n).toBe(a.n); expect(a.s).toBeNull(); expect(b.s).toMatchObject({ kind: 'ink', target: 0 });
    const g = make(4); g.startJam('fog'); expect(decodeSnapshot(encodeSnapshot(g, -1))!.bomb!.jam).toMatchObject({ kind: 'fog', target: -1 }); run(g, 60 * 5 + 2); expect(g.bombView()!.jam).toBeNull();
  });
  it('AI 在墨水與煙霧中追得比較差', () => {
    const score = (jam: 'ink' | 'fog' | null) => { let hold = 0, pass = 0; for (let s = 0; s < 14; s++) { const g = new Game('ffa', Array.from({ length: 4 }, () => ({ name: '', bot: true })), rng(70 + s), 'bomb'); while (g.phase === 'countdown') g.step(); g.players.forEach((p) => { p.lives = 9; }); for (let t = 0; t < 60 * 60; t++) { const v = g.bombView()!; if (jam && v.holder >= 0 && (!v.jam || (jam === 'ink' && v.jam.target !== v.holder))) g.startJam(jam, jam === 'ink' ? v.holder : -1); g.step(); if (v.holder >= 0) hold++; for (const e of g.drain()) if (e.e === 'pass') pass++; } } return (hold / 60) / pass; };
    const clear = score(null), ink = score('ink'), fog = score('fog'); if (process.env.STATS) throw new Error(`每次傳遞平均耗時 正常 ${clear.toFixed(2)} 墨水 ${ink.toFixed(2)} 煙霧 ${fog.toFixed(2)} 秒`);
    expect(ink).toBeGreaterThan(clear * 1.15); expect(fog).toBeGreaterThan(clear * 1.05);
  }, 60000);
});
