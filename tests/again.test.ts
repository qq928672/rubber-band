import { expect, it } from 'vitest';
import { NetSession } from '../client/src/net/session';
import { decodeInputs, decodeSnapshot, encodeSnapshot } from '../shared/protocol';
import { Game } from '../shared/sim';

/** 上一局還在網路上的操作封包,晚到新局時不能讓玩家整局動不了 */
it('再來一局:舊局封包晚到,新局照樣能動', () => {
  const names = ['A', 'B'], bots = [false, false], none = { mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0 }; let wire: ArrayBuffer[] = [];
  const play = (late: ArrayBuffer[], ticks: number) => {
    const g = new Game('duel', names.map((name) => ({ name, bot: false }))), s = new NetSession('duel', names, bots, 0, { sendInput: (b) => wire.push(b) }); g.itemsOn = false; wire = [];
    const give = (l: ArrayBuffer[]) => { for (const b of l) for (const c of decodeInputs(b)!.cmds) g.push(0, c); };
    give(late); let x = 0, z = 0; for (let i = 0; i < ticks; i++) { if (g.phase === 'countdown') { x = g.players[0].x; z = g.players[0].z; } if (i % 2 === 0) s.onSnapshot(decodeSnapshot(encodeSnapshot(g, 0))!, i * 16.7); s.update(1 / 60, g.phase === 'countdown' ? none : { ...none, mz: 1 }); give(wire.splice(0)); g.step(); }
    for (let i = 0; i < 12; i++) s.update(1 / 60, none); // 對戰結束後還在送、尚未抵達的封包
    return { moved: Math.hypot(g.players[0].x - x, g.players[0].z - z), late: wire.splice(0) };
  };
  const one = play([], 600); expect(one.moved).toBeGreaterThan(1); expect(one.late.length).toBeGreaterThan(3);
  const two = play(one.late, 260); expect(two.moved).toBeGreaterThan(1);
});
