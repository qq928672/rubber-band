import { BOMB } from '../../../shared/config';
import type { GameEvent } from '../../../shared/sim';
import type { Frame } from '../net/session';
import type { Sfx } from './audio';

/** 炸彈的滴答、警報與事件音效;手機與大螢幕共用。me = -1 為大螢幕。 */
export class BombSound {
  private t = 0; private alarm = 0; private sfx: Sfx;
  private walk = [0, 0, 0, 0]; private last = 0;
  constructor(s: Sfx) { this.sfx = s; }
  /** 滴答在持有者身上發出,離得越近越大聲;倒數公開後逐漸加快 */
  update(dt: number, f: Frame, me: number): void {
    // 別人的腳步聲:視線被煙霧遮住時仍能聽出方向與遠近
    if (me >= 0 && (f.bomb || f.cat) && f.phase === 'play') for (const p of f.players) if (p.id !== me && p.alive && p.y < 6) { const v = Math.hypot(p.vx, p.vz); if (v < 1.5) continue; if ((this.walk[p.id] += v * dt) > 1.7) { this.walk[p.id] = 0; const q = f.players[me]; if (Math.hypot(p.x - q.x, p.z - q.z) < 13) this.sfx.at('foot', p.x, p.y, p.z, 0.8 * BOMB.volume * (f.bomb?.jam?.kind === 'fog' ? 1.35 : 1), 0.9 + Math.random() * 0.2); if (f.cat?.cats[p.id] && Math.hypot(p.x - q.x, p.z - q.z) < 11) this.sfx.at('bell', p.x, p.y + 1, p.z, 0.5 * BOMB.volume, 0.95 + Math.random() * 0.1); } }
    if (f.cat) { const n = f.cat.stage === 'hunt' ? Math.ceil(f.cat.left) : 0; if (n !== this.last && n > 0 && n <= 5) this.sfx.play('tick', 0.6 * BOMB.volume); this.last = n; this.sfx.setIntense(f.cat.stage === 'hunt' && f.cat.left < 10); return; }
    const b = f.bomb, h = b && b.holder >= 0 ? f.players[b.holder] : null; if (!b || !h || f.phase === 'over') { this.t = 0.15; this.alarm = 0; return; }
    const left = b.left, V = BOMB.volume, say = (n: 'tock' | 'alarm', v: number, r = 1) => { if (h.id === me) this.sfx.play(n, v * V, r); else if (me < 0) this.sfx.play(n, v * 0.7 * V, r); else { const q = f.players[me], d = Math.hypot(h.x - q.x, h.z - q.z); this.sfx.at(n, h.x, h.y + 1, h.z, v * V * (d < 4 ? 1.35 : d < 14 ? 1.35 - (d - 4) * 0.09 : 0.4), r); } };
    if ((this.t -= dt) <= 0) { const u = left < 0 ? 0 : 1 - left / BOMB.revealSeconds; this.t = left < 0 ? 1 : 0.5 - u * 0.36; say('tock', 0.42 + u * 0.4, 0.8 + u * 0.55); }
    if (left >= 0 && left <= BOMB.alarmSeconds) { if ((this.alarm -= dt) <= 0) { this.alarm = 0.3; say('alarm', 0.5); } } else this.alarm = 0;
    this.sfx.setIntense(left >= 0);
  }
  onEvent(e: GameEvent, f: Frame, me: number): void {
    const V = BOMB.volume, at = (n: Parameters<Sfx['play']>[0], i: number, v: number, r = 1) => { const p = f.players[i]; if (i === me) this.sfx.play(n, v * V, r); else this.sfx.at(n, p.x, p.y + 1, p.z, v * V * (me < 0 ? 1.6 : 1), r); };
    if (e.e === 'give') at('fuse', e.v, 0.8); else if (e.e === 'slap') at('swish', e.v, 0.5);
    else if (e.e === 'pass') { if (e.f === me || e.v === me) { this.sfx.play('pass', 0.95 * V); if (e.v === me) this.sfx.play('fuse', 0.6 * V); } else at('pass', e.v, 0.8); this.t = Math.max(this.t, 0.25); }
    else if (e.e === 'jam') { if (e.k === 'fog') this.sfx.play('fog', 0.8 * V); else at('splat', e.v, 1); }
    else if (e.e === 'round') this.sfx.play('meow', 0.8 * V, 0.85); else if (e.e === 'turn') { if (e.v === me || e.f === me) this.sfx.play('meow', 0.9 * V, 1.1); else at('meow', e.v, 1, 1.15); } else if (e.e === 'safe') this.sfx.play(e.w.length ? 'point' : 'go', 0.7 * V);
    else if (e.e === 'boom') { at('boom', e.v, 1.2); this.sfx.setIntense(false); }
  }
}
