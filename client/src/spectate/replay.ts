import type { Arena } from '../../../shared/arena';
import type { Snapshot } from '../../../shared/protocol';
import type { GameEvent } from '../../../shared/sim';
import { BandTracker, SnapBuffer, type Frame } from '../net/session';

export interface Clip { snaps: Snapshot[]; ev: { k: number; e: GameEvent }[]; at: number; from: number; to: number; score: number; killer: number; victim: number; label: string }
const BEFORE = 170, AFTER = 75, RING = 330;

/** 只保留最近約 5.5 秒的狀態;遇到精彩擊倒才另存片段,最多三段。 */
export class Recorder {
  private snaps: Snapshot[] = []; private ev: { k: number; e: GameEvent }[] = []; private pend: { k: number; score: number; killer: number; victim: number; label: string }[] = []; clips: Clip[] = [];
  reset(): void { this.snaps = []; this.ev = []; this.pend = []; this.clips = []; }
  get buffered(): number { return this.snaps.length; }
  snap(s: Snapshot): void {
    this.snaps.push(s); while (this.snaps.length && this.snaps[0].tick < s.tick - RING) this.snaps.shift(); while (this.ev.length && this.ev[0].k < s.tick - RING) this.ev.shift();
    while (this.pend.length && (this.pend[0].k + AFTER <= s.tick || s.phase === 'over')) this.save(this.pend.shift()!);
  }
  events(k: number, ev: GameEvent[]): void {
    for (const e of ev) { this.ev.push({ k, e }); if (e.e === 'ko' && e.k >= 0) this.pend.push({ k, killer: e.k, victim: e.v, score: 1 + (e.st - 1) * 1.6 + e.b * 2.4 + (e.fall ? 2.6 : 0) + (e.pts - 1) * 1.2 + e.c, label: e.fall ? '推落桌面' : e.b ? '反彈擊倒' : e.st >= 3 ? `${e.st} 連擊倒` : e.c > 0.9 ? '滿蓄力一擊' : '擊倒' }); }
  }
  private save(p: { k: number; score: number; killer: number; victim: number; label: string }): void {
    const from = p.k - BEFORE, to = p.k + AFTER, snaps = this.snaps.filter((s) => s.tick >= from - 4 && s.tick <= to); if (snaps.length < 30) return;
    this.clips.push({ snaps, ev: this.ev.filter((x) => x.k >= from && x.k <= to), at: p.k, from: snaps[0].tick, to: snaps[snaps.length - 1].tick, score: p.score, killer: p.killer, victim: p.victim, label: p.label });
    this.clips.sort((a, b) => b.score - a.score); this.clips.length = Math.min(3, this.clips.length);
  }
}

/** 以歷史快照重播。擁有自己的時間軸與橡皮筋追蹤器,完全不接觸正式對戰狀態。 */
export class Replay {
  readonly bands: BandTracker; frame: Frame; t: number; done = false; speed = 1;
  private buf = new SnapBuffer(); private i = 0; private names: string[]; private bots: boolean[];
  readonly clip: Clip;
  constructor(clip: Clip, arena: Arena, names: string[], bots: boolean[]) {
    this.clip = clip; this.bands = new BandTracker(arena); this.names = names; this.bots = bots; this.t = clip.from; for (const s of clip.snaps) this.buf.list.push(s); this.frame = this.buf.sample(this.t, names, bots)!;
  }
  /** 回傳本格事件;dt 為真實時間,內部換算慢動作 */
  update(dt: number): { ev: GameEvent[]; dt: number } {
    const d = this.t - this.clip.at, goal = d > -26 && d < 22 ? 0.28 : 1; this.speed += (goal - this.speed) * (1 - Math.exp(-9 * dt)); const sd = dt * this.speed; this.t += sd * 60; const ev: GameEvent[] = [];
    while (this.i < this.clip.ev.length && this.clip.ev[this.i].k <= this.t) { const e = this.clip.ev[this.i++].e; ev.push(e); if (e.e === 'shot') this.bands.shot(e, false, 0); if (e.e === 'hit' || e.e === 'block') this.bands.remove(e.id); }
    this.frame = this.buf.sample(Math.min(this.t, this.clip.to), this.names, this.bots)!; this.bands.update(sd, this.frame.players); if (this.t >= this.clip.to) this.done = true; return { ev, dt: sd };
  }
}
