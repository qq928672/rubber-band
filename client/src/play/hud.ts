import { BAL, BOMB, CAT, ITEMS, ITEM_INFO } from '../../../shared/config';
import type { GameEvent } from '../../../shared/sim';
import { living, type Frame, type Session } from '../net/session';
import { clockText, h } from '../ui';
import { heat } from '../view/bombFx';
import { ITEM_COLOR, TEAM_CSS, css } from '../view/palette';

const LOOP = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8 13c-3 6 1 13 8 16s17 3 18-4-6-10-13-14S11 7 8 13Z" fill="none" stroke="currentColor" stroke-width="3.6"/></svg>';
const DASH = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 14h12M4 21h10M9 28h9" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="m22 10 11 10-11 10" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const PALM = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M12.5 22.5V11.2a2.3 2.3 0 0 1 4.6 0V8.3a2.3 2.3 0 0 1 4.6 0v2a2.3 2.3 0 0 1 4.6 0v3.6a2.2 2.2 0 0 1 4.4 0v10.6c0 6.4-4 10.3-9.4 10.3-4.6 0-7.2-2-9.6-6.2l-3.9-6.9c-1.4-2.6 1.7-4.4 3.4-2.3Z" fill="currentColor"/></svg>';
export const BOMB_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="18" cy="24" r="12.5" fill="currentColor"/><path d="m24 11 4 3.4 M27 12c1.500-4 5-1.500 6.500-5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
export const PAW = '<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="currentColor"><ellipse cx="9" cy="18" rx="3.900" ry="5" transform="rotate(-24 9 18)"/><ellipse cx="16" cy="11" rx="4" ry="5.300" transform="rotate(-7 16 11)"/><ellipse cx="24.500" cy="11" rx="4" ry="5.300" transform="rotate(7 24.500 11)"/><ellipse cx="31.500" cy="18" rx="3.900" ry="5" transform="rotate(24 31.500 18)"/><path d="M20.200 19c5 0 10 6 10 10.500 0 3.500-2.800 5-5.600 4.600-1.800-.3-2.900-.9-4.400-.9s-2.600.6-4.400.9c-2.800.4-5.600-1.100-5.600-4.600C10.200 25 15.200 19 20.200 19Z"/></g></svg>';
export const CAT_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 8c0-2.300 2-3 3.600-1.600l5.600 4.900a19 19 0 0 1 7.600 0l5.600-4.900C31 5 33 5.700 33 8v13.500C33 29.500 27.500 34 20 34S7 29.500 7 21.500Z" fill="currentColor"/><g fill="#2a1c18"><ellipse cx="14.300" cy="20.500" rx="2" ry="2.700"/><ellipse cx="25.700" cy="20.500" rx="2" ry="2.700"/><path d="M18 25.300h4L20 27.600Z"/></g></svg>';
/** 剩餘生命:小圓點 */
export const pips = (n: number): HTMLElement => h('u', { className: 'pips', ariaLabel: `剩 ${n} 命` }, ...Array.from({ length: BOMB.lives }, (_, i) => h('i', { className: i < n ? 'on' : '' })));

export class Hud {
  readonly root: HTMLElement; readonly corner: HTMLElement; readonly base: HTMLElement; readonly knob: HTMLElement; readonly fire: HTMLElement; readonly fire2: HTMLElement; readonly dodge: HTMLElement; readonly menu: HTMLElement;
  private time = h('div', { className: 'time' }); private rank = h('div', { className: 'rank' }); private feed = h('div', { className: 'feed' }); private hpN = h('b'); private hpF = h('i'); private ping = h('span', { className: 'ping' }); private ring: SVGCircleElement; private cross: HTMLElement; private mark = h('div', { className: 'mark' }); private hurt = h('div', { className: 'hurt' }); private dirs = h('div', { className: 'dirs' }); private big = h('div', { className: 'big' }); private down = h('div', { className: 'down' }); private hpWrap: HTMLElement; private net = h('div', { className: 'net' });
  private rows: { e: HTMLElement; s: HTMLElement; n: HTMLElement }[] = []; private key = ''; private lastT = ''; private lastHp = -1; private lastFull = false; private killer = -1; private bigT = 0; private foe = h('div', { className: 'foe' }, h('i')); private surv = true; private bomb = false; private cat = false; private rush = h('div', { className: 'rush' }); private lastRush = 0; private bkey = ''; private warnB = h('b'); private warn = h('div', { className: 'warn' }, this.warnB, h('strong')); private glow = h('div', { className: 'glow' }); private near = false; private beat = 0; private lastLeft = 0;
  /** 後視鏡外框;畫面由 3D 舞台畫在它的位置 */ readonly mirror = h('div', { className: 'mirror' });
  /** 有人在拍得到的範圍內(準星與傳遞鍵提示) */
  inReach = false;
  /** 出局後的操作(單人模式可直接重來) */
  readonly after = h('div', { className: 'after' }); readonly watch = h('div', { className: 'watch' });

