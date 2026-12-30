import { describe, expect, it } from 'vitest';
import { BAL, DT, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { navFor } from '../shared/ai';
import { bandDamage, groundAt, launchBand, pushOut, stepBand, type Band } from '../shared/physics';
import { BTN_DODGE, BTN_FIRE, Game, newBody, stepBody, type Cmd, type GameEvent } from '../shared/sim';
import { decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, qAxis, qPitch, qYaw } from '../shared/protocol';
import { cmd, duel, faceOff, rng, shoot } from './util';

describe('橡皮筋', () => {
  it('傷害 10~35,反彈遞減', () => {
    expect(bandDamage(0, 0)).toBe(10); expect(bandDamage(1, 0)).toBe(35);
    expect(bandDamage(1, 1)).toBeLessThan(35); expect(bandDamage(1, 2)).toBeLessThan(bandDamage(1, 1));
  });
  it('依入射角反彈、減速、最多兩次', () => {
    const a = buildArena('ffa'), b: Band = { id: 1, owner: 0, x: -20, y: 1.4, z: -13, vx: 12, vy: 0, vz: -20, charge: 1, bounces: 0, age: 0 };
    let n = 0, end = null as string | null;
    for (let i = 0; i < 400 && !end; i++) {
      const vx = b.vx, vz = b.vz, before = Math.hypot(b.vx, b.vy, b.vz);
      end = stepBand(b, DT, a, undefined, (h) => {
        n++;
        if (n === 1) {
          expect(Math.abs(h.nz)).toBeCloseTo(1); // 撞長邊直尺
          expect(Math.sign(b.vx)).toBe(Math.sign(vx)); expect(Math.sign(b.vz)).toBe(-Math.sign(vz));
          expect(b.vx / b.vz).toBeCloseTo(-vx / vz, 2); // 反射角 = 入射角
          expect(Math.hypot(b.vx, b.vy, b.vz)).toBeLessThan(before * 0.82);
        }
      });
    }
    expect(end).not.toBeNull(); expect(b.bounces).toBeLessThanOrEqual(BAL.maxBounces); expect(n).toBeLessThanOrEqual(3);
  });
  it('隨機 3000 發都不會穿牆或永久存在', () => {
    const r = rng(9), bad: string[] = [];
    for (const m of ['duel', 'ffa'] as Mode[]) {
      const a = buildArena(m);
      for (let i = 0; i < 1500; i++) {
        const p = { x: a.x0 + 1 + r() * (a.x1 - a.x0 - 2), z: a.z0 + 1 + r() * (a.z1 - a.z0 - 2) };
        pushOut(p, 0.45, a); if (groundAt(a, p.x, p.z, 99) > 0) continue; const q = { ...p }; pushOut(q, 0.449, a); if (Math.hypot(q.x - p.x, q.z - p.z) > 1e-3) continue;
        const b = launchBand(a, 1, 0, p.x, 0, p.z, r() * 6.28, (r() - 0.5) * 1.2, r());
        let end = null, k = 0;
        while (!end && k++ < 200) {
          end = stepBand(b, DT, a);
          for (const c of a.colliders) {
            const dx = b.x - c.x, dz = b.z - c.z;
            const inside = c.shape === 'cyl' ? Math.hypot(dx, dz) < c.hx : Math.abs(c.c * dx - c.s * dz) < c.hx && Math.abs(c.s * dx + c.c * dz) < c.hz;
            if (inside && b.y < c.h && b.y > c.y0) bad.push(`${m} ${c.prop}`);
          }
        }
        if (!end) bad.push(`${m} 未結束`);
      }
    }
    expect(bad).toEqual([]);
  });
});
