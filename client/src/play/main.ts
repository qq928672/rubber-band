import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import '../style.css';
import * as THREE from 'three';
import { BAL, MAP_LABEL, MAP_PICKS, MODE_INFO, NAME_MAX, PICKS, PICK_LABEL, PICK_NOTE, PLAYLIST, RULES_LABEL, cleanName, drawRules, mapFor, nextRules, type JamKind, type MapPick, type Mode, type Pick } from '../../../shared/config';
import { reach, tagOf } from '../../../shared/bomb';
import type { RoomState } from '../../../shared/protocol';
import type { GameEvent, ResultRow } from '../../../shared/sim';
import { sweepWorld } from '../../../shared/physics';
import { Director } from '../spectate/director';
import { LocalSession, NetSession, living, type Frame, type PV, type Session } from '../net/session';
import { RoomClient, createRoom, shareOrigin } from '../net/room';
import { LOGO, h, qrSvg } from '../ui';
import { sfx } from '../view/audio';
import { BombSound } from '../view/bombSound';
import { TEAM_CSS } from '../view/palette';
import { chasedFrom } from '../view/mirror';
import { Stage } from '../view/stage';
import { Hud, pips } from './hud';
import { Input } from './input';
import { isTouch, pickQuality, save, settings } from './settings';

const ui = document.getElementById('ui')!, canvas = document.getElementById('view') as HTMLCanvasElement;
const stage = new Stage(canvas, pickQuality()); stage.sfx = sfx;
const boom = new BombSound(sfx), hud = new Hud(), screen = h('div', { className: 'screen' });
const input = new Input(hud.touch, hud.base, hud.knob, hud.fire, hud.dodge, hud.fire2);
stage.mirror.el = hud.mirror; ui.append(hud.root, screen, fsButton('全螢幕'), turnHint()); hud.corner.prepend(fsButton());

