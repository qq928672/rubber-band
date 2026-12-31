import { describe, expect, it } from 'vitest';
import { MAPS, type Mode } from '../shared/config';
import { buildArena } from '../shared/arena';
import { pushOut } from '../shared/physics';
import { newBody, stepBody, type Body } from '../shared/sim';

/** 從任何位置、任何高度落下後,都要走得回出生點,也不能只能原地打轉。 */
describe('不會被困住', () => {
  for (const map of MAPS) for (const m of ['duel', 'ffa'] as Mode[]) it(`${map} ${m}:全場任意位置都走得出來`, () => {
    const G = 0.7, a = buildArena(m, map), nodes = new Map<string, Body>(), rev = new Map<string, string[]>(), q: string[] = []; let least = 9, outside = 0;
    const run = (b: Body, mx: number, mz: number, n: number) => { for (let i = 0; i < n; i++) stepBody(b, { seq: 0, mx, mz, yaw: 0, pitch: 0, btn: 0 }, a, false, false); };
    const add = (b: Body) => { const k = `${Math.round(b.x / G)},${Math.round(b.z / G)},${Math.round(b.y * 2)}`; if (!nodes.has(k)) { nodes.set(k, b); q.push(k); if (b.x < a.x0 || b.x > a.x1 || b.z < a.z0 || b.z > a.z1) outside++; } return k; };
    const at = (x: number, y: number, z: number) => Object.assign(newBody(), { x, y, z }), home = a.spawns.map((s) => add(at(s.x, 0, s.z)));
    for (let x = a.x0 + 0.5; x <= a.x1 - 0.5; x += G) for (let z = a.z0 + 0.5; z <= a.z1 - 0.5; z += G) for (const y of [0, 1.2, 3.02]) {
      if (a.colliders.some((k) => { const dx = x - k.x, dz = z - k.z; return y < k.h - 0.6 && y + 1.72 > k.y0 && (k.shape === 'cyl' ? Math.hypot(dx, dz) < k.hx : Math.abs(k.c * dx - k.s * dz) < k.hx && Math.abs(k.s * dx + k.c * dz) < k.hz); })) continue;
      const b = at(x, y, z); pushOut(b, 0.45, a, y); run(b, 0, 0, 60); add(b);
    }
    while (q.length) { const k = q.pop()!, b = nodes.get(k)!; let far = 0; for (let d = 0; d < 12; d++) { const n = { ...b, vx: 0, vz: 0 }, A = (d / 6) * Math.PI; run(n, Math.cos(A), Math.sin(A), 24); far = Math.max(far, Math.hypot(n.x - b.x, n.z - b.z)); const t = add(n); (rev.get(t) ?? rev.set(t, []).get(t)!).push(k); } least = Math.min(least, far); }
    const ok = new Set(home), st = [...home]; while (st.length) for (const t of rev.get(st.pop()!) ?? []) if (!ok.has(t)) { ok.add(t); st.push(t); }
    expect([...nodes.keys()].filter((k) => !ok.has(k))).toEqual([]); expect(outside).toBe(0); expect(least).toBeGreaterThan(1);
  });
});
