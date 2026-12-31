import { describe, expect, it } from 'vitest';
import { BAL, ITEMS, MAPS, ITEM_KINDS, type ItemKind, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { navFor } from '../shared/ai';
import { pushOut } from '../shared/physics';
import { decodeSnapshot, encodeSnapshot } from '../shared/protocol';
import { Game, newBody, stepBody, type GameEvent, type Item } from '../shared/sim';
import { cmd, duel, faceOff, rng, shoot } from './util';

/** 直接讓玩家吃到指定道具 */
const give = (g: Game, id: number, k: ItemKind) => (g as unknown as { take(p: unknown, i: Item): void }).take(g.players[id], { id: 1, k, x: 0, y: 0, z: 0, air: 0 });
const ready = () => { const g = duel(), f = faceOff(g, 5); return { g, ...f }; };

describe('道具', () => {
  for (const map of MAPS) for (const m of ['duel', 'ffa'] as Mode[]) it(`${map} ${m}:出現點都走得到、不在牆裡、左右對稱`, () => {
    const a = buildArena(m, map), n = navFor(a), P = n.itemPads; expect(P.length).toBeGreaterThanOrEqual(ITEMS.max[m] + 2);
    for (const p of P) {
      const q = { x: p.x, z: p.z }; pushOut(q, BAL.playerRadius, a, p.y); expect(Math.hypot(q.x - p.x, q.z - p.z), `${p.x},${p.z}`).toBeLessThan(1e-6);
      const mz = a.spawns[0].z + a.spawns[1].z; expect(P.some((o) => Math.hypot(o.x + p.x, o.z + p.z - mz) <= 1.01), `${p.x},${p.z} 沒有對稱點`).toBe(true); for (const s of a.spawns) expect(n.reachable({ x: s.x, y: 0, z: s.z }, p)).toBe(true);
    }
  });
  it('定時出現、不超過上限,空投落地前吃不到,落地後走過去就會吃到', () => {
    const q = duel(); q.itemsOn = true; while (!q.items.length) q.step(); expect(q.drain().some((e) => e.e === 'drop')).toBe(true); const f = q.items[0]; for (let i = 0; i < 60; i++) { Object.assign(q.players[0], { x: f.x, y: f.y, z: f.z }); q.step(); } expect(q.items.length).toBe(1); for (let i = 0; i < 170; i++) { Object.assign(q.players[0], { x: f.x, y: f.y, z: f.z }); q.step(); } expect(q.items.length).toBe(0);
    const g = duel(); g.itemsOn = true; for (let i = 0; i < 60 * 30; i++) g.step(); expect(g.items.length).toBe(ITEMS.max.duel);
    const t = g.items[0], p = g.players[0]; Object.assign(p, { x: t.x, y: t.y, z: t.z }); g.drain(); g.step(); expect(g.drain().some((e) => e.e === 'take' && e.v === 0 && e.k === t.k)).toBe(true); expect(g.items.some((i) => i.id === t.id)).toBe(false);
  });
  it('護貝膜擋下傷害與擊退,時間到就失效', () => {
    const { g, b, yaw } = ready(); give(g, 1, 'shield'); const ev = shoot(g, yaw, 20, 30); expect(ev.some((e) => e.e === 'block')).toBe(true); expect(b.hp).toBe(100); expect(b.kx).toBe(0);
    for (let i = 0; i < 180; i++) g.step(); shoot(g, yaw, 20, 30); expect(b.hp).toBeLessThan(100);
  });
  it('跳跳糖變快、強力膠讓對手變慢、抽抽樂可能害到自己', () => {
    const run = (k: 'fast' | 'slow' | null) => { const p = newBody(), a = buildArena('ffa'); Object.assign(p, { x: -10, z: a.z1 - 1.2, yaw: -Math.PI / 2 }); if (k) p[k] = 9; const x = p.x; for (let i = 0; i < 40; i++) stepBody(p, cmd(i + 1, { yaw: p.yaw, mz: 1 }), a, false, false); return p.x - x; };
    expect(run('fast')).toBeGreaterThan(run(null) * 1.25); expect(run('slow')).toBeLessThan(run(null) * 0.65);
    const g = duel(); give(g, 0, 'glue'); expect(g.players[1].slow).toBeGreaterThan(0); expect(g.players[0].slow).toBe(0);
    const seen = new Set<string>(); for (let i = 0; i < 300; i++) give(g, 0, 'mystery'); for (const e of g.drain()) if (e.e === 'take') seen.add(e.g); expect(seen.size).toBe(10); expect(seen.has('stuck')).toBe(true);
  });
  it('三連發一次三條、特大號更痛更會推、超級彈力反彈超過兩次且傷害不減', () => {
    const count = (ev: GameEvent[]) => ev.filter((e) => e.e === 'shot').length;
    const a = ready(); give(a.g, 0, 'triple'); expect(count(shoot(a.g, a.yaw, 10, 40))).toBe(3); expect(a.a.ammoN).toBe(2); expect(a.a.shots).toBe(1);
    const n = ready(), h = ready(); give(h.g, 0, 'giant'); const kick = (r: ReturnType<typeof ready>) => shoot(r.g, r.yaw, 60, 30).find((e) => e.e === 'hit') as Extract<GameEvent, { e: 'hit' }>; const x = kick(n), y = kick(h); expect(y.d).toBeGreaterThan(x.d); expect(Math.abs(y.k[0])).toBeGreaterThan(Math.abs(x.k[0]) * 1.5);
    const c = duel(); give(c, 0, 'bouncy'); const r = rng(4); let most = 0, s = 0; for (let k = 0; k < 40; k++) { c.players[0].ammo = 3; c.players[0].ammoN = 2; const yaw = r() * 6.28; for (let i = 0; i < 90; i++) { c.push(0, cmd(++s, { yaw, btn: i < 50 ? 1 : 0 })); c.step(); for (const b of c.bands) most = Math.max(most, b.bounces); } } expect(most).toBeGreaterThan(2); expect(most).toBeLessThanOrEqual(ITEMS.bouncyBounces);
  });
  it('OK 繃不超過上限、隱形出手即現形、換座位互換位置與高度', () => {
    const { g, a, b, yaw } = ready(); a.hp = 80; give(g, 0, 'heal'); expect(a.hp).toBe(100); give(g, 0, 'ghost'); expect(a.ghost).toBeGreaterThan(4); shoot(g, yaw, 5, 2); expect(a.ghost).toBe(0);
    Object.assign(b, { x: 0, y: 3, z: 0 }); const ax = a.x, az = a.z; give(g, 0, 'swap'); expect([a.x, a.y, a.z]).toEqual([0, 3, 0]); expect([b.x, b.y, b.z]).toEqual([ax, 0, az]); g.step(); expect(a.y).toBe(3);
  });
  it('快照完整帶出道具與效果,預測結果一致', () => {
    const g = duel(); g.dropItem(ITEM_KINDS[4]); expect(g.items.length).toBe(1); give(g, 0, 'fast'); give(g, 0, 'triple'); give(g, 1, 'ghost');
    const s = decodeSnapshot(encodeSnapshot(g, 0))!; expect(s.items).toEqual(g.items.map((i) => ({ ...i, air: expect.closeTo(i.air, 1) }))); expect(s.players[0]).toMatchObject({ fast: true, slow: false, ammo: 1 }); expect(s.players[1].ghost).toBe(true); expect(s.self!.body).toMatchObject({ ammo: 1, ammoN: 3 }); expect(s.self!.body.fast).toBeCloseTo(ITEMS.fastSeconds, 4);
    expect(decodeSnapshot(encodeSnapshot(g, -1))!.items.length).toBe(1);
  });
  it('AI 會去搶道具,且各種道具都有人吃到', () => {
    const n: Record<string, number> = {}; let time = 0; for (let m = 0; m < 30; m++) { const g = new Game('solo', [0, 1, 2, 3].map(() => ({ name: '', bot: true })), rng(900 + m)); while (g.phase !== 'over' && g.time < 600) { g.step(); for (const e of g.drain()) if (e.e === 'take') n[e.g] = (n[e.g] ?? 0) + 1; } expect(g.phase).toBe('over'); time += g.time; }
    const t = Object.values(n).reduce((a, b) => a + b, 0); console.log('AI 30 場吃到道具', t, JSON.stringify(n), '平均每場秒數', (time / 30).toFixed(0)); expect(t).toBeGreaterThan(60); expect(Object.keys(n).length).toBeGreaterThanOrEqual(9);
  });
});
