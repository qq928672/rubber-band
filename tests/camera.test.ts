import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAPS, type Mode } from '../shared/config';
import { Director, inside, keepClear } from '../client/src/spectate/director';
import { LocalSession } from '../client/src/net/session';
import { buildArena } from '../shared/arena';
import { rng } from './util';

describe('轉播鏡頭', () => {
  for (const map of MAPS) for (const m of ['duel', 'ffa'] as Mode[]) it(`${map} ${m}:任意 20 萬個位置修正後都不在物件內`, () => {
    const a = buildArena(m, map), r = rng(8), p = new THREE.Vector3(); let bad = 0;
    for (let i = 0; i < 200000; i++) { p.set(a.x0 + r() * (a.x1 - a.x0), r() * 6, a.z0 + r() * (a.z1 - a.z0)); keepClear(a, p); if (a.colliders.some((c) => inside(c, p))) bad++; } expect(bad).toBe(0);
  });
  it('四個 AI 對戰 6 場:自動導播不穿模、鏡頭長度合理', () => {
    const cuts: number[] = []; let bad = 0, frames = 0;
    for (let g = 0; g < 6; g++) { const s = new LocalSession('', 'normal', true), d = new Director(s.arena); let t = 0, last = 0, n = 0; while (!s.results() && t < 240) { for (const e of s.update(1 / 60, { mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0 })) d.onEvent(e, s.frame); d.update(1 / 60, s.frame); t += 1 / 60; frames++; if (d.shot.kind !== 'fpp' && s.arena.colliders.some((c) => inside(c, d.pos))) bad++; if (d.cuts !== n) { if (n) cuts.push(t - last); n = d.cuts; last = t; } } }
    cuts.sort((a, b) => a - b); console.log('導播', frames, '格,切換', cuts.length, '次,鏡頭長度 中位', cuts[cuts.length >> 1].toFixed(1), '最短', cuts[0].toFixed(1), '最長', cuts[cuts.length - 1].toFixed(1)); expect(bad).toBe(0); expect(cuts[0]).toBeGreaterThan(0.85); expect(cuts[cuts.length - 1]).toBeLessThan(6.5);
  });
});
