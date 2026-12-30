import { ITEM_INFO, MODE_INFO, type Mode, type Rules } from '../../../shared/config';
import type { GameEvent, ResultRow } from '../../../shared/sim';
import { living, type Frame } from '../net/session';
import { clockText, h } from '../ui';
import { TEAM_CSS } from '../view/palette';
import type { ShotKind } from './director';

const LOOP = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 13c-3 6 1 13 8 16s17 3 18-4-6-10-13-14S11 7 8 13Z" fill="none" stroke="currentColor" stroke-width="3.8"/></svg>';
const CAM: Record<ShotKind, string> = { wide: '全場', duel: '交戰', fpp: '第一人稱', chase: '追蹤', ko: '擊倒' };

/** 轉播圖文:上方賽事資訊、下方選手、右側事件。 */
export class Overlay {
  readonly root: HTMLElement; private time = h('b', { className: 'c-time' }); private mode = h('span'); private low = h('div', { className: 'c-low' }); private feed = h('div', { className: 'c-feed' }); private who = h('div', { className: 'c-who' }); private hi = h('div', { className: 'c-hi' }); private live = h('div', { className: 'c-live' }, h('i'), h('span', null, 'LIVE')); readonly wipe = h('div', { className: 'c-wipe' }); private cards: { e: HTMLElement; hp: HTMLElement; hn: HTMLElement; sc: HTMLElement; ko: HTMLElement; rk: HTMLElement }[] = []; private names: string[] = []; private label = ''; private order = ''; private whoKey = ''; private hiT = 0; private surv = true;
  constructor() { this.root = h('div', { className: 'c-hud', hidden: true }, h('div', { className: 'c-top' }, h('div', { className: 'c-brand' }, h('b', null, '橡皮筋武鬥場'), this.mode), this.time, this.live), h('div', { className: 'c-side' }, this.who, this.feed), this.hi, this.low, this.wipe); }
  start(mode: Mode, names: string[], rules: Rules): void {
    this.surv = rules === 'survival';
    this.names = names; this.label = MODE_INFO[mode].label; this.mode.textContent = this.label; this.low.textContent = ''; this.feed.textContent = ''; this.hi.textContent = ''; this.order = ''; this.whoKey = ''; this.low.className = `c-low ${names.length === 2 ? 'vs' : 'ffa'}`; this.root.classList.remove('bell', 'rep');
    this.cards = names.map((n, i) => { const hp = h('i'), hn = h('em'), sc = h('b', { className: 'c-sc' }, '0'), ko = h('small'), rk = h('u'), e = h('div', { className: 'c-card' }, rk, h('div', { className: 'c-nm' }, h('span', null, n), ko), sc, h('div', { className: 'c-hp' }, hp), hn); e.style.setProperty('--c', TEAM_CSS[i]); this.low.append(e); return { e, hp, hn, sc, ko, rk }; });
  }
  update(dt: number, f: Frame, kind: ShotKind, a: number, b: number, auto: boolean, replay: string | null): void {
    const n = living(f).length, tt = this.surv ? `${n}` : clockText(f.time); if (this.time.dataset.x !== tt) { this.time.dataset.x = tt; this.time.textContent = ''; if (this.surv) this.time.append(h('small', null, '剩'), tt, h('small', null, '人')); else this.time.textContent = tt; }
    if (this.surv) this.mode.textContent = `${this.label}  ${clockText(f.time)}`; this.root.classList.toggle('bell', f.phase === 'bell' && !replay);
    const o = [...f.players].sort((x, y) => (this.surv ? Number(y.alive) - Number(x.alive) : 0) || y.score - x.score || y.damage - x.damage || x.id - y.id), key = o.map((p) => `${p.id}:${p.score}:${p.damage}:${p.alive}`).join();
    if (key !== this.order) { this.order = key; let r = 1; o.forEach((p, i) => { const q = o[i - 1]; if (!q || q.score !== p.score || q.damage !== p.damage) r = i + 1; const c = this.cards[p.id]; c.rk.textContent = String(r); c.e.classList.toggle('first', r === 1 && p.score > 0); c.sc.textContent = String(this.surv ? p.kos : p.score); c.ko.textContent = this.surv ? '擊倒' : `擊倒 ${p.kos}`; }); }
    for (const p of f.players) { const c = this.cards[p.id]; c.hp.style.scale = `${p.hp / 100} 1`; const t = !p.connected ? '斷線' : p.alive ? String(p.hp) : p.respawn > 0 ? `${Math.ceil(p.respawn)}` : this.surv ? '出局' : '0'; if (c.hn.textContent !== t) c.hn.textContent = t; c.e.classList.toggle('out', !p.alive); c.e.classList.toggle('on', p.id === a && kind !== 'wide'); c.e.classList.toggle('lo', p.hp <= 30 && p.alive); }
    const w = replay ?? `${kind}|${a}|${b}|${auto}`; if (w !== this.whoKey) { this.whoKey = w; this.who.textContent = ''; const nm = (i: number) => { const s = h('b', null, this.names[i] ?? ''); s.style.color = TEAM_CSS[i]; return s; }; if (replay) this.who.append(h('span', null, replay)); else { this.who.append(h('span', null, auto ? CAM[kind] : `手動 ${CAM[kind]}`)); if (kind === 'duel') this.who.append(nm(a), nm(b)); else if (kind === 'ko') this.who.append(nm(b)); else if (kind !== 'wide') this.who.append(nm(a)); } }
    this.root.classList.toggle('rep', !!replay); if (this.hiT > 0 && (this.hiT -= dt) <= 0) this.hi.classList.remove('on');
  }
  flash(): void { this.wipe.className = 'c-wipe'; void this.wipe.offsetWidth; this.wipe.className = 'c-wipe on'; }
  highlight(t: string, i: number): void { this.hi.textContent = ''; const n = h('span', null, this.names[i] ?? ''); n.style.color = TEAM_CSS[i] ?? ''; this.hi.append(n, h('b', null, t)); this.hi.classList.add('on'); this.hiT = 2.2; }
  onEvent(e: GameEvent): void {
    if (e.e === 'ko') {
      const nm = (i: number) => { const s = h('span', null, this.names[i] ?? ''); s.style.color = TEAM_CSS[i]; return s; }, r = h('div', null, e.k >= 0 ? nm(e.k) : '', h('em', { html: LOOP }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 4) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 7000);
      if (e.k >= 0) { if (e.st >= 3) this.highlight(`${e.st} 連擊倒`, e.k); else if (e.fall) this.highlight('把對手推下桌', e.k); else if (e.b) this.highlight('反彈擊倒', e.k); }
    }
    if (e.e === 'drop') this.highlight(`空投 ${ITEM_INFO[e.k].name}`, -1);
    if (e.e === 'take') this.highlight(e.o >= 0 ? `和 ${this.names[e.o]} 換座位` : e.g === 'stuck' ? '抽到膠水' : `拿到 ${ITEM_INFO[e.g].name}`, e.v);
    if (e.e === 'lead' && !this.surv) this.highlight('取得領先', e.v);
    if (e.e === 'phase' && e.s === 'bell') this.highlight(this.surv ? '最後對決' : '下課鐘響 得分加倍', -1);
  }
}
export function resultBoard(rows: ResultRow[], note: string): HTMLElement {
  const top = rows.filter((r) => r.rank === 1), t = h('h1', null, ...top.map((r) => { const s = h('span', null, r.name); s.style.color = TEAM_CSS[r.id]; return s; }), h('small', null, top.length > 1 ? '並列第一' : '獲勝'));
  return h('section', { className: 'c-result' }, t, h('ol', null, ...rows.map((r) => { const e = h('li', null, h('b', null, String(r.rank)), h('span', null, r.name), h('strong', null, String(r.kos)), h('em', null, '擊倒'), h('em', null, `傷害 ${r.damage}`), h('em', null, `存活 ${Math.round(r.time)} 秒`)); e.style.setProperty('--c', TEAM_CSS[r.id]); return e; })), h('p', null, note));
}
