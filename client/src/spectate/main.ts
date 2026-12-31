import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import '../style.css';
import './cast.css';
import { MODE_INFO, PICK_LABEL, RULES_LABEL, type MapId, type Mode, type Rules } from '../../../shared/config';
import type { RoomState } from '../../../shared/protocol';
import type { GameEvent } from '../../../shared/sim';
import { LocalSession, NetSession, type BandTracker, type Frame } from '../net/session';
import { RoomClient, createRoom, shareOrigin } from '../net/room';
import { LOGO, h, qrSvg } from '../ui';
import { sfx } from '../view/audio';
import { BombSound } from '../view/bombSound';
import { TEAM_CSS, type Quality } from '../view/palette';
import { Stage } from '../view/stage';
import { Director } from './director';
import { Overlay, resultBoard } from './overlay';
import { Recorder, Replay } from './replay';
import { Vector3 } from 'three';

const seen = new Vector3();

const q = new URLSearchParams(location.search), qual = q.get('quality');
const ui = document.getElementById('ui')!, stage = new Stage(document.getElementById('view') as HTMLCanvasElement, (qual === 'low' || qual === 'mid' ? qual : 'high') as Quality); stage.sfx = sfx; stage.seeGhost = true;
const boom = new BombSound(sfx), over = new Overlay(), screen = h('div', { className: 'c-screen' }), help = h('div', { className: 'c-keys', hidden: true }), sound = h('button', { className: 'c-sound', onclick: () => { sfx.unlock(); sfx.startMusic(); sound.hidden = true; } }, '開啟聲音');
/** 連線與效能資訊,按 P 開關 */
const info = h('div', { className: 'c-info', hidden: true });
const exit = h('button', { className: 'c-exit', hidden: true, onclick: () => { if (room) leave(); else location.href = '/'; } }, '離開房間');
ui.append(over.root, screen, help, sound, exit, info, h('div', { className: 'c-net' }));
let session: NetSession | null = null, demo: LocalSession | null = null, room: RoomClient | null = null, state: RoomState | null = null, dir: Director | null = null, replay: Replay | null = null, queue: Replay[] = [], live = false, hideUi = false, resultAt = 0; const rec = new Recorder();
const show = (...k: Node[]) => { screen.textContent = ''; screen.append(...k); screen.hidden = false; };
const net = (t: string) => { const n = ui.querySelector('.c-net')!; n.textContent = t; n.classList.toggle('on', !!t); };