  private toast = h('div', { className: 'airmsg' }); private toastT = 0; private fxs = h('div', { className: 'fxs' }); private chips: { e: HTMLElement; n: HTMLElement; b: HTMLElement; on: boolean; k: string }[] = []; private marks = h('div', { className: 'drops' }); private pins: { e: HTMLElement; a: HTMLElement; n: HTMLElement; d: HTMLElement; id: number }[] = [];

  constructor() {
    for (let i = 0; i < 5; i++) { const n = h('span'), b = h('i'), e = h('div', { hidden: true }, n, h('u', null, b)); this.fxs.append(e); this.chips.push({ e, n, b, on: false, k: '' }); }
    for (let i = 0; i < 2; i++) { const a = h('i'), n = h('span'), d = h('b'), e = h('div', { hidden: true }, a, n, d); this.marks.append(e); this.pins.push({ e, a, n, d, id: -1 }); }
    this.cross = h('div', { className: 'cross', html: '<svg viewBox="-40 -40 80 80"><circle r="25" class="track"/><circle r="25" class="ring" pathLength="100" transform="rotate(-90)"/><path d="M-10 0h-6M10 0h6M0-10v-6M0 10v6"/><circle r="1.5" class="dot"/></svg>' });
    this.ring = this.cross.querySelector('.ring')!; this.knob = h('i'); this.base = h('div', { className: 'stick' }, this.knob);
    this.fire = h('div', { className: 'btn fire', html: `<u></u>${LOOP}` }); this.fire2 = h('div', { className: 'btn fire2', html: `<u></u>${LOOP}` }); this.dodge = h('div', { className: 'btn dodge', html: `<u></u>${DASH}` }); this.menu = h('button', { className: 'pause', ariaLabel: '暫停選單', html: '<i></i><i></i>' });
    this.hpWrap = h('div', { className: 'hp' }, this.hpN, h('div', null, this.hpF));
    this.corner = h('div', { className: 'tr' }, this.ping, this.menu);
    this.root = h('div', { className: 'hud', hidden: true }, this.rush, this.glow, this.hurt, h('div', { className: 'touch' }, this.base, this.fire, this.fire2, this.dodge), this.mirror, this.cross, this.mark, this.dirs, this.time, this.rank, this.marks, this.toast, this.fxs, this.warn, this.feed, this.hpWrap, this.down, this.foe, this.watch, this.after, this.big, this.net, this.corner);
  }
  get killerId(): number { return this.killer; }
  get touch(): HTMLElement { return this.root.querySelector('.touch')!; }

