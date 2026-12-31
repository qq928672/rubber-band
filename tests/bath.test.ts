import { describe, expect, it } from 'vitest';
import { BAL, DT, MAPS, mapFor, type Mode, type Rules } from '../shared/config';
import { arenaKey, buildArena } from '../shared/arena';
import { inSink, overWater, walkClear } from '../shared/physics';
import { Game, newBody, stepBody } from '../shared/sim';
import { rng } from './util';

const go = (a = buildArena('ffa', 'bath')) => a;
const walk = (b: ReturnType<typeof newBody>, mx: number, mz: number, n: number, a = go()) => { let fell = false; for (let i = 0; i < n; i++) fell = stepBody(b, { seq: 0, mx, mz, yaw: 0, pitch: 0, btn: i % 40 === 5 ? 2 : 0 }, a, false, false).fell || fell; return fell; };

describe('浴室地圖', () => {
  for (const m of ['duel', 'ffa'] as Mode[]) it(`${m}:出生點、掩體 180 度對稱,而且不在水槽裡`, () => {
    const a = buildArena(m, 'bath'), cz = (a.z0 + a.z1) / 2; for (const s of a.spawns) { expect(inSink(a, s.x, s.z, 1)).toBe(false); expect(a.spawns.some((q) => Math.abs(q.x + s.x) < 0.01 && Math.abs(q.z + s.z - 2 * cz) < 0.7)).toBe(true); }
    for (const w of a.wet) for (const s of a.spawns) expect(Math.hypot(w.x - s.x, w.z - s.z)).toBeGreaterThan(w.r - 1.5);
  });
  it('自己走或翻滾都不會掉進水槽,從任何方向、橋上也一樣', () => {
    const a = go(); for (let i = 0; i < 24; i++) { const t = (i / 24) * 6.283, b = Object.assign(newBody(), { x: Math.cos(t) * 8.6, z: Math.sin(t) * 5.6 }); const L = Math.hypot(b.x, b.z); expect(walk(b, -b.x / L, b.z / L, 150)).toBe(false); expect(inSink(a, b.x, b.z)).toBe(false); }
    for (const x of [-7, -3, 0, 4]) for (const mz of [-1, 1]) for (const mx of [-0.6, 0, 0.6]) { const b = Object.assign(newBody(), { x, y: 3.02, z: 0 }); expect(walk(b, mx, mz, 160)).toBe(false); expect(overWater(a, b.x, b.z, b.y)).toBe(false); }
  });
  it('走牙刷橋可以從一側高台過到另一側', () => { const b = Object.assign(newBody(), { x: -10.5, y: 3, z: 0 }); let low = 9; const a = go(); for (let i = 0; i < 230; i++) { stepBody(b, { seq: 0, mx: 1, mz: 0, yaw: 0, pitch: 0, btn: 0 }, a, false, false); low = Math.min(low, b.y); } expect(b.x).toBeGreaterThan(9); expect(low).toBeGreaterThan(2.9); });
  it('被重擊會掉進水裡出局,算最後打到的人擊倒', () => {
    const g = new Game('ffa', ['a', 'b', 'c', 'd'].map((name) => ({ name, bot: false })), rng(3), 'survival', undefined, 'bath'); g.itemsOn = false; while (g.phase === 'countdown') g.step(); const p = g.players[0]; Object.assign(p, { x: 0.8, z: 5.2, kz: -11, lastHitBy: 1, lastHitTick: g.tick }); g.drain(); let ko: { k: number; fall: boolean } | null = null, t = 0;
    while (!ko && t++ < 180) { g.step(); for (const e of g.drain()) if (e.e === 'ko' && e.v === 0) ko = e; } expect(ko).toMatchObject({ k: 1, fall: true }); expect(t * DT).toBeLessThan(1.5); expect(inSink(g.arena, p.x, p.z)).toBe(true);
  });
  it('傳炸彈和貓咪模式被推也不會落水', () => { const b = Object.assign(newBody(), { x: 0.8, z: 5.2, kz: -12, tag: true }); expect(walk(b, 0, 1, 60)).toBe(false); expect(b.falling).toBe(false); });
  it('泡沫水會打滑:放手後滑得比較遠,但推得動', () => {
    const a = go(), w = a.wet[2], slide = (x: number, z: number) => { const b = Object.assign(newBody(), { x, z, vx: BAL.moveSpeed }); walk(b, 0, 0, 1); for (let i = 0; i < 40; i++) stepBody(b, { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0 }, a, false, false); return b.x - x; };
    expect(slide(w.x - 1.8, w.z)).toBeGreaterThan(slide(-20, 14.6) * 2); const b = Object.assign(newBody(), { x: w.x - 1, z: w.z }); walk(b, 1, 0, 40); expect(b.x - w.x).toBeGreaterThan(0.8);
  });
  it('貼地路線不會穿過水槽,走橋可以', () => { const a = go(); expect(walkClear(a, -9, 0.3, 1, 9, 0.3, 1, 0.4)).toBe(false); expect(walkClear(a, -9, 3.5, 0, 9, 3.5, 0, 0.4)).toBe(true); });
  it('輪流:每局換一張,兩張都會玩到;不同地圖分開快取', () => { expect([0, 1, 2, 3].map((i) => mapFor('turn', i))).toEqual(['bath', 'desk', 'bath', 'desk']); expect(mapFor('desk', 3)).toBe('desk'); expect(new Set(MAPS.flatMap((m) => (['duel', 'ffa'] as Mode[]).map((k) => arenaKey(buildArena(k, m))))).size).toBe(4); });
  for (const rules of ['survival', 'bomb', 'cat'] as Rules[]) it(`電腦玩家在浴室不會卡住:${rules}`, () => {
    let stuck = 0, high = 0, n = 0, falls = 0, done = 0;
    for (let k = 0; k < 4; k++) {
      const g = new Game('ffa', ['a', 'b', 'c', 'd'].map((name) => ({ name, bot: true })), rng(50 + k), rules, undefined, 'bath'), at = g.players.map((p) => ({ x: p.x, z: p.z, t: 0 }));
      for (let i = 0; i < 60 * 150 && g.phase !== 'over'; i++) { g.step(); for (const e of g.drain()) if (e.e === 'fall') falls++; if (g.frozen) continue; g.players.forEach((p, j) => { const q = at[j]; n++; if (p.y > 2) high++; if (!p.alive || p.stun > 0 || Math.hypot(p.x - q.x, p.z - q.z) > 1) { q.x = p.x; q.z = p.z; q.t = 0; } else if (++q.t === 60 * 7) stuck++; }); }
      if (g.phase === 'over') done++;
    }
    console.log(`浴室 ${rules}:卡住 ${stuck}、在高處 ${((high / n) * 100).toFixed(1)}%、落水或落桌 ${falls}、打完 ${done}/4`); expect(stuck).toBeLessThanOrEqual(1); expect(done).toBe(4);
  });
});
