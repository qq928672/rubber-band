import { describe, expect, it } from 'vitest';
import { BAL, DT, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { navFor } from '../shared/ai';
import { bandDamage, launchBand, pushOut, stepBand, type Band } from '../shared/physics';
import { BTN_DODGE, BTN_FIRE, Game, newBody, stepBody, type Cmd, type GameEvent } from '../shared/sim';
import { decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, qAxis, qPitch, qYaw } from '../shared/protocol';
import { cmd, duel, faceOff, rng, shoot } from './util';

describe('對戰規則', () => {
  it('滿蓄力 35、輕點約 10,並造成擊退', () => {
    let g = duel(), f = faceOff(g); let ev = shoot(g, f.yaw, 60);
    let h = ev.find((e) => e.e === 'hit') as Extract<GameEvent, { e: 'hit' }>;
    expect(h.d).toBe(35); expect(h.hp).toBe(65); expect(g.players[1].x).toBeGreaterThan(3);
    g = duel(); f = faceOff(g); ev = shoot(g, f.yaw, 1);
    h = ev.find((e) => e.e === 'hit') as typeof h; expect(h.d).toBeLessThanOrEqual(11);
  });
  it('射擊冷卻與按住不放都不會連發', () => {
    const g = duel(); let s = 0, shots = 0;
    for (let i = 0; i < 120; i++) { g.push(0, cmd(++s, { yaw: 1, btn: i % 2 ? 0 : BTN_FIRE })); g.step(); shots += g.drain().filter((e) => e.e === 'shot').length; }
    expect(shots).toBeLessThanOrEqual(6);
    const g2 = duel(); s = 0; shots = 0;
    for (let i = 0; i < 300; i++) { g2.push(0, cmd(++s, { btn: BTN_FIRE })); g2.step(); shots += g2.drain().filter((e) => e.e === 'shot').length; }
    expect(shots).toBe(0);
  });
  it('閃避有無敵、會觸發 evade,且受冷卻限制', () => {
    const g = duel(), { yaw } = faceOff(g, 8); let a = 0, b = 0; const ev: GameEvent[] = [];
    for (let i = 0; i < 120; i++) {
      g.push(0, cmd(++a, { yaw, btn: i < 50 ? BTN_FIRE : 0 }));
      g.push(1, cmd(++b, { yaw: -yaw, mz: i >= 53 ? 1 : 0, btn: i >= 53 && i % 2 ? BTN_DODGE : 0 }));
      g.step(); ev.push(...g.drain());
    }
    expect(ev.filter((e) => e.e === 'dodge').length).toBe(1);
    expect(ev.some((e) => e.e === 'evade')).toBe(true); expect(ev.some((e) => e.e === 'hit' && e.b === 0)).toBe(false); // 之後反彈回來打中屬正常
  });
  it('擊倒只計一次分,2 秒後重生並有保護', () => {
    const g = duel(), { a, b, yaw } = faceOff(g); b.hp = 5;
    const ev = shoot(g, yaw, 20, 90);
    expect(ev.filter((e) => e.e === 'ko').length).toBe(1); expect(a.score).toBe(1); expect(b.alive).toBe(false);
    for (let i = 0; i < 60; i++) g.step();
    expect(b.alive).toBe(true); expect(b.hp).toBe(100); expect(b.protect).toBe(true);
  });
  it('最後 20 秒擊倒加倍', () => {
    const g = duel(19); g.step(); expect(g.phase).toBe('bell');
    const { a, b, yaw } = faceOff(g); b.hp = 5; shoot(g, yaw, 20, 40); expect(a.score).toBe(2);
  });
  it('走路與閃避不會掉桌,被重擊推出缺口才會', () => {
    const g = new Game('ffa', [0, 1, 2, 3].map((i) => ({ name: `${i}`, bot: false })), rng(2), 'timed'); while (g.phase === 'countdown') g.step();
    const p = g.players[0]; const A = g.arena; let s = p.lastSeq;
    Object.assign(p, { x: 7.8, z: 13 });
    // 尋找長邊缺口
    let gap = NaN; for (let x = -23; x < 23; x += 0.25) { const q = { x, z: A.deskZ - 0.3 }; pushOut(q, 0.5, A); if (Math.hypot(q.x - x, q.z - (A.deskZ - 0.3)) < 1e-6) { gap = x; break; } }
    expect(gap).not.toBeNaN(); Object.assign(p, { x: gap + 0.6, z: 14 });
    for (let i = 0; i < 90; i++) { g.push(0, cmd(++s, { yaw: Math.PI, mz: 1, btn: i % 2 ? BTN_DODGE : 0 })); g.step(); }
    expect(p.falling).toBe(false); expect(p.alive).toBe(true); expect(Math.abs(p.z)).toBeLessThanOrEqual(A.deskZ);
    p.kz = 12; p.lastHitBy = 2; p.lastHitTick = g.tick; g.drain(); const ev: GameEvent[] = [];
    for (let i = 0; i < 90; i++) { g.step(); ev.push(...g.drain()); }
    expect(ev.some((e) => e.e === 'fall')).toBe(true); const ko = ev.find((e) => e.e === 'ko') as Extract<GameEvent, { e: 'ko' }>;
    expect(ko.fall).toBe(true); expect(ko.k).toBe(2); expect(g.players[2].score).toBe(1);
  });
  it('同分比傷害,全同則並列', () => {
    const g = new Game('ffa', [0, 1, 2, 3].map((i) => ({ name: `${i}`, bot: false })), rng(2), 'timed');
    [[1, 50], [2, 10], [1, 70], [1, 50]].forEach(([s, d], i) => Object.assign(g.players[i], { score: s, damage: d }));
    expect(g.results().map((r) => [r.id, r.rank])).toEqual([[1, 1], [2, 2], [0, 3], [3, 3]]);
  });
  it('灌爆輸入也不能加速', () => {
    const g = duel(), p = g.players[0]; faceOff(g, 9); p.x = -13; p.z = 9; const x0 = p.x; let s = 0;
    for (let i = 0; i < 30; i++) { for (let k = 0; k < 6; k++) g.push(0, cmd(++s, { yaw: -Math.PI / 2, mz: 1 })); g.step(); }
    expect(p.x - x0).toBeLessThan(BAL.moveSpeed * (30 + 20) * DT + 0.01);
  });
});
