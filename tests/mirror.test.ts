import { describe, expect, it } from 'vitest';
import { chasedFrom } from '../client/src/view/mirror';
import type { Frame } from '../client/src/net/session';

/** 自己(0)在原點、面向 -z;背後是 +z */
const frame = (o: { x: number; z: number; alive?: boolean; falling?: boolean }[], hold: number | null, cats: number[] | null = null, phase = 'play'): Frame => ({
  phase, players: [{ x: 0, z: 0 }, ...o].map((p, id) => ({ id, y: 0, alive: true, falling: false, ...p })),
  bomb: hold === null ? null : { holder: hold }, cat: cats && { stage: 'hunt', cats: [0, ...o.map((_, i) => i + 1)].map((_, i) => cats.includes(i)) },
}) as unknown as Frame;

describe('後視鏡', () => {
  it('炸彈持有者在背後靠近才出現;在前方、太遠或自己拿著都不出現', () => {
    expect(chasedFrom(frame([{ x: 0, z: 5 }], 1), 0, 0, false)).toBe(1); expect(chasedFrom(frame([{ x: 0, z: -5 }], 1), 0, 0, false)).toBe(-1);
    expect(chasedFrom(frame([{ x: 0, z: 20 }], 1), 0, 0, false)).toBe(-1); expect(chasedFrom(frame([{ x: 0, z: 5 }], 0), 0, 0, false)).toBe(-1);
    expect(chasedFrom(frame([{ x: 0, z: 5 }], 1), 0, Math.PI, false)).toBe(-1);
  });
  it('一般模式、倒數與結束時不出現', () => {
    expect(chasedFrom(frame([{ x: 0, z: 5 }], null), 0, 0, false)).toBe(-1); for (const p of ['countdown', 'over']) expect(chasedFrom(frame([{ x: 0, z: 5 }], 1, null, p), 0, 0, false)).toBe(-1);
  });
  it('貓咪模式選最近的貓;人類、出局與掉落中的不算,自己是貓時不出現', () => {
    const l = [{ x: 0, z: 8 }, { x: 1, z: 4 }, { x: 0, z: 2 }]; expect(chasedFrom(frame(l, null, [1, 2]), 0, 0, false)).toBe(2); expect(chasedFrom(frame(l, null, [0, 1]), 0, 0, false)).toBe(-1);
    expect(chasedFrom(frame([{ x: 0, z: 4, alive: false }, { x: 0, z: 5, falling: true }], null, [1, 2]), 0, 0, false)).toBe(-1);
  });
  it('在邊界來回時不閃爍:出現後要離得更遠才收起', () => {
    const f = frame([{ x: 0, z: 11 }], 1); expect(chasedFrom(f, 0, 0, false)).toBe(-1); expect(chasedFrom(f, 0, 0, true)).toBe(1); expect(chasedFrom(frame([{ x: 0, z: 13 }], 1), 0, 0, true)).toBe(-1);
  });
});
