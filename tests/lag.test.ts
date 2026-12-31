import { expect, it } from 'vitest';
import { reach } from '../shared/bomb';
import { BAL, BOMB } from '../shared/config';
import { lineClear } from '../shared/physics';
import { Game } from '../shared/sim';

/**
 * 畫面上準星提示「拍得到」的那一刻按下去,伺服器算不算?
 * 自己的位置由本機預測(與伺服器處理這筆操作時一致);別人的位置是 緩衝+網路來回 之前的樣子。
 */
const seeded = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
function rate(rtt: number, turn: number): number {
  const rnd = seeded(7 + rtt), BUF = 5.5; let ok = 0, n = 0;
  for (let k = 0; k < 400; k++) {
    const g = new Game('duel', [{ name: 'a', bot: false }, { name: 'b', bot: false }], rnd, 'bomb'); while (g.phase === 'countdown') g.step(); const A = g.arena, [h, q] = g.players, lag = BUF + rtt * 0.06; g.setBomb(0, 60); (g as unknown as { jamT: number }).jamT = 999;
    const x = (A.x0 + A.x1) / 2 + (rnd() - 0.5) * 9, z = (A.z0 + A.z1) / 2 + (rnd() - 0.5) * 6, yaw = rnd() * 6.283, a = yaw + (rnd() < 0.5 ? turn : -turn), side = rnd() - 0.5, d = 0.6 + rnd() * (BOMB.passRange - 0.6), run = { mx: 0, mz: 1, yaw: a, pitch: 0 };
    // 讓對方在「畫面上」於按下那刻剛好在射程內:從那個位置倒推起點
    const T = Math.ceil(lag) + 2, back = (T - lag) / 60 * BAL.moveSpeed, tx = x - Math.sin(yaw + side) * d, tz = z - Math.cos(yaw + side) * d; Object.assign(h, { x, z, y: 0, yaw }); Object.assign(q, { x: tx + Math.sin(a) * back, z: tz + Math.cos(a) * back, y: 0, yaw: a, vx: -Math.sin(a) * BAL.moveSpeed, vz: -Math.cos(a) * BAL.moveSpeed }); q.hx.fill(q.x); q.hz.fill(q.z);
    const pos: { x: number; y: number; z: number }[] = [{ x: q.x, y: q.y, z: q.z }], t0 = g.tick; let hit = false, seen = true;
    for (let t = 1; t < T + 16; t++) {
      const view = t - lag; if (t === T) { const i = Math.max(0, Math.min(pos.length - 1, Math.round(view))); seen = reach(A, h, pos[i], 0) >= 0; if (!seen) break; }
      h.view = t0 + view; g.push(0, { seq: t, mx: 0, mz: 0, yaw, pitch: 0, btn: t >= T && t < T + 3 ? 1 : 0 }); g.push(1, { ...run, seq: t, btn: 0 }); g.step(); pos.push({ x: q.x, y: q.y, z: q.z }); if (h.kos) hit = true;
    }
    if (!seen) continue; const gone = !hit && !lineClear(A, h.x, 1.05, h.z, pos[T].x, pos[T].y + 1.05, pos[T].z); if (gone) continue; n++; if (hit) ok++; // 按下前已躲到牆後的不列入:本來就不該算
  }
  expect(n).toBeGreaterThan(80); return ok / n;
}
it('準星提示拍得到時按下去,延遲 0~200 毫秒都幾乎一定算', () => {
  const rows: string[] = []; let worst = 1;
  for (const rtt of [0, 60, 115, 200]) { const r = []; for (const t of [0, 0.8, 1.57]) { const v = rate(rtt, t); r.push(`${Math.round(v * 100)}%`); worst = Math.min(worst, v); } rows.push(`來回 ${rtt} ms 背對/斜向/橫向 ${r.join(' ')}`); }
  expect(worst, rows.join('\n')).toBeGreaterThan(0.94);
}, 60000);