function attract(): void { if (demo) return; demo = new LocalSession('', 'normal', true); stage.setArena(demo.arena, 4); stage.hook(demo.bands); stage.hideId = -1; stage.tagThrough = false; stage.tags = false; dir = new Director(demo.arena); }
/** 離開房間回到大螢幕首頁;只是停止轉播,不影響玩家對戰 */
function leave(): void {
  room?.close(); room = null; state = null; session = null; replay = null; queue = []; live = false; resultAt = 0; sfx.stopMusic(); document.body.style.cursor = ''; history.replaceState(null, '', '/spectate'); entry();
}
function entry(msg = ''): void {
  exit.hidden = false; exit.textContent = '回首頁';
  attract(); over.root.hidden = true; help.hidden = true; const i = h('input', { className: 'code', maxLength: 4, placeholder: 'ABCD', autocomplete: 'off', spellcheck: false, ariaLabel: '房間代碼', oninput: () => { i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (i.value.length === 4) enter(i.value); } }) as HTMLInputElement;
  const mk = (m: Mode) => h('button', { className: 'go', ariaLabel: `開${MODE_INFO[m].label}房間`, onclick: () => { sfx.unlock(); void createRoom(m).then(enter).catch(() => entry('連不上伺服器,請稍後再試。')); } }, MODE_INFO[m].label);
  show(h('section', { className: 'c-entry' }, h('div', { html: LOGO }), h('div', null, h('p', { className: msg ? 'warnmsg' : '' }, msg || '輸入房間代碼'), i, h('p', null, '或在這裡開房,大家掃描加入'), h('div', { className: 'acts' }, mk('ffa'), mk('duel'))))); i.focus();
}
function lobby(): void {
  const r = state!; live = false; replay = null; queue = []; attract(); over.root.hidden = true; help.hidden = true; const box = h('div', { className: 'c-qr' }), url = h('p', { className: 'url' }), n = MODE_INFO[r.mode].humans; void shareOrigin().then((o) => { const u = `${o}/play?room=${r.code}`; box.innerHTML = qrSvg(u); url.textContent = `${o.replace(/^https?:\/\//, '')}/play`; });
  const all = r.seats.length > 0 && r.seats.every((s) => s.ready);
  show(h('section', { className: 'c-lobby' }, h('div', null, box, h('div', { className: 'bigcode' }, r.code), url), h('div', null, h('div', { html: LOGO }), h('h2', null, MODE_INFO[r.mode].label), h('p', { className: 'note' }, `玩法 ${r.pick === 'random' || r.pick === 'each' ? PICK_LABEL[r.pick] : RULES_LABEL[r.pick]}`), h('ol', { className: 'seats' }, ...Array.from({ length: n }, (_, i) => { const s = r.seats.find((x) => x.slot === i), e = h('li', { className: s ? (s.ready ? 'ok' : '') : 'empty' }, h('i'), h('span', null, s?.name ?? '掃描加入'), h('em', null, s ? (!s.connected ? '斷線' : s.ready ? '準備好了' : '') : '')); e.style.setProperty('--c', TEAM_CSS[i]); return e; })), h('p', { className: 'note' }, r.canStart ? '全員就緒,等房主開始' : all ? '等待更多玩家' : r.mode === 'solo' ? (r.seats.length ? '在手機上按「開始」' : '用手機掃描加入') : '加入後按「準備」'))));
}
function enter(code: string): void {
  room?.close(); exit.hidden = false; exit.textContent = '離開房間'; history.replaceState(null, '', `/spectate?room=${code}`);
  room = new RoomClient(code, 'spectator', '', {
    welcome: (_y, r) => { state = r; if (r.status === 'lobby') lobby(); else if (r.status === 'result' && !session) finish(); }, room: (r) => { const was = state?.status; state = r; if (r.status === 'result' && was !== 'result') finish(); else if (r.status === 'lobby') lobby(); },
    start: (m, names, bots, rules, map) => { if (session && live && session.names.join() === names.join() && session.frame.phase !== 'over') return; begin(m, names, bots, rules, map); },
    // 觀戰端刻意多緩衝約 0.15 秒,換取更平滑的運鏡
    snap: (s) => { session?.onSnapshot(s, performance.now()); if (live) rec.snap(s); }, events: (k, ev) => { session?.onEvents(k, ev, performance.now()); if (live) rec.events(k, ev); },
    link: (l) => net(l === 'retry' ? '重新連線中' : ''), error: (_c, m) => { room = null; history.replaceState(null, '', '/spectate'); entry(m); },
  });
}
function begin(m: Mode, names: string[], bots: boolean[], rules: Rules, map: MapId): void { demo = null; replay = null; queue = []; session = new NetSession(m, names, bots, -1, null, 9, rules, map); live = true; rec.reset(); stage.setArena(session.arena, names.length, rules); stage.me = -1; stage.tags = true; stage.jam.cast = true; stage.hook(session.bands); stage.warm(); dir = new Director(session.arena); over.start(m, names, rules); over.root.hidden = hideUi; screen.hidden = true; if (hintLeft-- > 0) { keys(); help.hidden = hideUi; setTimeout(() => (help.hidden = true), 9000); } sfx.startMusic(); }
let hintLeft = 1;
const upNext = (r: RoomState) => (r.pick === 'random' ? '下一局隨機,' : r.pick === 'each' ? `下一局 ${RULES_LABEL[r.next!]},` : '');
/** 對戰結束:等畫面播到終點 → 精華回放 → 結算 */
function finish(): void { if (!session || !live) { if (state?.results && !session) { attract(); show(resultBoard(state.results, '等待下一局', state.rules)); } return; } live = false; resultAt = performance.now() + 1500; const s = session; queue = rec.clips.slice(0, 2).sort((a, b) => a.score - b.score).map((c) => new Replay(c, s.arena, s.names, s.bots)); }
function results(): void { dir?.manual({ kind: 'wide', a: -1, b: -1 }); over.root.hidden = true; help.hidden = true; sfx.stopMusic(); if (state?.results) show(resultBoard(state.results, state.mode === 'solo' ? '在手機上按「再來一局」' : `${upNext(state)}全員按「再來一局」立即開打`, state.rules)); }

