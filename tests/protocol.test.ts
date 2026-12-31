import { describe, expect, it } from 'vitest';
import { BAL, DT, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { navFor } from '../shared/ai';
import { bandDamage, launchBand, pushOut, stepBand, type Band } from '../shared/physics';
import { BTN_DODGE, BTN_FIRE, Game, newBody, stepBody, type Cmd, type GameEvent } from '../shared/sim';
import { decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, qAxis, qPitch, qYaw } from '../shared/protocol';
import { cmd, duel, faceOff, rng, shoot } from './util';

describe('網路協定', () => {
  it('輸入與快照可往返,預測重播與伺服器一致', () => {
    const g = duel(), pred = newBody(); Object.assign(pred, g.players[0], {}); const r = rng(5); let s = 0; const all: Cmd[] = [];
    for (let i = 0; i < 600; i++) {
      const c = cmd(++s, { yaw: qYaw(Math.sin(i / 40) * 3), pitch: qPitch(0.1), mx: qAxis(r() * 2 - 1), mz: qAxis(r()), btn: (i % 50 < 30 ? 1 : 0) | (i % 130 === 7 ? 2 : 0) });
      all.push(c); const d = decodeInputs(encodeInputs([c], 6, 1234.5))!; expect(d.viewLag).toBe(6); expect(d.view).toBe(1234.5); expect(d.cmds[0].yaw).toBeCloseTo(c.yaw, 9);
      stepBody(pred, c, g.arena, g.bell, false); g.push(0, d.cmds[0]); g.step();
    }
    const snap = decodeSnapshot(encodeSnapshot(g, 0))!;
    expect(snap.self!.seq).toBe(s); expect(snap.self!.body.x).toBeCloseTo(pred.x, 3); expect(snap.self!.body.z).toBeCloseTo(pred.z, 3);
    expect(snap.players[1].hp).toBe(100); expect(decodeSnapshot(encodeSnapshot(g, -1))!.self).toBeNull();
    expect(decodeInputs(new Uint8Array([1, 200, 0]).buffer)).toBeNull();
  });
});