  start(s: Session): void {
    this.surv = s.rules === 'survival'; this.bomb = s.rules === 'bomb'; this.cat = s.rules === 'cat'; this.warnB.textContent = this.cat ? '你是貓' : '你持有炸彈!'; this.warn.lastElementChild!.textContent = ''; this.glow.style.opacity = this.rush.style.opacity = '0'; this.lastRush = 0; this.bkey = ''; this.near = this.inReach = false; this.lastLeft = 0; this.root.classList.toggle('bm', this.bomb || this.cat); this.root.classList.toggle('cm', this.cat); this.root.classList.remove('held', 'reach', 'alarm');
    for (const b of [this.fire, this.fire2]) { const i = b.querySelector('svg')!; i.outerHTML = this.bomb ? PALM : this.cat ? PAW : LOOP; }
    this.after.textContent = ''; this.watch.textContent = ''; this.down.dataset.x = '';
    this.rank.textContent = ''; this.feed.textContent = ''; this.big.textContent = ''; this.key = ''; this.lastT = ''; this.lastHp = -1; this.killer = -1; this.root.classList.remove('bell');
    this.rows = s.names.map((n, i) => { const sc = h('b', null, '0'), nm = h('span', null, n), e = h('div', { className: i === s.me ? 'me' : '' }, h('i'), nm, sc); e.style.setProperty('--c', TEAM_CSS[i]); this.rank.append(e); return { e, s: sc, n: nm }; });
    this.root.style.setProperty('--me', TEAM_CSS[s.me] ?? '#fff');
  }
  update(dt: number, f: Frame, s: Session, onTarget: number, ping: number | null, info: string): void {
    const me = f.players[s.me], left = living(f), t = this.surv ? String(left.length) : clockText(f.time), rd = f.cat ? `${f.cat.round}/${f.cat.rounds}` : ''; if (t + rd !== this.lastT) { this.lastT = t + rd; this.time.textContent = ''; if (this.surv) this.time.append(h('small', null, '剩'), t, h('small', null, '人')); else { this.time.textContent = t; if (rd) this.time.append(h('small', null, `第 ${rd} 回`)); } }
    const key = f.players.map((p) => `${p.score},${p.damage},${p.connected},${p.alive}`).join('|');
    if (key !== this.key) {
      this.key = key; const gone = (p: { alive: boolean; respawn: number }) => (this.surv || this.bomb || this.cat) && !p.alive && p.respawn <= 0, o = [...f.players].sort((a, b) => Number(gone(a)) - Number(gone(b)) || b.score - a.score || b.damage - a.damage || a.id - b.id);
      o.forEach((p, i) => { const r = this.rows[p.id]; r.e.style.translate = `0 ${(i - p.id) * 100}%`; if (!this.bomb) r.s.textContent = String(p.score); r.e.classList.toggle('off', !p.connected); r.e.classList.toggle('out', gone(p)); });
    }
    if (this.bomb) this.bombUi(dt, f, s); else if (this.cat) this.catUi(f, s); this.effects(s);
    // 危急加速:畫面邊緣極淡的速度線,只有自己正在加速奔跑時才出現
    const rk = s.self.bomb && me.alive ? Math.max(0, (s.self.boost - BOMB.rushBase) / (BOMB.rush[BOMB.rush.length - 1][1] - BOMB.rushBase)) * Math.min(1, Math.hypot(me.vx, me.vz) / BAL.moveSpeed) : 0; this.lastRush += (rk - this.lastRush) * (1 - Math.exp(-7 * dt)); const ro = (this.lastRush * 0.55).toFixed(2); if (this.rush.style.opacity !== ro) this.rush.style.opacity = ro;
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.toast.classList.remove('on');
    if (me.hp !== this.lastHp && !this.bomb && !this.cat) { this.lastHp = me.hp; this.hpN.textContent = String(me.hp); this.hpF.style.scale = `${me.hp / BAL.maxHp} 1`; this.hpWrap.classList.toggle('low', me.hp <= 30 && me.alive); }
    const c = me.alive && s.self.charging ? s.self.charge : 0; this.ring.style.strokeDashoffset = String(100 - c * 100); this.cross.classList.toggle('charging', c > 0 || s.self.charging); this.cross.classList.toggle('aim', onTarget >= 0); this.cross.style.opacity = me.alive && !me.falling ? '' : '0';
    this.fire.style.setProperty('--v', String(c)); this.fire2.style.setProperty('--v', String(c)); const full = c >= 1; if (full !== this.lastFull) { this.lastFull = full; this.cross.classList.toggle('full', full); this.fire.classList.toggle('full', full); }
    this.dodge.style.setProperty('--v', String(1 - s.self.dodgeCd / (s.self.cat ? CAT.dodgeCooldown : BAL.dodgeCooldown))); this.dodge.classList.toggle('ready', s.self.dodgeCd <= 0);
    const dead = !me.alive && f.phase !== 'over'; if (this.bomb || this.cat) { this.cross.classList.toggle('aim', this.inReach); if (s.self.stun > 0) this.cross.style.opacity = '0'; } this.down.classList.toggle('on', dead);
    if (dead) this.downText(me.respawn, f);
    // 最後對決:指出對手方位,避免兩人找不到彼此
    const op = this.surv && me.alive && left.length === 2 ? left.find((p) => p.id !== s.me && !p.ghost) : undefined; this.foe.classList.toggle('on', !!op && f.phase !== 'countdown');
    if (op) { const a = Math.atan2(-(op.x - me.x), -(op.z - me.z)) - me.yaw; this.foe.style.rotate = `${-a * 57.2958}deg`; this.foe.style.setProperty('--c', TEAM_CSS[op.id]); }
    const pt = info || (ping !== null ? `${Math.round(ping)} ms` : ''); if (this.ping.textContent !== pt) this.ping.textContent = pt; this.ping.classList.toggle('bad', (ping ?? 0) > 160);
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.big.textContent = '';
  }
  private downText(respawn: number, f: Frame): void { const k = f.players[this.killer], a = this.surv || this.bomb || this.cat ? `第 ${living(f).length + 1} 名` : String(Math.max(1, Math.ceil(respawn))); const x = `${this.killer}|${a}`; if (this.down.dataset.x === x) return; this.down.dataset.x = x; this.down.textContent = ''; const n = h('b', { className: this.surv || this.bomb || this.cat ? 'txt' : '' }, a); this.down.append(n); if (k) { const s = h('span', null, k.name); s.style.color = TEAM_CSS[k.id]; this.down.append(h('p', null, '被 ', s, ' 擊倒')); } }
  /** 炸彈傳遞:警示、倒數、生命 */
  private bombUi(dt: number, f: Frame, s: Session): void {
    const b = f.bomb!, held = b.holder === s.me, H = heat(b.left), n = b.left >= 0 ? Math.ceil(b.left - 1e-3) : 0;
    this.root.classList.toggle('held', held); this.root.classList.toggle('alarm', held && H.alarm); if (this.inReach !== this.near) { this.near = this.inReach; this.root.classList.toggle('reach', this.near); }
    this.beat = (this.beat + dt * H.hz) % 1; this.glow.style.opacity = held ? String((0.35 + 0.65 * H.k) * (0.6 + 0.4 * (0.5 + 0.5 * Math.cos(this.beat * 6.283)))) : '0';
    if (held && n !== this.lastLeft) { const e = this.warn.lastElementChild as HTMLElement; e.textContent = n > 0 ? String(n) : ''; if (n > 0) { e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; navigator.vibrate?.(H.alarm ? 40 : 18); } } this.lastLeft = held ? n : 0; if (!held && this.warn.lastElementChild!.textContent) this.warn.lastElementChild!.textContent = '';
    const key = `${b.lives.join()}|${b.holder}`; if (key === this.bkey) return; this.bkey = key;
    this.rows.forEach((r, i) => { r.s.textContent = ''; r.s.append(pips(b.lives[i])); r.e.classList.toggle('hot', i === b.holder); }); const mine = pips(b.lives[s.me]); this.hpN.textContent = ''; this.hpN.append(mine);
  }
  /** 貓咪感染:誰是貓、能不能抓 */
  private catUi(f: Frame, s: Session): void {
    const c = f.cat!, held = c.cats[s.me] && c.stage !== 'gap'; this.root.classList.toggle('held', held); if (this.inReach !== this.near) { this.near = this.inReach; this.root.classList.toggle('reach', this.near); }
    const key = c.cats.join(); if (key === this.bkey) return; this.bkey = key;
    this.rows.forEach((r, i) => { const e = r.e.firstElementChild!; e.innerHTML = c.cats[i] ? CAT_ICON : ''; r.e.classList.toggle('kitty', c.cats[i]); });
  }
  /** 自己身上的道具效果與剩餘時間 */
  private effects(s: Session): void {
    const x = s.self, ammo = x.ammo === 1 ? 'triple' : x.ammo === 2 ? 'giant' : 'bouncy', max = x.ammo === 1 ? ITEMS.tripleShots : x.ammo === 2 ? ITEMS.giantShots : ITEMS.bouncyShots;
    const l: [string, number, string][] = [['shield', x.shield / ITEMS.shieldSeconds, '無敵'], ['fast', x.fast / ITEMS.fastSeconds, '加速'], ['stuck', x.slow / ITEMS.slowSeconds, '變慢'], ['ghost', x.ghost / ITEMS.ghostSeconds, '隱形'], [ammo, x.ammoN / max, `${ITEM_INFO[ammo as 'triple'].name} ${x.ammoN}`]];
    l.forEach(([k, v, t], i) => { const c = this.chips[i], on = v > 0; if (on !== c.on) { c.on = on; c.e.hidden = !on; } if (!on) return; if (c.k !== t) { c.k = t; c.n.textContent = t; c.e.style.setProperty('--c', css(ITEM_COLOR[k])); } c.b.style.scale = `${Math.min(1, v)} 1`; });
    this.root.classList.toggle('shielded', x.shield > 0); this.root.classList.toggle('stuck', x.slow > 0); this.root.classList.toggle('ghosted', x.ghost > 0);
  }
  /** 空投方向標記:畫面內貼著落點,畫面外貼在邊緣並指向它 */
  drops(l: { id: number; k: string; x: number; y: number; edge: boolean; rot: number; dist: number; air: boolean }[]): void {
    this.pins.forEach((p, i) => {
      const d = l[i]; if (p.e.hidden !== !d) p.e.hidden = !d; if (!d) { p.id = -1; return; }
      if (p.id !== d.id) { p.id = d.id; p.n.textContent = ITEM_INFO[d.k as 'fast'].name; p.e.style.setProperty('--c', css(ITEM_COLOR[d.k])); }
      p.e.style.transform = `translate(${d.x.toFixed(1)}px,${d.y.toFixed(1)}px)`; p.a.style.rotate = `${d.edge ? d.rot : 180}deg`; p.e.classList.toggle('air', d.air); const t = String(Math.round(d.dist)); if (p.d.textContent !== t) p.d.textContent = t;
    });
  }
  tell(t: string, color: string): void { this.toast.textContent = t; this.toast.style.setProperty('--c', color); this.toast.classList.add('on'); this.toastT = 2.4; }
  say(t: string, cls = '', dur = 1, sub = ''): void { this.big.className = `big ${cls}`; this.big.textContent = ''; this.big.append(h('b', null, t)); if (sub) this.big.append(h('small', null, sub)); this.bigT = dur; }
  setNet(t: string): void { this.net.textContent = t; this.net.classList.toggle('on', !!t); }