function keys(): void { const n = session?.names.length ?? 4; help.textContent = ''; for (const [k, t] of [[n > 2 ? '1–4' : '1–2', '追蹤玩家'], ['V', '第一/第三人稱'], ['O', '全場'], ['A', '自動導播'], ['F', '全螢幕'], ['H', '隱藏介面'], ['P', '連線資訊']]) help.append(h('span', null, h('kbd', null, k), t)); }
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return; sfx.unlock(); const k = e.key.toLowerCase();
  if (k === 'f') { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => undefined); return; }
  if (k === 'h') { hideUi = !hideUi; over.root.hidden = hideUi || (!live && !replay); help.hidden = true; return; }
  if (k === 'p') { info.hidden = !info.hidden; return; }
  if (!dir || !live) return; const n = Number(k);
  if (n >= 1 && n <= (session?.names.length ?? 0)) dir.manual({ kind: dir.manualFpp ? 'fpp' : 'chase', a: n - 1, b: -1 });
  else if (k === 'v') { dir.manualFpp = dir.shot.kind !== 'fpp'; const a = dir.shot.a >= 0 ? dir.shot.a : 0; dir.manual({ kind: dir.manualFpp ? 'fpp' : 'chase', a, b: -1 }); } else if (k === 'o') dir.manual({ kind: 'wide', a: -1, b: -1 }); else if (k === 'a') dir.resume(); else return;
  keys(); help.hidden = hideUi; clearTimeout(helpT); helpT = window.setTimeout(() => (help.hidden = true), 4000);
});
let helpT = 0;
let cursorT = 0; addEventListener('pointermove', () => { document.body.style.cursor = ''; exit.classList.add('near'); clearTimeout(cursorT); cursorT = window.setTimeout(() => { exit.classList.remove('near'); if (live) document.body.style.cursor = 'none'; }, 2500); });
addEventListener('pointerdown', () => { sfx.unlock(); sound.hidden = true; }); addEventListener('resize', () => stage.resize());