/** 全螢幕按鈕:只在支援的觸控裝置顯示,已全螢幕時由 CSS 隱藏 */
function fsButton(label = ''): HTMLElement {
  const b = h('button', { className: label ? 'fs lab' : 'fs', ariaLabel: '全螢幕', hidden: !isTouch || !document.documentElement.requestFullscreen, onclick: () => goFull(true), html: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
  if (label) b.append(h('span', null, label)); return b;
}

/** 固定橫向遊玩:手機直拿時全程蓋住畫面,並說明轉不動時怎麼辦(CSS 控制顯示) */
function turnHint(): HTMLElement {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua), canLock = 'lock' in (window.screen.orientation ?? {}) && !!document.documentElement.requestFullscreen;
  const tip = /\bLine\//.test(ua) ? `LINE 裡轉不動時\n請改用 ${ios ? 'Safari' : 'Chrome'} 開啟` : ios ? '沒有跟著轉?\n從右上角往下滑,關閉「直向鎖定」' : '沒有跟著轉?\n從上方往下滑,打開「自動旋轉」';
  return h('div', { className: 'rotate', role: 'alert' }, h('i'), h('b', null, '把手機橫過來玩'), h('p', null, tip), canLock ? h('button', { className: 'go', onclick: () => goFull() }, '切換成橫向') : '');
}

let session: Session | null = null, demo: LocalSession | null = null, room: RoomClient | null = null, state: RoomState | null = null, you = -1;
let playing = false, paused = false, ended = false, soloResult = false;
const cam = { shake: 0, kick: 0, roll: 0, dead: 0, dodge: 9, dodgeSide: 0, dx: 0, dz: 0, y: 0, gone: 0 }; let spec: Director | null = null, watching = -1;

// ---------- 畫面切換 ----------
function show(...k: (Node | string)[]): void { screen.textContent = ''; screen.append(...k); screen.hidden = false; screen.scrollTop = 0; }
const click = (f: () => void) => () => { sfx.unlock(); sfx.play('ui'); f(); };
const row = (label: string, f: () => void, cls = '', sub = '') => h('button', { className: `row ${cls}`, ariaLabel: label, onclick: click(f) }, label, sub ? h('small', null, sub) : '');
const back = (f: () => void) => h('button', { className: 'back', ariaLabel: '返回', onclick: click(f), html: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
const page = (title: string, f: () => void, ...k: (Node | string)[]) => h('section', { className: 'page' }, h('header', null, back(f), h('h2', null, title)), ...k);
function toast(t: string): void { const e = h('div', { className: 'toast', role: 'status' }, t); ui.append(e); setTimeout(() => e.remove(), 2800); }

/** 選好模式後才問暱稱;電腦上直接可以打字,手機不主動彈出鍵盤以免蓋住畫面 */
function nameField(enter?: () => void): HTMLElement {
  const i = h('input', { value: settings.name, placeholder: '輸入暱稱', maxLength: NAME_MAX, autocomplete: 'off', ariaLabel: '暱稱', onchange: () => { settings.name = cleanName(i.value, ''); i.value = settings.name; save(); } }) as HTMLInputElement;
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { if (enter) enter(); else i.blur(); } }); if (!isTouch && !settings.name) setTimeout(() => i.focus());
  return h('label', { className: 'name' }, h('span', null, '暱稱'), i);
}
const myName = () => { const i = screen.querySelector<HTMLInputElement>('.name input'); if (i) { settings.name = cleanName(i.value, ''); save(); } return settings.name || '玩家'; };

function home(): void {
  leaveRoom(); startDemo();
  show(h('section', { className: 'home' }, h('div', { html: LOGO }), h('nav', null, row('單人練習', soloMenu, 'main', '對上三名電腦'), row('雙人對戰', () => openRoom('duel'), 'main', '一對一'), row('四人混戰', () => openRoom('ffa'), 'main', '缺人可補電腦'), h('div', { className: 'minor' }, row('加入房間', () => joinMenu()), row('操作說明', help), row('設定', options)))));
}
/** 玩法選擇:指定一種、隨機、或各玩一遍;下方一行說明隨選擇更新 */
function pickSeg(cur: Pick, on: (p: Pick) => void): HTMLElement {
  const note = h('p', { className: 'note' }, PICK_NOTE[cur]), seg = h('div', { className: 'seg', role: 'group', ariaLabel: '玩法' }, ...PICKS.map((k) => h('button', { className: k === cur ? 'on' : '', onclick: click(() => { [...seg.children].forEach((c, i) => c.classList.toggle('on', PICKS[i] === k)); note.textContent = PICK_NOTE[k]; on(k); }) }, PICK_LABEL[k])));
  return h('div', { className: 'pick' }, seg, note);
}
/** 地圖選擇:指定一張,或每局輪流 */
const mapSeg = (cur: MapPick, on: (m: MapPick) => void): HTMLElement => { const seg = h('div', { className: 'seg', role: 'group', ariaLabel: '地圖' }, ...MAP_PICKS.map((k) => h('button', { className: k === cur ? 'on' : '', onclick: click(() => { [...seg.children].forEach((c, i) => c.classList.toggle('on', MAP_PICKS[i] === k)); on(k); }) }, MAP_LABEL[k]))); return h('div', { className: 'line maps' }, h('span', null, '地圖'), seg); };
function soloMenu(): void {
  const seg = h('div', { className: 'seg', role: 'group', ariaLabel: 'AI 難度' }, ...DIFFS.map(([d, t], i) => h('button', { className: d === settings.difficulty ? 'on' : '', onclick: click(() => { settings.difficulty = d; save(); [...seg.children].forEach((c, k) => c.classList.toggle('on', k === i)); }) }, t)));
  const go = click(() => { const name = myName(); goFull(); soloRound = 0; startSolo(name); });
  show(page('單人練習', home, nameField(go), pickSeg(settings.pick, (k) => { settings.pick = k; save(); }), h('div', { className: 'pair' }, mapSeg(settings.map, (k) => { settings.map = k; save(); }), h('div', { className: 'line' }, h('span', null, '電腦'), seg)), h('div', { className: 'acts' }, h('button', { className: 'go', onclick: go }, '開打'), h('button', { className: 'ghost', onclick: click(() => void host('solo', settings.pick)) }, '同步到大螢幕'))));
}
const DIFFS: ['easy' | 'normal' | 'hard', string][] = [['easy', '輕鬆'], ['normal', '普通'], ['hard', '凶猛']];
let soloRound = 0;
/** 再來一局的按鈕文字:玩法會換時先說清楚 */
const againLabel = (p: Pick, round: number) => (p === 'each' ? (round % PLAYLIST.length ? `下一局 ${RULES_LABEL[nextRules(p, round)!]}` : '再來一輪') : p === 'random' ? '再來一局(隨機)' : '再來一局');
function openRoom(mode: Mode): void {
  const go = click(() => void host(mode));
  show(page(MODE_INFO[mode].label, home, nameField(go), h('div', { className: 'acts' }, h('button', { className: 'go', onclick: go }, '開房間'))));
}
async function host(mode: Mode, pick: Pick = 'survival'): Promise<void> {
  myName(); const note = h('p', { className: 'note' }, '建立房間中…'), here = page(MODE_INFO[mode].label, home, note); show(here);
  // Render 免費方案閒置後會休眠,第一次連線要等它醒來
  const slow = setTimeout(() => { note.textContent = '伺服器正在喚醒,大約一分鐘,請不要關掉畫面…'; }, 3500);
  try { const c = await createRoom(mode, pick, settings.map); if (here.isConnected) enter(c); } catch { if (here.isConnected) show(page(MODE_INFO[mode].label, home, h('p', { className: 'note' }, '連不上伺服器。請檢查網路後再試一次。'), h('div', { className: 'acts' }, h('button', { className: 'go', onclick: click(() => void host(mode, pick)) }, '重試')))); } finally { clearTimeout(slow); }
}
function joinMenu(code = ''): void {
  const i = h('input', { className: 'code', value: code, maxLength: 4, placeholder: 'ABCD', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, ariaLabel: '房間代碼', oninput: () => { i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); } }) as HTMLInputElement;
  const go = () => { if (i.value.length === 4) { myName(); goFull(); enter(i.value); } else i.focus(); };
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  show(page('加入房間', home, nameField(), i, h('div', { className: 'acts' }, h('button', { className: 'go', onclick: click(go) }, '加入'))));
}
function help(): void {
  const it = (a: string, b: string) => h('div', null, h('dt', null, a), h('dd', null, b));
  show(page('操作說明', home, h('dl', { className: 'help' }, it('左拇指', '拖曳移動'), it('右側空白處', '滑動轉視角'), it('按住射擊鈕', '拉開橡皮筋;同一根手指滑動就能瞄準,放開即發射。左右各有一顆'), it('拉滿', '準星外圈轉金色,傷害 35、擊退最遠'), it('閃避鈕', '往移動方向翻滾,短暫無敵,2 秒冷卻'), it('反彈', '尺、鉛筆盒、削鉛筆機會彈,最多兩次。橡皮擦和簿本會吸掉'), it('制高點', '沿簿本階梯直接走上鉛筆盒,木尺天橋通往兩側字典'), it('空投', '聽到提示就看箭頭,落地後走過去就吃到。有無敵、加速、隱形,也有會害到自己的抽抽樂'), it('桌緣缺口', '重擊能把對手推下桌'), it('浴室', '重擊能把人打進水槽;牙刷可以過橋,踩到泡沫水會打滑'), it('一般模式', '只有一條命,撐到最後一人獲勝'), it('炸彈傳遞', '拿到炸彈時靠近別人、面向他按右側手掌鍵拍擊就能傳出去,隔牆拍不到。每人三條命,最後 5 秒才看得到倒數,時間越少跑得越快'), it('貓咪感染', '一人先戴上貓咪頭套,被拍到的人也會變成貓。撐到時間到得 2 分,抓到一人得 1 分,每人輪流先當貓'), isTouch ? null as never : it('電腦', 'WASD 移動,滑鼠瞄準與左鍵射擊,空白鍵或右鍵閃避'))));
}
function options(): void {
  const range = (l: string, k: 'sens' | 'sfx' | 'music', min: number, max: number) => h('label', null, h('span', null, l), h('input', { type: 'range', min, max, step: 0.05, value: settings[k], oninput: (e: Event) => { settings[k] = Number((e.target as HTMLInputElement).value); save(); sfx.volume = settings.sfx; sfx.musicVolume = settings.music; sfx.apply(); } }));
  const tog = (l: string, k: 'assist' | 'shake' | 'fps' | 'leftFire' | 'mirror') => h('label', null, h('span', null, l), h('input', { type: 'checkbox', checked: settings[k], onchange: (e: Event) => { settings[k] = (e.target as HTMLInputElement).checked; save(); } }));
  const q = h('select', { onchange: () => { settings.quality = (q as HTMLSelectElement).value as typeof settings.quality; save(); if (!playing) location.reload(); else toast('下次開啟時套用'); } }, ...([['auto', '自動'], ['low', '低'], ['mid', '中'], ['high', '高']] as const).map(([v, t]) => h('option', { value: v, selected: settings.quality === v }, t)));
  show(page('設定', playing ? pauseMenu : home, h('div', { className: 'opts' }, range('視角靈敏度', 'sens', 0.4, 2.2), range('音效', 'sfx', 0, 1), range('音樂', 'music', 0, 1), tog('輕微瞄準輔助', 'assist'), tog('左側射擊鈕', 'leftFire'), tog('被追時的後視鏡', 'mirror'), tog('鏡頭震動', 'shake'), tog('顯示連線與效能資訊', 'fps'), h('label', null, h('span', null, '畫質'), q), playing ? '' : h('div', { className: 'cast-row' }, h('span', null, '大螢幕轉播'), h('button', { className: 'ghost', onclick: click(() => { location.href = '/spectate'; }) }, '開啟')))));
}
function pauseMenu(): void {
  paused = true; input.enabled = false; input.reset(); if (document.pointerLockElement) document.exitPointerLock();
  show(h('section', { className: 'page pausep' }, h('h2', null, room ? '對戰仍在進行' : '暫停'), h('div', { className: 'acts col' }, h('button', { className: 'go', onclick: click(resume) }, '繼續'), h('button', { className: 'ghost', onclick: click(options) }, '設定'), h('button', { className: 'ghost', onclick: click(home) }, '離開'))));
}
function resume(): void { paused = false; hud.fire2.hidden = !settings.leftFire; screen.hidden = true; input.enabled = true; }
hud.menu.addEventListener('click', () => { if (!paused && playing) pauseMenu(); });
input.onLock = (l) => { if (!l && playing && !paused && !ended && !isTouch) pauseMenu(); };

