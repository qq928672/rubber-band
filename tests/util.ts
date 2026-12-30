import { BTN_FIRE, Game, type Cmd, type GameEvent } from '../shared/sim';

export const rng = (s: number) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const cmd = (seq: number, o: Partial<Cmd> = {}): Cmd => ({ seq, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, ...o });
export function duel(seconds = 120) {
  const g = new Game('duel', [{ name: 'A', bot: false }, { name: 'B', bot: false }], rng(1), 'timed', seconds);
  g.itemsOn = false;
  while (g.phase === 'countdown') g.step();
  g.drain(); return g;
}
/** 把兩人放在無遮蔽的直線上 */
export function faceOff(g: Game, dist = 5) {
  const [a, b] = g.players; const z = g.arena.z0 + 1.6;
  Object.assign(a, { x: -3, z }); Object.assign(b, { x: -3 + dist, z });
  a.hx.fill(a.x); a.hz.fill(a.z); b.hx.fill(b.x); b.hz.fill(b.z); a.hy.fill(0); b.hy.fill(0);
  return { a, b, yaw: -Math.PI / 2 };
}
export function shoot(g: Game, yaw: number, hold: number, after = 60): GameEvent[] {
  let s = g.players[0].lastSeq; const ev: GameEvent[] = [];
  for (let i = 0; i < hold; i++) { g.push(0, cmd(++s, { yaw, btn: BTN_FIRE })); g.step(); ev.push(...g.drain()); }
  for (let i = 0; i < after; i++) { g.push(0, cmd(++s, { yaw })); g.step(); ev.push(...g.drain()); }
  return ev;
}