const lastShot = new Float64Array(4).fill(-9);
function sound_(e: GameEvent, f: Frame): void {
  switch (e.e) { case 'shot': if (e.i) break; lastShot[e.o] = stage.time; if (dir?.shot.kind === 'fpp' && dir.shot.a === e.o) stage.hands.onShot(e.c); sfx.at('twang', e.p[0], e.p[1], e.p[2], 1.1, 0.15 + e.c * 0.75); break; case 'hit': sfx.at('hit', e.p[0], e.p[1], e.p[2], 1.3); break; case 'ko': sfx.at('ko', e.p[0], e.p[1], e.p[2], 1.5); break; case 'dodge': { const p = f.players[e.v]; sfx.at('dodge', p.x, 1, p.z, 0.8); break; } case 'evade': { const p = f.players[e.v]; sfx.at('evade', p.x, 1, p.z, 0.9); break; } case 'drop': sfx.play('drop', 0.5); break; case 'block': sfx.at('block', e.p[0], e.p[1], e.p[2], 1.2); break; case 'take': sfx.at(e.o >= 0 ? 'swap' : e.g === 'stuck' ? 'bad' : 'item', e.p[0], e.p[1], e.p[2], 1); break; case 'fall': { const p = f.players[e.v]; sfx.at('fall', p.x, 0, p.z, 1.2); break; } case 'phase': if (e.s === 'play') sfx.play('go', 0.6); if (e.s === 'over' || (e.s === 'bell' && session?.rules === 'timed')) sfx.bell(); if (e.s === 'bell') sfx.setIntense(true); break; }
}
function draw(dt: number, simDt: number, f: Frame, bands: BandTracker, d: Director): void {
  const c = stage.camera, sh = d.shot, p = f.players[sh.a], fp = sh.kind === 'fpp' && p && p.alive && !p.falling; stage.hideId = fp ? sh.a : -1; c.up.set(0, 1, 0); c.position.copy(d.pos); c.lookAt(d.look); if (Math.abs(c.fov - d.fov) > 0.02) { c.fov = d.fov; c.updateProjectionMatrix(); }
  const yaw = Math.atan2(-(d.look.x - d.pos.x), -(d.look.z - d.pos.z)); sfx.listener(d.pos.x * 0.6 + d.look.x * 0.4, Math.min(d.pos.y, 6), d.pos.z * 0.6 + d.look.z * 0.4, yaw); void dt;
  stage.render(simDt, f, bands, fp ? { id: sh.a, alive: p.alive, charging: p.charging, charge: p.charge, speed: Math.hypot(p.vx, p.vz), dodging: p.dodging, yaw: p.yaw, pitch: p.pitch, bell: f.phase === 'bell', ammo: p.ammo, bomb: f.bomb ? (f.bomb.holder === sh.a ? 'hold' : 'free') : f.cat ? (f.cat.cats[sh.a] ? 'hold' : 'free') : undefined } : null);
}
let last = performance.now(), fN = 0, fT = 0, fps = 60, slow = 0, cutsSeen = 0; const times: number[] = [], shots: { t: number; kind: string; a: number; b: number }[] = [];
function loop(now: number): void {
  requestAnimationFrame(loop); const raw = (now - last) / 1000, dt = Math.min(0.1, raw); last = now; times.push(raw * 1000); if (times.length > 3600) times.shift(); fN++; fT += raw; if (fT > 0.5) { fps = Math.round(fN / fT); fN = 0; fT = 0; if (!info.hidden) info.textContent = `${fps} FPS${session && room ? '  ' + session.info(room.ping) : ''}`; slow = fps < 45 && !document.hidden ? slow + 1 : 0; if (slow >= 4) { stage.setScale(stage.scale - 0.12); slow = 0; } }
  if (!dir) return;
  if (demo) { for (const e of demo.update(dt, { mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0 })) { stage.onEvent(e, demo.frame); dir.onEvent(e, demo.frame); } if (demo.results()) { demo = null; attract(); return; } dir.shot = { kind: 'wide', a: -1, b: -1 }; dir.auto = false; dir.update(dt, demo.frame); draw(dt, dt, demo.frame, demo.bands, dir); return; }
  if (!session) return;
  if (replay) {
    const r = replay.update(dt); for (const e of r.ev) { stage.onEvent(e, replay.frame); sound_(e, replay.frame); }
    const near = replay.t > replay.clip.at - 24, k = near ? 'ko' : 'duel'; if (dir.shot.kind !== k) { if (near) dir.onEvent({ e: 'ko', v: replay.clip.victim, k: replay.clip.killer, pts: 1, fall: false, st: 0, b: 0, c: 0, p: [replay.frame.players[replay.clip.victim].x, 0, replay.frame.players[replay.clip.victim].z], d: [0, 1] }, replay.frame); dir.manual({ kind: k, a: replay.clip.killer, b: replay.clip.victim }); }
    dir.update(dt, replay.frame); draw(dt, r.dt, replay.frame, replay.bands, dir); over.update(dt, replay.frame, k, replay.clip.killer, replay.clip.victim, true, `精彩回放 ${replay.clip.label}`); if (replay.done) { replay = null; if (!queue.length) { over.flash(); results(); } resultAt = now; } return;
  }
  for (const e of session.update(dt, { mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0 })) { stage.onEvent(e, session.frame); dir.onEvent(e, session.frame); over.onEvent(e); sound_(e, session.frame); boom.onEvent(e, session.frame, -1); }
  if (session.frame.cat && live) boom.update(dt, session.frame, -1);
  if (session.frame.bomb && live) { boom.update(dt, session.frame, -1); const hp = session.frame.players[session.frame.bomb.holder]; if (hp) { seen.set(hp.x, hp.y + 2.4, hp.z).project(stage.camera); over.inView(seen.z < 1 && Math.abs(seen.x) < 0.95 && seen.y < 0.88 && seen.y > -0.9); } }
  dir.update(dt, session.frame); if (dir.cuts !== cutsSeen) { cutsSeen = dir.cuts; over.flash(); shots.push({ t: session.frame.tick / 60, ...dir.shot }); }
  draw(dt, dt, session.frame, session.bands, dir); if (live || !queue.length || now < resultAt) over.update(dt, session.frame, dir.shot.kind, dir.shot.a, dir.shot.b, dir.auto, null);
  if (!live && resultAt && now > resultAt) { if (queue.length) { replay = queue.shift()!; dir = new Director(session.arena); dir.manual({ kind: 'duel', a: replay.clip.killer, b: replay.clip.victim }); dir.cut = true; stage.setArena(session.arena, session.names.length, session.rules); stage.hook(replay.bands); over.root.hidden = hideUi; over.flash(); } else if (screen.hidden) results(); }
}
Object.assign(window, { __cast: { get session() { return session; }, get dir() { return dir; }, get state() { return state; }, get replay() { return replay; }, get room() { return room; }, rec, stage, times, shots, get fps() { return fps; } } });
const code = q.get('room')?.toUpperCase(); if (code && /^[A-Z0-9]{4}$/.test(code)) { attract(); enter(code); } else entry();
requestAnimationFrame(loop);
