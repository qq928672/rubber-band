import { describe, expect, it } from 'vitest';
import { BAL, DT, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { navFor } from '../shared/ai';
import { bandDamage, launchBand, pushOut, stepBand, type Band } from '../shared/physics';
import { BTN_DODGE, BTN_FIRE, Game, newBody, stepBody, type Cmd, type GameEvent } from '../shared/sim';
import { decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, qAxis, qPitch, qYaw } from '../shared/protocol';
import { cmd, duel, faceOff, rng, shoot } from './util';

describe('AI', () => {
  it('計時制:四個 AI 打 5 場完整 120 秒:會互打、會閃、會反彈、會結束,火力不集中', () => {
    const t0 = performance.now(); let ticks = 0; const agg = { hits: 0, kos: 0, dodge: 0, evade: 0, bank: 0, fall: 0, shots: 0 }; const taken = [0, 0, 0, 0]; let maxBands = 0, high = 0;
    for (let m = 0; m < 5; m++) {
      const g = new Game('solo', [0, 1, 2, 3].map(() => ({ name: '', bot: true })), rng(100 + m), 'timed'); const pairs = new Set<string>(); let n = 0;
      while (g.phase !== 'over') {
        g.step(); n++; maxBands = Math.max(maxBands, g.bands.length);
        for (const e of g.drain()) {
          if (e.e === 'hit') { agg.hits++; pairs.add(`${e.f}>${e.t}`); taken[e.t] += e.d; if (e.b) agg.bank++; }
          if (e.e === 'ko') { agg.kos++; if (e.fall) agg.fall++; } if (e.e === 'dodge') agg.dodge++; if (e.e === 'evade') agg.evade++; if (e.e === 'shot') agg.shots++;
        }
        for (const p of g.players) { if (!Number.isFinite(p.x + p.y + p.z)) throw new Error('座標異常'); if (p.alive && p.y > 2.7) high++; }
      }
      ticks += n; expect(n / 60).toBeCloseTo(123, 0); expect(pairs.size).toBeGreaterThan(7);
      expect(g.players.reduce((a, p) => a + p.kos, 0)).toBeLessThanOrEqual(g.players.reduce((a, p) => a + p.deaths, 0));
    }
    console.log('AI 5 場統計', JSON.stringify(agg), '承受傷害', taken, '最多同時橡皮筋', maxBands, '在高處時間比例', (high / ticks / 4).toFixed(3), '每 tick 毫秒', ((performance.now() - t0) / ticks).toFixed(4));
    expect(high).toBeGreaterThan(600); expect(agg.bank).toBeGreaterThan(0); expect(agg.evade).toBeGreaterThan(0); expect(maxBands).toBeLessThan(40);
    expect(Math.max(...taken) / Math.min(...taken)).toBeLessThan(2.2);
  });

  it('不會長時間卡在同一處:天橋、階梯、高台都會自己離開', () => {
    const stuck: string[] = []; let high = 0;
    for (const mode of ['solo', 'duel'] as const) for (let m = 0; m < 12; m++) {
      const n = mode === 'duel' ? 2 : 4, g = new Game(mode, Array.from({ length: n }, () => ({ name: '', bot: true })), rng(500 + m)), at = g.players.map((p) => ({ x: p.x, z: p.z, t: 0 }));
      for (let t = 0; t < 60 * 120 && g.phase !== 'over'; t++) {
        g.step(); g.drain();
        g.players.forEach((p, i) => {
          const a = at[i]; if (!p.alive || g.frozen || Math.hypot(p.x - a.x, p.z - a.z) > 1.4) { at[i] = { x: p.x, z: p.z, t: 0 }; return; }
          if (p.y > 2.7) high++;
          if (++a.t === 60 * 6) stuck.push(`${mode} 第 ${m} 場 AI${i} (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`);
        });
      }
    }
    expect(stuck).toEqual([]); expect(high).toBeGreaterThan(300);
  });
});