  onEvent(e: GameEvent, f: Frame, meId: number, yaw: number): void {
    if (e.e === 'hit' && e.f === meId) { this.mark.className = 'mark'; void this.mark.offsetWidth; this.mark.className = `mark on${e.hp <= 0 ? ' ko' : e.c > 0.9 ? ' heavy' : ''}`; const d = h('span', { className: 'dmg' }, String(e.d)); d.style.left = `${54 + Math.random() * 3}%`; this.root.append(d); setTimeout(() => d.remove(), 650); }
    if (e.e === 'hit' && e.t === meId) {
      const a = Math.atan2(-e.k[0], -e.k[1]), rel = Math.atan2(Math.sin(a - Math.atan2(-Math.sin(yaw), -Math.cos(yaw))), Math.cos(a - Math.atan2(-Math.sin(yaw), -Math.cos(yaw)))), d = h('i'); d.style.rotate = `${(-rel * 180) / Math.PI}deg`; this.dirs.append(d); setTimeout(() => d.remove(), 900);
      this.hurt.className = 'hurt'; void this.hurt.offsetWidth; this.hurt.className = 'hurt on';
    }
    if (e.e === 'drop') this.tell(`空投  ${ITEM_INFO[e.k].name}`, css(ITEM_COLOR[e.k]));
    if (e.e === 'take') {
      const who = f.players[e.v]?.name ?? '', me = f.players[meId];
      if (e.v === meId) this.say(ITEM_INFO[e.g].name, 'item', 1.5, e.g === 'swap' && e.o >= 0 ? `和 ${f.players[e.o].name} 互換位置` : ITEM_INFO[e.g].tip);
      else if (me?.alive && e.g === 'glue' && !me.shield) this.say('被黏住了', 'item', 1.3, `${who} 用了強力膠`);
      else if (e.o === meId) this.say('換座位', 'item', 1.3, `${who} 和你互換位置`);
      else this.tell(`${who} 拿到 ${ITEM_INFO[e.g].name}`, TEAM_CSS[e.v]);
    }
    if (e.e === 'give' || e.e === 'pass' || e.e === 'boom') {
      const nm = (i: number) => { const s = h('span', null, f.players[i]?.name ?? ''); s.style.color = TEAM_CSS[i]; return s; };
      if (e.e !== 'give') { const r = h('div', { className: e.v === meId || (e.e === 'pass' && e.f === meId) ? 'mine' : '' }, e.e === 'pass' ? nm(e.f) : '', h('em', { className: 'bi', html: e.e === 'pass' ? PALM : BOMB_ICON }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 3) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 4200); }
      if (e.e === 'pass' && e.f === meId) this.say('傳出去了', 'item', 0.9, `給 ${f.players[e.v].name}`); else if (e.e === 'boom' && e.v === meId) this.say(e.l > 0 ? `剩 ${e.l} 命` : '出局', 'item', 1.6); else if (e.e === 'boom') this.tell(`${f.players[e.v].name} 被炸飛`, TEAM_CSS[e.v]);
    }
    if (e.e === 'round') { if (e.v === meId) this.say('你是貓', 'cat', 2.6, '戴好頭套就去拍人'); else { this.say(`${f.players[e.v]?.name ?? ''} 是貓`, 'cat', 2.6, '快跑'); } }
    if (e.e === 'turn') {
      const nm = (i: number) => { const s = h('span', null, f.players[i]?.name ?? ''); s.style.color = TEAM_CSS[i]; return s; }, r = h('div', { className: e.v === meId || e.f === meId ? 'mine' : '' }, e.f >= 0 ? nm(e.f) : '', h('em', { className: 'bi', html: PAW }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 3) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 4200);
      if (e.v === meId) this.say('你變成貓了', 'cat', 1.6, '去抓剩下的人'); else if (e.f === meId) this.say('抓到了', 'cat', 0.9, `${f.players[e.v].name} 變成貓`);
    }
    if (e.e === 'safe') { const me = e.w.includes(meId); this.say(me ? '撐過了' : e.w.length ? '時間到' : '全部變成貓了', 'cat', 2.4, me ? `+${CAT.safePoints} 分` : e.w.length ? `${e.w.map((i) => f.players[i].name).join('、')} 撐過` : ''); }
    if (e.e === 'ko') {
      if (e.v === meId) this.killer = e.k; const nm = (i: number) => { const s = h('span', null, f.players[i]?.name ?? ''); s.style.color = TEAM_CSS[i]; return s; };
      const r = h('div', { className: e.k === meId || e.v === meId ? 'mine' : '' }, e.k >= 0 ? nm(e.k) : '', h('em', { html: LOOP }), nm(e.v)); this.feed.prepend(r); while (this.feed.children.length > 3) this.feed.lastChild!.remove(); setTimeout(() => r.remove(), 4200);
      if (e.k === meId && e.pts) this.say(this.surv ? '擊倒' : `+${e.pts}`, 'pts', 0.9);
    }
    if (e.e === 'phase' && e.s === 'bell') { this.root.classList.add('bell'); this.say(this.surv ? '最後對決' : '下課鐘響  得分加倍', 'bellmsg', 2); }
  }
}
