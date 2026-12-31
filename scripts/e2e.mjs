/**
 * 多瀏覽器完整對局:4 個互相隔離的手機環境 + 1 個大螢幕觀戰端,走真正的介面與連線。
 * 需先啟動伺服器(npm run lan),或以 BASE 指定網址。node scripts/e2e.mjs [ffa|duel]
 */
import { mkdirSync } from 'node:fs';
import { launch, phone, click, sleep, autopilot } from './browser.mjs';
const BASE = process.env.BASE ?? 'http://localhost:8787', mode = process.argv[2] ?? 'ffa', N = mode === 'duel' ? 2 : 4, OUT = 'tests/out'; mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) fail++; };
const b = await launch(), until = (p, f, what, ms = 12000, ...a) => p.waitForFunction(f, { timeout: ms, polling: 50 }, ...a).catch(() => { throw new Error('逾時:' + what); });
const has = (p, t) => until(p, (t) => [...document.querySelectorAll('button')].some((x) => (x.textContent === t || x.ariaLabel === t) && !x.disabled), `按鈕 ${t}`, 12000, t);
const pct = (l, q) => { const s = [...l].sort((x, y) => x - y); return s[Math.floor(s.length * q)] ?? 0; };
try {
  console.log(mode === 'duel' ? '雙人對戰' : '四人混戰');
  const host = await phone(b, `${BASE}/play`, { dpr: 1 }); await has(host, '四人混戰'); await click(host, mode === 'duel' ? '雙人對戰' : '四人混戰'); await host.type('input', '玩家一'); await click(host, '開房間'); await until(host, () => __rf.state?.code, '建房'); const code = await host.evaluate(() => __rf.state.code); ok(true, `由介面建立房間 ${code}`);
  const rest = await Promise.all(Array.from({ length: N - 1 }, async (_, i) => { const p = await phone(b, `${BASE}/play?room=${code}`, { dpr: 1 }); await has(p, '加入'); await p.type('input', `玩家${'二三四'[i]}`); await click(p, '加入'); await until(p, () => __rf.state?.code, '加入'); return p; }));
  const ps = [host, ...rest], tv = await phone(b, `${BASE}/spectate?room=${code}`, { w: 1280, h: 720, dpr: 1, touch: false }), all = [...ps, tv]; await until(tv, (n) => __cast.state?.seats.length === n, '觀戰', 12000, N);
  ok(await tv.evaluate((n) => __cast.state.seats.length === n && __cast.state.spectators === 1, N), '觀戰端不占名額'); await tv.screenshot({ path: `${OUT}/e-lobby.png` });
  for (const p of ps) await click(p, '準備'); await until(host, () => __rf.state.canStart, '全員準備'); await sleep(150); await click(host, '開始'); for (const p of ps) await until(p, () => __rf.session && __rf.playing, '開始'); await until(tv, () => __cast.session, '轉播開始'); ok(true, `${N} 名玩家與大螢幕同時進場`);

  // 真實多點觸控:左搖桿 + 右側視角 + 射擊鈕同時按住
  await until(host, () => __rf.session.frame.phase === 'play', '開打'); const cdp = await host.createCDPSession(), pt = (id, x, y) => ({ id, x, y }), t0 = await host.evaluate(() => { const f = document.querySelector('.fire').getBoundingClientRect(), m = __rf.session.frame.players[__rf.you]; return { fx: f.x + f.width / 2, fy: f.y + f.height / 2, x: m.x, z: m.z, yaw: __rf.input.yaw, w: innerWidth }; });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(1, 130, 280)] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(1, 130, 280), pt(2, t0.fx, t0.fy)] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(1, 130, 280), pt(2, t0.fx, t0.fy), pt(3, 560, 150)] });
  for (let i = 1; i <= 14; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(1, 130, 280 - Math.min(48, i * 8)), pt(2, t0.fx, t0.fy), pt(3, 560 - i * 6, 150)] }); await sleep(30); }
  const t1 = await host.evaluate(() => { const m = __rf.session.frame.players[__rf.you]; return { x: m.x, z: m.z, yaw: __rf.input.yaw, ch: __rf.session.self.charge, sy: scrollY, vs: visualViewport.scale, sel: String(getSelection()) }; }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  ok(Math.hypot(t1.x - t0.x, t1.z - t0.z) > 0.8 && Math.abs(t1.yaw - t0.yaw) > 0.1 && t1.ch > 0.3, `三指同時:移動 ${Math.hypot(t1.x - t0.x, t1.z - t0.z).toFixed(1)}、轉視角 ${Math.abs(t1.yaw - t0.yaw).toFixed(2)}、蓄力 ${t1.ch.toFixed(2)}`); ok(t1.sy === 0 && t1.vs === 1 && !t1.sel, '觸控不觸發捲動、縮放、選字');

  // 量測:轉播鏡頭是否進入物件
  await tv.evaluate(() => { const C = __cast; window.bad = []; window.tk = new Set(); const u = C.dir.constructor.prototype.update; C.dir.constructor.prototype.update = function (dt, f) { u.call(this, dt, f); tk.add(this.shot.kind); const p = this.pos; for (const c of this.arena.colliders) { if (p.y > c.h + 0.05 || p.y < c.y0 - 0.05) continue; const dx = p.x - c.x, dz = p.z - c.z, x = Math.abs(c.c * dx - c.s * dz), z = Math.abs(c.s * dx + c.c * dz); if (c.shape === 'cyl' ? Math.hypot(dx, dz) < c.hx : x < c.hx && z < c.hz) bad.push(`${this.shot.kind}:${c.prop}`); } }; });
  await tv.evaluate(() => { window.took = 0; window.dropped = 0; const o = __cast.stage.onEvent.bind(__cast.stage); __cast.stage.onEvent = (e, f) => { if (e.e === 'take') took++; if (e.e === 'drop') dropped++; o(e, f); }; });
  for (const p of ps) await autopilot(p); for (const p of ps) await p.evaluate(() => { __rf.times.length = 0; }); await tv.evaluate(() => { __cast.times.length = 0; });
  await sleep(1500); await tv.screenshot({ path: `${OUT}/e-tv1.png` });
  // 觀戰與玩家看到的狀態一致(同一個伺服器 tick)
  const last = (r) => { const l = (r === 'tv' ? __cast.session : __rf.session).buf.list; return l.slice(-60).map((s) => [s.tick, s.players.map((p) => `${p.hp},${p.kos},${p.damage}`).join('|')]); };
  const [ha, hb] = await Promise.all([host.evaluate(last, 'p'), tv.evaluate(last, 'tv')]), M = new Map(ha), same = hb.filter(([t]) => M.has(t)); ok(same.length > 10 && same.every(([t, v]) => M.get(t) === v), `玩家與大螢幕在相同時間點的血量、擊倒、傷害完全一致(${same.length} 個快照)`);
  // 斷線重連
  if (N > 2) { const q = ps[2]; await q.evaluate(() => { window.S0 = __rf.session; __rf.room.ws.close(); }); await until(q, () => __rf.room.ws?.readyState === 1 && S0 === __rf.session && performance.now() - __rf.room.lastMsg < 300, '重連', 8000); ok(true, '玩家斷線後自動重連,回到同一場、同一角色'); }
  let shot = 0; const T = Date.now(); while (Date.now() - T < 150000) { const s = await tv.evaluate(() => ({ ph: __cast.session.frame.phase, it: __cast.session.frame.items.some((i) => i.air > 0.8), st: __cast.state.status })); if (s.it && shot < 1) { shot++; await tv.screenshot({ path: `${OUT}/e-tv2.png` }); } if (s.ph === 'bell' && shot < 9) { shot = 9; await tv.screenshot({ path: `${OUT}/e-tv3.png` }); const w = await Promise.all(ps.map((p) => p.evaluate(() => !!document.querySelector('.hud.spec')))); const i = w.indexOf(true); if (i >= 0) await ps[i].screenshot({ path: `${OUT}/e-out.png` }); } if (s.st === 'result') break; await sleep(150); }
  const res = await host.evaluate(() => __rf.state.results); ok(!!res && res[0].rank === 1 && res.filter((r) => r.rank === 1).length === 1, `打到只剩一人才結束:${res?.map((r) => `${r.name} ${r.time}s`).join('、')}`);
  const rs = await Promise.all(all.map((p) => p.evaluate(() => JSON.stringify((window.__rf ?? window.__cast).state.results)))); ok(rs.every((r) => r === rs[0]), '所有裝置結算一致');
  const m = await tv.evaluate(() => ({ bad: [...new Set(bad)], n: bad.length, k: [...tk], cuts: __cast.shots, took, dropped, clips: __cast.rec.clips.length, times: __cast.times.slice() }));
  ok(m.n === 0, `轉播鏡頭沒有進入文具內部${m.n ? '(' + m.bad.join() + ` ${m.n} 格)` : ''}`); const gaps = m.cuts.slice(1).map((c, i) => c.t - m.cuts[i].t); ok(m.k.length >= 3 && Math.max(...gaps) < 6.5, `自動導播用到 ${m.k.join('、')},共切換 ${m.cuts.length} 次,鏡頭長度中位 ${pct(gaps, 0.5).toFixed(1)} 秒、最短 ${Math.min(...gaps).toFixed(1)}、最長 ${Math.max(...gaps).toFixed(1)} 秒`);
  ok(m.dropped > 0, `空投 ${m.dropped} 次、被吃到 ${m.took} 次`);
  if (m.clips) { await until(tv, () => __cast.replay, '精華回放', 9000); await sleep(1900); await tv.screenshot({ path: `${OUT}/e-replay.png` }); ok(await tv.evaluate(() => JSON.stringify(__cast.state.results)) === rs[0], `精華回放 ${m.clips} 段,播放中結算不變`); } await until(tv, () => !!document.querySelector('.c-result'), '轉播結算', 30000); await sleep(400); await tv.screenshot({ path: `${OUT}/e-result.png` }); await host.screenshot({ path: `${OUT}/e-hostresult.png` });
  for (const p of ps) await click(p, '再來一局'); await until(host, () => __rf.playing && __rf.session.frame.phase === 'countdown', '再來一局'); ok(true, '全員按再來一局,立即開新局');
  const st = await Promise.all(ps.map((p) => p.evaluate(() => ({ t: __rf.times.slice(), s: __rf.session.stats, ping: __rf.room.ping })))); console.log(`  量測(同一台電腦同時跑 ${N + 1} 個畫面):玩家每格中位 ${st.map((x) => pct(x.t, 0.5).toFixed(1)).join('/')} ms、大螢幕 ${pct(m.times, 0.5).toFixed(1)} ms;本機延遲 ${st.map((x) => x.ping.toFixed(0)).join('/')} ms`);
  const er = all.flatMap((p) => p.errors); ok(!er.length, `沒有主控台錯誤${er.length ? ':' + er.slice(0, 3).join(' / ') : ''}`);
} catch (e) { fail++; console.error('  ✗', e.message); }
await b.close(); console.log(fail ? `\n失敗 ${fail} 項` : '\n完整對局測試全部通過'); process.exit(fail ? 1 : 0);
