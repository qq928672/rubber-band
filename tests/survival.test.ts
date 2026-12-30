import { describe, expect, it } from 'vitest';
import { BAL } from '../shared/config';
import { BTN_DODGE, BTN_FIRE, Game, type GameEvent } from '../shared/sim';
import { cmd, rng } from './util';

const four = (seed = 3) => { const g = new Game('ffa', [0, 1, 2, 3].map((i) => ({ name: `${i}`, bot: false })), rng(seed)); g.itemsOn = false; while (g.phase === 'countdown') g.step(); g.drain(); return g; };
describe('存活制', () => {
  it('不限時:沒有人出局就不會結束', () => { const g = four(); for (let i = 0; i < 60 * 400; i++) g.step(); expect(g.phase).toBe('play'); expect(g.time).toBeGreaterThan(399); });
  it('擊倒即出局、不重生;剩兩人進入最後對決;剩一人獲勝', () => {
    const g = four(), ev: GameEvent[] = [], run = (n: number) => { for (let i = 0; i < n; i++) { g.step(); ev.push(...g.drain()); } };
    g.forfeit(3); run(200); expect(g.players[3].alive).toBe(false); expect(g.phase).toBe('play');
    g.forfeit(1); run(5); expect(g.phase).toBe('bell'); expect(g.bell).toBe(false); run(300); expect(ev.some((e) => e.e === 'spawn')).toBe(false);
    g.forfeit(2); run(Math.ceil(BAL.endSeconds * 60) + 5); expect(g.phase).toBe('over'); expect(g.results().map((r) => r.id)).toEqual([0, 2, 1, 3]); expect(g.results().map((r) => r.rank)).toEqual([1, 2, 3, 4]);
  });
  it('離線超過時限視為出局,短暫斷線不會', () => { const g = four(); g.players[2].connected = false; for (let i = 0; i < 60 * 14; i++) g.step(); expect(g.players[2].out).toBe(-1); g.players[2].connected = true; g.step(); g.players[2].connected = false; for (let i = 0; i < 60 * 15 + 10; i++) g.step(); expect(g.players[2].out).toBeGreaterThan(0); });
  it('走階梯可登上鉛筆盒與天橋,離開邊緣會落下,橋下可通行', () => {
    const g = four(), p = g.players[0]; let s = p.lastSeq; const walk = (yaw: number, n: number) => { for (let i = 0; i < n; i++) { g.push(0, cmd(++s, { yaw, mz: 1 })); g.step(); } };
    const st = g.arena.colliders.filter((c) => c.prop === 'step').sort((a, b) => a.h - b.h)[0], top = g.arena.colliders.filter((c) => c.prop === 'step' && c.z === st.z).sort((a, b) => b.h - a.h)[0], dir = Math.sign(top.x - st.x);
    Object.assign(p, { x: st.x - dir * 1.6, y: 0, z: st.z }); walk(dir > 0 ? -Math.PI / 2 : Math.PI / 2, 66); expect(p.y).toBeGreaterThanOrEqual(2); Object.assign(p, { x: top.x });
    walk(st.z > 0 ? 0 : Math.PI, 26); expect(p.y).toBe(3); expect(Math.abs(p.z)).toBeLessThan(1.8);
    const br = g.arena.colliders.find((c) => c.prop === 'bridge')!; Object.assign(p, { x: Math.sign(br.x) * 4, z: br.z }); walk(br.x > 0 ? -Math.PI / 2 : Math.PI / 2, 60); expect(p.y).toBeGreaterThanOrEqual(3); expect(Math.abs(p.x)).toBeGreaterThan(9);
    Object.assign(p, { x: br.x, z: br.z }); walk(0, 60); expect(p.y).toBe(0);
    Object.assign(p, { x: br.x, y: 0, z: br.z - 1.6, vx: 0, vz: 0 }); walk(Math.PI, 26); expect(p.y).toBe(0); expect(p.z).toBeGreaterThan(br.z + 0.6);
  });
  it('隨機亂跑 3 分鐘不會卡進牆裡或陷入地板', () => {
    const g = four(), r = rng(77), seq = [0, 0, 0, 0], yaw = [0, 1, 2, 3];
    for (let i = 0; i < 60 * 180; i++) { for (const p of g.players) { if (r() < 0.02) yaw[p.id] = r() * 6.28; g.push(p.id, cmd(++seq[p.id], { yaw: yaw[p.id], mz: 1, mx: r() - 0.5, btn: r() < 0.01 ? BTN_DODGE : r() < 0 ? BTN_FIRE : 0 })); } g.step();
      for (const p of g.players) for (const c of g.arena.colliders) { const dx = p.x - c.x, dz = p.z - c.z, inn = c.shape === 'cyl' ? Math.hypot(dx, dz) < c.hx - 0.05 : Math.abs(c.c * dx - c.s * dz) < c.hx - 0.05 && Math.abs(c.s * dx + c.c * dz) < c.hz - 0.05; if (inn && p.y < c.h - BAL.stepUp - 0.05 && p.y + 1.7 > c.y0 + 0.05) throw new Error(`卡在 ${c.prop} ${p.x},${p.y},${p.z}`); if (p.y < -0.01 && !p.falling) throw new Error('陷入地板'); } }
  });
  it('AI 40 場都會分出勝負', () => { const t: number[] = [], w = [0, 0, 0, 0]; for (let m = 0; m < 40; m++) { const g = new Game('solo', [0, 1, 2, 3].map(() => ({ name: '', bot: true })), rng(500 + m)); while (g.phase !== 'over' && g.time < 600) g.step(); expect(g.phase).toBe('over'); t.push(g.time); w[g.results()[0].id]++; } t.sort((a, b) => a - b); console.log('存活制(含道具)時長 中位', t[20].toFixed(0), '最短', t[0].toFixed(0), '最長', t[39].toFixed(0), '各出生點勝場', w); });
});