// ---------- 房間 ----------
function leaveRoom(): void { room?.leave(); room = null; state = null; you = -1; if (location.search.includes('room=')) history.replaceState(null, '', '/play'); }
function enter(code: string): void {
  leaveRoom(); history.replaceState(null, '', `/play?room=${code}`);
  room = new RoomClient(code, 'player', settings.name, { // 沒填時由伺服器依座位命名為玩家1、玩家2…
    welcome: (y, r) => { you = y; state = r; if (r.status !== 'playing') { if (playing) endGame(); lobby(); if (r.mode === 'solo') room?.send({ t: 'opts', difficulty: settings.difficulty }); } },
    room: (r) => { const was = state?.status; state = r; if (r.status === 'result' && r.results) { if (was === 'playing' || !ended) showResult(r.results); else refreshAgain(); } else if (r.status === 'lobby') lobby(); },
    start: (mode, names, bots, rules, map) => {
      // 斷線重連時沿用同一場,只重設輸入序號
      if (session instanceof NetSession && playing && !ended && session.names.join() === names.join() && session.mode === mode && session.rules === rules && session.arena.map === map) { session.resume(); return; }
      begin(new NetSession(mode, names, bots, you, { sendInput: (b) => room?.sendInput(b) }, 0, rules, map));
    },
    snap: (s) => { if (session instanceof NetSession) session.onSnapshot(s, performance.now()); },
    events: (k, ev) => { if (session instanceof NetSession) session.onEvents(k, ev, performance.now()); },
    link: (l) => hud.setNet(l === 'retry' ? '重新連線中…' : ''),
    error: (_c, msg) => { room = null; state = null; playing = false; hud.root.hidden = true; history.replaceState(null, '', '/play'); startDemo(); show(page('無法加入', home, h('p', { className: 'note' }, msg), h('div', { className: 'acts' }, h('button', { className: 'go', onclick: click(() => joinMenu()) }, '輸入其他代碼'), h('button', { className: 'ghost', onclick: () => { location.href = `/spectate?room=${code}`; } }, '改用觀戰')))); },
  });
  show(page('加入房間', home, h('p', { className: 'note' }, `連線到 ${code}…`)));
}
function lobby(): void {
  const r = state; if (!r || !room) return; if (playing) { playing = false; hud.root.hidden = true; } if (!demo) startDemo(); ended = false;
  const mine = r.seats.find((s) => s.slot === you), isHost = !!mine?.host, solo = r.mode === 'solo', n = MODE_INFO[r.mode].humans, qr = h('div', { className: 'qr' }), link = h('p', { className: 'url' });
  void shareOrigin().then((o) => { const u = solo ? `${o}/spectate?room=${r.code}` : `${o}/play?room=${r.code}`; qr.innerHTML = qrSvg(u); link.textContent = ''; link.append(h('small', null, '大螢幕觀戰'), h('span', null, o.replace(/^https?:\/\//, '')), h('wbr'), h('span', null, '/spectate')); });
  const seats = h('ol', { className: 'seats' }, ...Array.from({ length: n }, (_, i) => { const s = r.seats.find((q) => q.slot === i), e = h('li', { className: s ? (s.ready ? 'ok' : '') : 'empty' }, h('i'), h('span', null, s ? s.name : r.fillBots && !solo ? '電腦' : '等待加入'), h('em', null, s ? (!s.connected ? '斷線' : s.ready ? '準備好了' : s.host ? '房主' : '') : '')); e.style.setProperty('--c', TEAM_CSS[i]); return e; }));
  const start = h('button', { className: 'go', disabled: !solo && !r.canStart, onclick: click(() => { goFull(); if (solo) { room?.send({ t: 'ready', v: true }); setTimeout(() => room?.send({ t: 'start' }), 120); } else room?.send({ t: 'start' }); }) }, '開始');
  const ready = h('button', { className: mine?.ready ? 'ghost' : 'go', onclick: click(() => { goFull(); room?.send({ t: 'ready', v: !mine?.ready }); }) }, mine?.ready ? '取消準備' : '準備');
  const bots = r.mode === 'ffa' && isHost ? h('label', { className: 'fill' }, h('input', { type: 'checkbox', checked: r.fillBots, onchange: (e: Event) => room?.send({ t: 'opts', fillBots: (e.target as HTMLInputElement).checked }) }), h('span', null, '空位補電腦')) : '';
  const kind = isHost ? pickSeg(r.pick, (k) => { if (solo) { settings.pick = k; save(); } room?.send({ t: 'opts', pick: k }); }) : h('p', { className: 'note rule' }, h('b', null, PICK_LABEL[r.pick]), PICK_NOTE[r.pick]), maps = isHost ? mapSeg(r.map, (k) => { settings.map = k; save(); room?.send({ t: 'opts', map: k }); }) : h('p', { className: 'note maps' }, h('b', null, '地圖'), MAP_LABEL[r.map]);
  show(h('section', { className: 'page lobby' }, h('header', null, back(home), h('h2', null, MODE_INFO[r.mode].label)), h('div', { className: 'lob' }, h('div', { className: 'inv' }, qr, h('div', { className: 'bigcode', ariaLabel: `房間代碼 ${r.code}` }, r.code), link), h('div', { className: 'who' }, solo ? h('p', { className: 'note' }, r.spectators ? '大螢幕已連上。' : '用電腦或電視打開左邊的網址並輸入代碼,就能同步轉播。') : seats, kind, maps, h('div', { className: 'foot' }, bots || (!solo && !isHost ? h('p', { className: 'note' }, '全員準備後由房主開始') : ''), h('div', { className: 'acts' }, solo ? '' : ready, isHost || solo ? start : ''))))));
}

// ---------- 對戰 ----------
function startDemo(): void { if (demo) return; playing = false; ended = false; hud.root.hidden = true; input.enabled = false; sfx.stopMusic(); demo = new LocalSession('', 'normal', true); stage.tags = false; session = null; stage.hideId = stage.me = -1; stage.tagThrough = false; stage.setArena(demo.arena, 4); stage.hook(demo.bands); }
function startSolo(name: string): void { const map = mapFor(settings.map, soloRound), rules = drawRules(settings.pick, soloRound++); leaveRoom(); begin(new LocalSession(name, settings.difficulty, false, rules, map)); soloResult = false; }
function begin(s: Session): void {
  demo = null; session = s; playing = true; paused = false; ended = false; stage.setArena(s.arena, s.names.length, s.rules); stage.me = s.me; stage.tags = true; stage.jam.cast = false; stage.hook(s.bands); stage.tagThrough = false; stage.hideId = s.me; stage.warm();
  input.reset(); input.face(s.arena.spawns[s.me].yaw); input.enabled = true; Object.assign(cam, { shake: 0, kick: 0, roll: 0, dead: 0, dodge: 9, y: 0, gone: 0 }); spec = null; watching = -1; hud.start(s); hud.root.hidden = false; hud.fire2.hidden = !settings.leftFire; screen.hidden = true; lastCount = 9; hud.tell(s.rules === 'bomb' ? '炸彈傳遞:拍人把炸彈傳出去' : s.rules === 'cat' ? '貓咪感染:別被貓拍到' : '一般模式:活到最後', '#ffe9c4'); sfx.unlock(); sfx.startMusic();
}
function endGame(): void { playing = false; ended = true; input.enabled = false; input.reset(); if (document.pointerLockElement) document.exitPointerLock(); sfx.stopMusic(); sfx.tension(0); }
function showResult(rows: ResultRow[]): void {
  endGame(); hud.root.hidden = true; const me = rows.find((r) => r.id === (session?.me ?? you)), win = me?.rank === 1, tie = rows.filter((r) => r.rank === 1).length > 1;
  const again = h('button', { className: 'go again', onclick: click(() => { if (room) { room.send({ t: 'again' }); refreshAgain(true); } else startSolo(settings.name || '玩家'); }) }, room && state ? againLabel(state.pick, state.round) : againLabel(settings.pick, soloRound));
  if (session?.rules === 'bomb') {
    show(h('section', { className: 'page result' }, h('h1', null, win ? (tie ? '並列第一' : '你贏了') : `第 ${me?.rank ?? '-'} 名`), h('ol', { className: 'table bt' }, h('li', { className: 'th' }, h('b'), h('span'), h('em', null, '生命'), h('em', null, '傳出'), h('em', null, '被炸')), ...rows.map((r) => { const e = h('li', { className: r === me ? 'me' : '' }, h('b', null, String(r.rank)), h('span', null, r.name), h('em', null, pips(r.lives)), h('em', null, String(r.kos)), h('em', null, String(r.deaths))); e.style.setProperty('--c', TEAM_CSS[r.id]); return e; })), h('p', { className: 'note wait' }), h('div', { className: 'acts' }, again, room ? h('button', { className: 'ghost', onclick: click(() => room?.send({ t: 'lobby' })) }, '回房間') : '', h('button', { className: 'ghost', onclick: click(home) }, '主選單'))));
    refreshAgain(); return;
  }
  if (session?.rules === 'cat') {
    show(h('section', { className: 'page result' }, h('h1', null, win ? (tie ? '並列第一' : '你贏了') : `第 ${me?.rank ?? '-'} 名`), h('ol', { className: 'table' }, h('li', { className: 'th' }, h('b'), h('span'), h('em', null, '分數'), h('em', null, '抓到'), h('em', null, '撐過'), h('em', null, '沒被抓')), ...rows.map((r) => { const e = h('li', { className: r === me ? 'me' : '' }, h('b', null, String(r.rank)), h('span', null, r.name), h('em', null, String(r.score)), h('em', null, String(r.kos)), h('em', null, `${r.hits}回`), h('em', null, `${Math.round(r.time)}秒`)); e.style.setProperty('--c', TEAM_CSS[r.id]); return e; })), h('p', { className: 'note wait' }), h('div', { className: 'acts' }, again, room ? h('button', { className: 'ghost', onclick: click(() => room?.send({ t: 'lobby' })) }, '回房間') : '', h('button', { className: 'ghost', onclick: click(home) }, '主選單'))));
    refreshAgain(); return;
  }
  show(h('section', { className: 'page result' }, h('h1', null, win ? (tie ? '並列第一' : '你贏了') : `第 ${me?.rank ?? '-'} 名`), h('ol', { className: 'table' }, h('li', { className: 'th' }, h('b'), h('span'), h('em', null, '擊倒'), h('em', null, '傷害'), h('em', null, '命中'), h('em', null, '存活')), ...rows.map((r) => { const e = h('li', { className: r === me ? 'me' : '' }, h('b', null, String(r.rank)), h('span', null, r.name), h('em', null, String(r.kos)), h('em', null, String(r.damage)), h('em', null, r.shots ? `${Math.round((r.hits / r.shots) * 100)}%` : '-'), h('em', null, `${Math.round(r.time)}秒`)); e.style.setProperty('--c', TEAM_CSS[r.id]); return e; })), h('p', { className: 'note wait' }), h('div', { className: 'acts' }, again, room ? h('button', { className: 'ghost', onclick: click(() => room?.send({ t: 'lobby' })) }, '回房間') : '', h('button', { className: 'ghost', onclick: click(home) }, '主選單'))));
  refreshAgain();
}
function refreshAgain(sent = false): void { const w = screen.querySelector('.wait'); if (!w || !state) return; const on = state.seats.filter((s) => s.connected), n = on.filter((s) => s.ready).length, me = on.find((s) => s.slot === you); if (on.length > 1 && (n || sent)) w.textContent = me?.ready || sent ? `等待其他玩家(${Math.max(n, 1)}/${on.length})` : `${n}/${on.length} 位玩家想再來一局`; }

let lastCount = 9, lastSec = -1, wasFull = false;
function onEvent(e: GameEvent, s: Session): void {
  const f = s.frame, me = s.me, mp = f.players[me]; stage.onEvent(e, f); hud.onEvent(e, f, me, input.yaw); boom.onEvent(e, f, me);
  switch (e.e) {
    case 'slap': if (e.v === me) { stage.hands.onSlap(); cam.kick = 0.35; navigator.vibrate?.(10); } break;
    case 'give': if (e.v === me) navigator.vibrate?.([30, 40, 30]); break;
    case 'pass': if (e.v === me) { cam.shake = 0.5; navigator.vibrate?.([45, 35, 45]); } else if (e.f === me) navigator.vibrate?.(35); break;
    case 'turn': if (e.v === me) { cam.shake = 0.5; navigator.vibrate?.([45, 35, 45]); } else if (e.f === me) navigator.vibrate?.(35); break;
    case 'round': navigator.vibrate?.(e.v === me ? [30, 40, 30] : 20); break;
    case 'jam': if (e.k === 'ink') { if (e.v === me) { cam.shake = Math.max(cam.shake, 0.45); navigator.vibrate?.([70, 30, 25]); } } else hud.tell('煙霧瀰漫', '#ffd98a'); break;
    case 'boom': { const p = f.players[e.v], d = mp ? Math.hypot(p.x - mp.x, p.z - mp.z) : 99; if (e.v === me) { cam.shake = 1; cam.dx = e.d[0]; cam.dz = e.d[1]; navigator.vibrate?.([90, 40, 60]); } else cam.shake = Math.max(cam.shake, Math.max(0, 0.9 - d * 0.06)); break; }
    case 'shot': if (e.i) break; if (e.o === me) { sfx.play('twang', 0.75, 0.15 + e.c * 0.75); cam.kick = 0.5 + e.c; stage.hands.onShot(e.c); navigator.vibrate?.(e.c > 0.9 ? 22 : 10); } else sfx.at('twang', e.p[0], e.p[1], e.p[2], 0.85, 0.15 + e.c * 0.75); break;
    case 'hit':
      if (e.t === me) { sfx.play('hurt', 0.7 + e.c * 0.3); cam.shake = 0.5 + e.c * 0.5; const l = Math.hypot(e.k[0], e.k[1]) || 1; stage.hands.onHit((e.k[0] * Math.cos(input.yaw) - e.k[1] * Math.sin(input.yaw)) / l, e.c); navigator.vibrate?.(45); }
      else if (e.f === me) sfx.play('hit', 0.75 + e.c * 0.25, 0.9 + e.c * 0.25); else sfx.at('hit', e.p[0], e.p[1], e.p[2], 0.6); break;
    case 'ko': if (e.v === me) { sfx.play('ko', 0.9); cam.dx = e.d[0]; cam.dz = e.d[1]; navigator.vibrate?.([60, 40, 60]); } else if (e.k === me) { sfx.play('ko', 0.8); sfx.play('point', 0.8); navigator.vibrate?.([18, 30, 30]); } else sfx.at('ko', e.p[0], e.p[1], e.p[2], 0.5); break;
    case 'dodge': if (e.v === me) { sfx.play('dodge', 0.6); const sd = e.d[0] * Math.cos(input.yaw) - e.d[1] * Math.sin(input.yaw); cam.dodge = 0; cam.dodgeSide = sd; stage.hands.onDodge(sd); } else { const p = f.players[e.v]; sfx.at('dodge', p.x, 1, p.z, 0.4); } break;
    case 'evade': if (e.v === me) { sfx.play('evade', 0.8); navigator.vibrate?.(12); } break;
    case 'drop': sfx.play('drop', 0.6); break;
    case 'block': if (e.v === me) { sfx.play('block', 0.8); navigator.vibrate?.(15); } else sfx.at('block', e.p[0], e.p[1], e.p[2], 0.9); break;
    case 'take': { const mine = e.v === me || e.o === me, bad = (e.v === me && e.g === 'stuck') || (e.v !== me && e.g === 'glue' && mp?.alive); if (e.o >= 0 && mine) sfx.play('swap', 0.9); else if (bad) sfx.play('bad', 0.7); else if (mine) sfx.play('item', 0.7); else sfx.at('item', e.p[0], e.p[1], e.p[2], 0.45); if (mine || bad) navigator.vibrate?.(25); break; }
    case 'fall': { const p = f.players[e.v]; sfx.at('fall', p.x, 0, p.z, 0.7); break; }
    case 'spawn': if (e.v === me) { input.face(e.yaw); sfx.play('spawn', 0.6); } break;
    case 'phase': if (e.s === 'play') { hud.say('開打', 'begin', 0.7); sfx.play('go', 0.7); } if (e.s === 'bell') { if (s.rules === 'timed') sfx.bell(); else sfx.play('go', 0.5, 0.75); sfx.setIntense(true); } if (e.s === 'over') { sfx.bell(); if (mp && s.rules !== 'survival' && s.rules !== 'cat' && f.time < 0.1) hud.say('時間到', '', 2); } break;
  }
}

const camPos = new THREE.Vector3();
function placeCamera(dt: number, s: Session): void {
  const p = s.frame.players[s.me], c = stage.camera, sh = settings.shake ? 1 : 0;
  cam.shake *= Math.exp(-8 * dt); cam.kick *= Math.exp(-15 * dt); cam.dodge += dt;
  const out = !p.alive || p.falling || s.self.stun > 0.08; cam.dead += ((out ? 1 : 0) - cam.dead) * (out ? 1 - Math.exp(-6 * dt) : 1); stage.hideId = out ? -1 : s.me;
  c.rotation.order = 'YXZ'; if (Math.abs(p.y - cam.y) > 1.3 || p.falling) cam.y = p.y; else cam.y += (p.y - cam.y) * (1 - Math.exp(-15 * dt)); cam.gone = out ? cam.gone + dt : 0;
  if (out && s.rules !== 'timed' && !p.alive && cam.gone > (s.rules === 'bomb' ? 2.4 : s.rules === 'cat' ? 0.2 : 1.9) && s.frame.phase !== 'over') { watch(dt, s); return; }
  if (!out) {
    const dg = cam.dodge < 0.36 ? Math.sin((cam.dodge / 0.36) * Math.PI) : 0, w = Math.sin(stage.time * 47) * cam.shake * 0.012 * sh;
    c.position.set(p.x, cam.y + BAL.eyeHeight - dg * 0.3, p.z); c.rotation.set(input.pitch + cam.kick * 0.008 * sh + w, input.yaw + w * 0.6, -cam.dodgeSide * dg * 0.045 * sh);
    const f = 74 + s.self.charge * -3.5 + dg * 3 + (p.fast ? 5 : 0) - (p.slow ? 3 : 0); if (Math.abs(c.fov - f) > 0.05) { c.fov += (f - c.fov) * (1 - Math.exp(-14 * dt)); c.updateProjectionMatrix(); }
  } else {
    // 被擊倒:鏡頭退到身後,看得到自己如何倒下
    // 變成貓時鏡頭轉到斜前方並靠近,看得到自己戴上頭套,也不會被抓人的貓擋住
    const kit = s.self.cat && p.alive, va = input.yaw + (kit ? Math.PI - 0.75 : 0), far = kit ? 2.5 : 3.6, k = cam.dead, bx = Math.sin(va), bz = Math.cos(va), ty = Math.max(-2, p.y); let ex = bx * far * k, ez = bz * far * k; const hy = 1.3 + (kit ? 0.3 : 1.7) * k, hh = sweepWorld(s.arena, p.x, Math.max(0, ty) + 1.3, p.z, ex, hy - 1.3, ez, 0.35, false); if (hh) { ex *= Math.max(0.15, hh.t - 0.08); ez *= Math.max(0.15, hh.t - 0.08); }
    c.position.set(p.x + ex, Math.max(0.6, ty + hy), p.z + ez); camPos.set(p.x, ty + (kit ? 0.62 : 0.4), p.z); c.lookAt(camPos);
  }
}

const pv = new THREE.Vector3();
/** 空投在畫面上的位置;看不到的貼到邊緣 */
function pins(f: Frame, me: PV): Parameters<typeof hud.drops>[0] {
  const c = stage.camera, W = innerWidth, H = innerHeight; c.updateMatrixWorld();
  return f.items.slice(0, 2).map((it) => {
    pv.set(it.x, it.y + 1.75 + stage.items.height(it.id), it.z).applyMatrix4(c.matrixWorldInverse); const front = pv.z < -0.1, sx = pv.x, sy = pv.y; pv.applyMatrix4(c.projectionMatrix);
    let x = pv.x, y = pv.y; const edge = !front || Math.abs(x) > 0.84 || Math.abs(y) > 0.74; if (edge) { const l = Math.hypot(sx, front ? sy : 0.0001) || 1, ux = sx / l, uy = front ? sy / l : 0, k = Math.min(0.6 / Math.max(1e-4, Math.abs(ux)), 0.5 / Math.max(1e-4, Math.abs(uy))); x = ux * k; y = uy * k; }
    return { id: it.id, k: it.k, x: (x * 0.5 + 0.5) * W, y: (-y * 0.5 + 0.5) * H, edge, rot: (Math.atan2(x, y) * 180) / Math.PI, dist: Math.hypot(it.x - me.x, it.z - me.z), air: it.air > 0 };
  });
}

/** 出局後觀戰:先跟擊倒自己的人,點畫面換人 */
function watch(dt: number, s: Session, next = false): void {
  const f = s.frame, l = living(f).filter((p) => p.alive); if (!l.length) return;
  if (!spec) { spec = new Director(s.arena); stage.tagThrough = true; const k = hud.killerId; watching = l.some((p) => p.id === k) ? k : l[0].id; if (!room) hud.after.append(h('button', { className: 'go', onclick: click(() => startSolo(settings.name || '玩家')) }, againLabel(settings.pick, soloRound)), h('button', { className: 'ghost', onclick: click(home) }, '主選單')); }
  if (next || !l.some((p) => p.id === watching)) { const i = l.findIndex((p) => p.id > watching); watching = l[i < 0 ? 0 : i].id; }
  if (spec.shot.a !== watching || spec.shot.kind !== 'chase') { spec.manual({ kind: 'chase', a: watching, b: -1 }); const n = h('b', null, f.players[watching].name); n.style.color = TEAM_CSS[watching]; hud.watch.textContent = ''; hud.watch.append('觀戰 ', n, l.length > 1 ? '  點畫面換人' : ''); }
  spec.update(dt, f); const c = stage.camera; c.position.copy(spec.pos); c.lookAt(spec.look); if (Math.abs(c.fov - spec.fov) > 0.05) { c.fov = spec.fov; c.updateProjectionMatrix(); }
}
hud.touch.addEventListener('pointerdown', () => { if (spec && session && playing) watch(0, session, true); });

// ---------- 主迴圈 ----------
let last = performance.now(), fpsT = 0, fpsN = 0, fps = 60, slowT = 0; const times: number[] = [];
function loop(now: number): void {
  requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; const dt = Math.min(0.1, raw); fpsT += raw; fpsN++; if (raw < 1) { times.push(raw * 1000); if (times.length > 3600) times.shift(); }
  if (fpsT > 0.5) { fps = Math.round(fpsN / fpsT); fpsT = 0; fpsN = 0; slowT = fps < 50 && !document.hidden ? slowT + 1 : 0; if (slowT >= 4) { stage.setScale(stage.scale - 0.12); slowT = 0; } }
  if (demo) {
    const none = { mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0 }; for (const e of demo.update(dt, none)) stage.onEvent(e, demo.frame); if (demo.results()) { demo = null; startDemo(); return; }
    const a = now * 0.00006 + 0.7, c = stage.camera; c.fov = 50; c.updateProjectionMatrix(); c.position.set(Math.sin(a) * 27, 11 + Math.sin(a * 1.7) * 2, Math.cos(a) * 23); const side = innerWidth <= innerHeight ? 0 : innerWidth >= 1000 && innerHeight >= 560 ? 7 : 5; c.lookAt(-Math.cos(a) * side, 0, Math.sin(a) * side); stage.render(dt, demo.frame, demo.bands, null); return;
  }
  const s = session; if (!s) return;
  if (paused && !room) { stage.render(0, s.frame, s.bands, null); return; }
  const me0 = s.frame.players[s.me]; const on = playing && !paused && s.rules !== 'bomb' && s.rules !== 'cat' ? input.assist(dt, me0, s.frame.players, s.arena) : -1;
  for (const e of s.update(dt, input.read())) onEvent(e, s);
  const f = s.frame, me = f.players[s.me];
  const tag = tagOf(f.bomb, f.cat);
  if (tag) { boom.update(dt, f, s.me); hud.inReach = playing && (s.self.bomb || s.self.cat) && s.self.stun <= 0 && f.players.some((q) => q.id !== s.me && q.alive && (f.cat || q.connected) && !tag.safe(q.id) && reach(s.arena, { x: me.x, y: me.y, z: me.z, yaw: input.yaw }, q) >= 0); }
  if (f.phase === 'countdown') { const n = Math.ceil(f.countdown); if (n !== lastCount && n > 0) { lastCount = n; hud.say(String(n), 'count', 1); sfx.play('tick', 0.6); } }
  if (f.phase === 'bell' && s.rules === 'timed') { const n = Math.ceil(f.time); if (n !== lastSec && n <= 5 && n > 0) sfx.play('tick', 0.7); lastSec = n; }
  placeCamera(dt, s); sfx.listener(stage.camera.position.x, 1.4, stage.camera.position.z, input.yaw);
  const charging = playing && me.alive && s.self.charging; sfx.tension(charging ? Math.max(0.02, s.self.charge) : 0); const full = charging && s.self.charge >= 1; if (full && !wasFull) { sfx.play('full', 0.5); navigator.vibrate?.(14); } wasFull = full;
  const fp = stage.hideId === s.me && playing; hud.root.classList.toggle('dead', !fp); hud.root.classList.toggle('spec', !!spec && playing); hud.root.classList.toggle('mirr', stage.mirror.amt > 0); stage.mirror.want = fp && settings.mirror && !!tag && chasedFrom(f, s.me, input.yaw, stage.mirror.amt > 0) >= 0;
  stage.render(dt, f, s.bands, fp ? { id: s.me, alive: me.alive, charging: s.self.charging, charge: s.self.charge, speed: Math.hypot(me.vx, me.vz), dodging: me.dodging, yaw: input.yaw, pitch: input.pitch, bell: f.phase === 'bell', ammo: s.self.ammo, bomb: tag ? (s.self.bomb || s.self.cat ? 'hold' : 'free') : undefined } : null);
  if (playing) hud.drops(fp ? pins(f, me) : []);
  if (playing) hud.update(dt, f, s, on, room ? room.ping : null, settings.fps ? `${fps} FPS${room && s instanceof NetSession ? '  ' + s.info(room.ping) : ''}` : '');
  if (!room && !soloResult && s.results()) { soloResult = true; const r = s.results()!; playing = false; input.enabled = false; setTimeout(() => { if (session === s) showResult(r); }, 1100); }
}

/** 進入全螢幕並鎖定橫向;iPhone Safari 不支援,改由「加入主畫面」取得全螢幕。 */
function goFull(tell = false): void {
  if (!isTouch) return; const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const lock = () => (screen_ as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => undefined);
  if (document.fullscreenElement) void lock(); else if (d.requestFullscreen) void d.requestFullscreen({ navigationUI: 'hide' }).then(lock, () => { if (tell) toast('這裡不能全螢幕,請改用 Chrome 開啟'); }); else d.webkitRequestFullscreen?.();
}
const screen_ = window.screen.orientation ?? {};
addEventListener('resize', () => stage.resize()); matchMedia('(orientation:portrait)').addEventListener('change', (e) => { input.reset(); if (e.matches && isTouch && playing && !room && !paused) pauseMenu(); }); addEventListener('orientationchange', () => setTimeout(() => stage.resize(), 200));
document.addEventListener('visibilitychange', () => { if (document.hidden) { sfx.suspend(); if (playing && !room && !paused) pauseMenu(); } else { sfx.unlock(); last = performance.now(); } });
document.addEventListener('gesturestart', (e) => e.preventDefault()); addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
sfx.volume = settings.sfx; sfx.musicVolume = settings.music;

/** 開發測試:網址加 ?dev=1 時,左上角出現「墨水」「煙霧」按鈕(鍵盤 I、K),單人直接觸發;連線時伺服器要設 DEV_TOOLS=1 才接受 */
if (new URLSearchParams(location.search).has('dev')) {
  const jam = (k: JamKind) => { if (session instanceof LocalSession) session.game.startJam(k, k === 'ink' ? session.me : -1); else room?.send({ t: 'dev', jam: k }); };
  ui.append(h('div', { className: 'dev' }, h('button', { onclick: () => jam('ink') }, '墨水'), h('button', { onclick: () => jam('fog') }, '煙霧'))); addEventListener('keydown', (e) => { if (e.code === 'KeyI') jam('ink'); if (e.code === 'KeyK') jam('fog'); });
}

/** 自動化測試與效能量測入口(唯讀用途) */
Object.assign(window, { __rf: { get session() { return session; }, get room() { return room; }, get state() { return state; }, get you() { return you; }, get playing() { return playing; }, input, stage, times, get fps() { return fps; } } });

const code = new URLSearchParams(location.search).get('room')?.toUpperCase();
home();
if (code && /^[A-Z0-9]{4}$/.test(code)) {
  history.replaceState(null, '', `/play?room=${code}`);
  let back_ = false; try { back_ = !!localStorage.getItem(`rf-token-${code}`); } catch { /* 無痕 */ }
  if (back_) enter(code); else joinMenu(code);
}
requestAnimationFrame(loop);
