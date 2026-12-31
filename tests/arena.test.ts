import { describe, expect, it } from 'vitest';
import { BAL, DT, MAPS, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { navFor } from '../shared/ai';
import { bandDamage, launchBand, pushOut, stepBand, type Band } from '../shared/physics';
import { BTN_DODGE, BTN_FIRE, Game, newBody, stepBody, type Cmd, type GameEvent } from '../shared/sim';
import { decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, qAxis, qPitch, qYaw } from '../shared/protocol';
import { cmd, duel, faceOff, rng, shoot } from './util';

describe('場地', () => {
  for (const map of MAPS) for (const m of ['duel', 'ffa'] as Mode[]) it(`${map} ${m}:可走區域全部連通、出生點不卡牆`, () => {
    const a = buildArena(m, map), n = navFor(a);
    expect(n.isolated).toBeLessThanOrEqual(8);
    expect(n.perches.length).toBeGreaterThan(0);
    for (const p of n.perches) for (const s of a.spawns) expect(n.reachable({ x: s.x, y: 0, z: s.z }, p), `${s.x},${s.z} → 高台 ${p.x},${p.z}`).toBe(true);
    for (const s of a.spawns) { const p = { x: s.x, z: s.z }; pushOut(p, 0.5, a); expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeLessThan(1e-6); }
  });
  it('四人場地為 180 度旋轉對稱(除削鉛筆機/立可白等量掩體)', () => {
    const a = buildArena('ffa');
    for (const c of a.colliders) {
      if (c.prop === 'sharpener' || c.prop === 'whiteout') continue;
      expect(a.colliders.some((d) => d.prop === c.prop && Math.abs(d.x + c.x) < 1e-6 && Math.abs(d.z + c.z) < 1e-6)).toBe(true);
    }
  });
});
