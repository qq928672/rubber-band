import { BATH, BOMB, ITEM_INFO, MODE_INFO, type Mode, type Rules } from '../../../shared/config';
import type { GameEvent, ResultRow } from '../../../shared/sim';
import { living, type Frame } from '../net/session';
import { clockText, h } from '../ui';
import { BOMB_ICON, CAT_ICON, PALM, PAW, pips } from '../play/hud';
import { TEAM_CSS } from '../view/palette';
import type { ShotKind } from './director';

const LOOP = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 13c-3 6 1 13 8 16s17 3 18-4-6-10-13-14S11 7 8 13Z" fill="none" stroke="currentColor" stroke-width="3.8"/></svg>';
const CAM: Record<ShotKind, string> = { wide: '全場', duel: '交戰', fpp: '第一人稱', chase: '追蹤', ko: '擊倒', bomb: '持有炸彈' };

/** 轉播圖文:上方賽事資訊、下方選手、右側事件。 */
export class Overlay {
  readonly root: HTMLElement; private time = h('b', { className: 'c-time' }); private mode = h('span'); private low = h('div', { className: 'c-low' }); private feed = h('div', { className: 'c-feed' }); private who = h('div', { className: 'c-who' }); private hi = h('div', { className: 'c-hi' }); private live = h('div', { className: 'c-live' }, h('i'), h('span', null, 'LIVE')); readonly wipe = h('div', { className: 'c-wipe' }); private cards: { e: HTMLElement; hp: HTMLElement; hn: HTMLElement; sc: HTMLElement; ko: HTMLElement; rk: HTMLElement }[] = []; private names: string[] = []; private label = ''; private order = ''; private whoKey = ''; private hiT = 0; private surv = true; private bomb = false; private cat = false; private bkey = ''; private count = h('div', { className: 'c-count' }); private lastN = 0;
  constructor() { this.root = h('div', { className: 'c-hud', hidden: true }, h('div', { className: 'c-top' }, h('div', { className: 'c-brand' }, h('b', null, '橡皮筋武鬥場'), this.mode), this.time, this.live), h('div', { className: 'c-side' }, this.who, this.feed), this.hi, this.count, this.low, this.wipe); }
  start(mode: Mode, names: string[], rules: Rules): void {
    this.surv = rules === 'survival'; this.bomb = rules === 'bomb'; this.cat = rules === 'cat'; this.root.classList.toggle('cm', this.cat); this.bkey = ''; this.lastN = 0; this.count.textContent = ''; this.root.classList.toggle('bm', this.bomb || this.cat);
    this.names = names; this.label = this.bomb ? `炸彈傳遞 ${names.length} 人` : this.cat ? `貓咪感染 ${names.length} 人` : MODE_INFO[mode].label; this.mode.textContent = this.label; this.low.textContent = ''; this.feed.textContent = ''; this.hi.textContent = ''; this.order = ''; this.whoKey = ''; this.low.className = `c-low ${names.length === 2 ? 'vs' : 'ffa'}`; this.root.classList.remove('bell', 'rep');
    this.cards = names.map((n, i) => { const hp = h('i'), hn = h('em'), sc = h('b', { className: 'c-sc' }, '0'), ko = h('small'), rk = h('u'), e = h('div', { className: 'c-card' }, rk, h('div', { className: 'c-nm' }, h('span', null, n), ko), sc, h('div', { className: 'c-hp' }, hp), hn); e.style.setProperty('--c', TEAM_CSS[i]); this.low.append(e); return { e, hp, hn, sc, ko, rk }; });
  }
  /** 持有者在畫面內時,頭頂已有倒數,中央就不重複顯示 */
  inView(v: boolean): void { this.count.style.visibility = v ? 'hidden' : ''; }
  update(dt: number, f: Frame, kind: ShotKind, a: number, b: number, auto: boolean, replay: string | null): void {
    const n = living(f).length, tt = this.surv ? `${n}` : clockText(f.time); if (this.time.dataset.x !== tt) { this.time.dataset.x = tt; this.time.textContent = ''; if (this.surv) this.time.append(h('small', null, '剩'), tt, h('small', null, '人')); else this.time.textContent = tt; }
    if (this.bomb && f.bomb) this.bombUi(f); if (f.cat) this.catUi(f); if (this.surv) this.mode.textContent = `${this.label}  ${clockText(f.time)}`; this.root.classList.toggle('bell', f.phase === 'bell' && !replay);
    const o = [...f.players].sort((x, y) => (this.surv ? Number(y.alive) - Number(x.alive) : 0) || y.score - x.score || y.damage - x.damage || x.id - y.id), key = o.map((p) => `${p.id}:${p.score}:${p.damage}:${p.alive}`).join();
    if (key !== this.order && !this.bomb && !this.cat) { this.order = key; let r = 1; o.forEach((p, i) => { const q = o[i - 1]; if (!q || q.score !== p.score || q.damage !== p.damage) r = i + 1; const c = this.cards[p.id]; c.rk.textContent = String(r); c.e.classList.toggle('first', r === 1 && p.score > 0); c.sc.textContent = String(this.surv ? p.kos : p.score); c.ko.textContent = this.surv ? '擊倒' : `擊倒 ${p.kos}`; }); }
    if (this.bomb || this.cat) for (const p of f.players) { const c = this.cards[p.id], t = !p.connected ? '斷線' : p.alive ? '' : '出局'; if (c.hn.textContent !== t) c.hn.textContent = t; c.e.classList.toggle('out', !p.alive); }
    else for (const p of f.players) { const c = this.cards[p.id]; c.hp.style.scale = `${p.hp / 100} 1`; const t = !p.connected ? '斷線' : p.alive ? String(p.hp) : p.respawn > 0 ? `${Math.ceil(p.respawn)}` : this.surv ? '出局' : '0'; if (c.hn.textContent !== t) c.hn.textContent = t; c.e.classList.toggle('out', !p.alive); c.e.classList.toggle('on', p.id === a && kind !== 'wide'); c.e.classList.toggle('lo', p.hp <= 30 && p.alive); }
    const w = replay ?? `${kind}|${a}|${b}|${auto}`; if (w !== this.whoKey) { this.whoKey = w; this.who.textContent = ''; const nm = (i: number) => { const s = h('b', null, this.names[i] ?? ''); s.style.color = TEAM_CSS[i]; return s; }; if (replay) this.who.append(h('span', null, replay)); else { this.who.append(h('span', null, kind === 'bomb' && a < 0 ? '' : auto ? (kind === 'bomb' && this.cat ? '貓咪出動' : CAM[kind]) : `手動 ${CAM[kind]}`)); if (kind === 'duel') this.who.append(nm(a), nm(b)); else if (kind === 'ko') this.who.append(nm(b)); else if (kind !== 'wide' && a >= 0) this.who.append(nm(a)); } }
    this.root.classList.toggle('rep', !!replay); if (this.hiT > 0 && (this.hiT -= dt) <= 0) this.hi.classList.remove('on');
  }
  /** 炸彈傳遞:生命、目前持有者、最後 5 秒倒數 */
  private bombUi(f: Frame): void {
    const b = f.bomb!, n = b.left >= 0 ? Math.ceil(b.left - 1e-3) : 0; this.count.classList.toggle('hot', b.left >= 0 && b.left <= BOMB.alarmSeconds);
    if (n !== this.lastN) { this.lastN = n; this.count.textContent = n > 0 ? String(n) : ''; if (n > 0) { this.count.style.animation = 'none'; void this.count.offsetWidth; this.count.style.animation = ''; } }
    const key = `${b.lives.join()}|${b.holder}|${f.players.map((p) => p.kos).join()}`; if (key === this.bkey) return; this.bkey = key;
    this.cards.forEach((c, i) => { c.rk.innerHTML = i === b.holder ? BOMB_ICON : ''; c.sc.textContent = ''; c.sc.append(pips(b.lives[i])); c.ko.textContent = `傳出 ${f.players[i].kos}`; c.e.classList.toggle('hold', i === b.holder); });
  }
  /** 貓咪感染:回合、誰是貓、分數 */
  private catUi(f: Frame): void {
    const c = f.cat!, key = `${c.cats.join()}|${c.round}|${f.players.map((p) => `${p.score},${p.kos}`).join()}`; if (key === this.bkey) return; this.bkey = key; this.mode.textContent = `${this.label}  第 ${c.round}/${c.rounds} 回`;
    this.cards.forEach((k, i) => { k.rk.innerHTML = c.cats[i] ? CAT_ICON : ''; k.sc.textContent = String(f.players[i].score); k.ko.textContent = `抓到 ${f.players[i].kos}`; k.e.classList.toggle('hold', c.cats[i]); });
  }
  flash(): void { this.wipe.className = 'c-wipe'; void this.wipe.offsetWidth; this.wipe.className = 'c-wipe on'; }
  highlight(t: string, i: number): void { this.hi.textContent = ''; const n = h('span', null, this.names[i] ?? ''); n.style.color = TEAM_CSS[i] ?? ''; this.hi.append(n, h('b', null, t)); this.hi.classList.add('on'); this.hiT = 2.2; }
  onEvent(e: GameEvent): void {
    if (e.e === 'ko') {
      const nm = (i: number) => { const s = h('span', null, this.names[i] ?? ''); s.style.color = TEAM_CSS[i]; return s; }, r = h('div', null, e.k >= 0 ? nm(e.k) : '', h('em', { html: LOOP }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 4) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 7000);
      if (e.k >= 0) { if (e.st >= 3) this.highlight(`${e.st} 連擊倒`, e.k); else if (e.fall) this.highlight(e.p[1] > BATH.sinkOut - 2 ? '把對手打進水槽' : '把對手推下桌', e.k); else if (e.b) this.highlight('反彈擊倒', e.k); }
    }
    if (e.e === 'pass' || e.e === 'boom') {
      const nm = (i: number) => { const s = h('span', null, this.names[i] ?? ''); s.style.color = TEAM_CSS[i]; return s; }, r = h('div', null, e.e === 'pass' ? nm(e.f) : '', h('em', { html: e.e === 'pass' ? PALM : BOMB_ICON }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 4) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 6000);
      if (e.e === 'boom') this.highlight(e.l > 0 ? `被炸飛,剩 ${e.l} 命` : '出局', e.v);
    }
    if (e.e === 'round') this.highlight('戴上貓咪頭套', e.v);
    if (e.e === 'turn') {
      const nm = (i: number) => { const s = h('span', null, this.names[i] ?? ''); s.style.color = TEAM_CSS[i]; return s; }, r = h('div', null, e.f >= 0 ? nm(e.f) : '', h('em', { html: PAW }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 4) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 6000); this.highlight('變成貓了', e.v);
    }
    if (e.e === 'safe') this.highlight(e.w.length ? `${e.w.map((i) => this.names[i]).join('、')} 撐過` : '全部變成貓了', -1);
    if (e.e === 'jam') { if (e.k === 'fog') this.highlight('煙霧瀰漫', -1); else this.highlight('被潑墨水', e.v); }
    if (e.e === 'drop') this.highlight(`空投 ${ITEM_INFO[e.k].name}`, -1);
    if (e.e === 'take') this.highlight(e.o >= 0 ? `和 ${this.names[e.o]} 換座位` : e.g === 'stuck' ? '抽到膠水' : `拿到 ${ITEM_INFO[e.g].name}`, e.v);
    if (e.e === 'lead' && !this.surv) this.highlight('取得領先', e.v);
    if (e.e === 'phase' && e.s === 'bell') this.highlight(this.surv ? '最後對決' : '下課鐘響 得分加倍', -1);
  }
}
export function resultBoard(rows: ResultRow[], note: string, rules: Rules = 'survival'): HTMLElement {
  const top = rows.filter((r) => r.rank === 1), t = h('h1', null, ...top.map((r) => { const s = h('span', null, r.name); s.style.color = TEAM_CSS[r.id]; return s; }), h('small', null, top.length > 1 ? '並列第一' : '獲勝'));
  return h('section', { className: 'c-result' }, t, h('ol', null, ...rows.map((r) => { const e = h('li', null, h('b', null, String(r.rank)), h('span', null, r.name), ...(rules === 'bomb' ? [h('strong', null, pips(r.lives)), h('em', null, r.lives ? `剩 ${r.lives} 命` : '出局'), h('em', null, `傳出 ${r.kos}`), h('em', null, `被炸 ${r.deaths}`)] : rules === 'cat' ? [h('strong', null, String(r.score)), h('em', null, '分'), h('em', null, `抓到 ${r.kos}`), h('em', null, `撐過 ${r.hits} 回`)] : [h('strong', null, String(r.kos)), h('em', null, '擊倒'), h('em', null, `傷害 ${r.damage}`), h('em', null, `存活 ${Math.round(r.time)} 秒`)])); e.style.setProperty('--c', TEAM_CSS[r.id]); return e; })), h('p', null, note));
}
