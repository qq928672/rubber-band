/** 再來一局:在有網路延遲(預設單程 100ms,接近 Render)下連打三局,每局都要能正常移動與射擊。需先以短局啟動伺服器,BASE 可指定網址。 */
import { launch, phone, click, sleep } from './browser.mjs';
const BASE = process.env.BASE ?? 'http://localhost:8787', LAG = Number(process.env.LAG ?? 100), b = await launch(); let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log(c ? '  ✓' : '  ✗', t); };
const lag = (ms) => { const S = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { setTimeout(() => { try { S.call(this, d); } catch { /* 已關閉 */ } }, ms); }; };
const until = async (p, f, ms) => { for (let t = 0; t < ms; t += 100) { if (await p.evaluate(f)) return true; await sleep(100); } return false; };
const tap = async (p, t) => { for (let i = 0; ; i++) try { return await click(p, t); } catch (e) { if (i > 40) throw new Error(`${t}|${await p.evaluate(() => document.body.innerText.slice(0, 200))}`); await sleep(150); } };
const seat = async (code, name) => { const p = await phone(b, 'about:blank', { w: 760, h: 350, dpr: 1 }); await p.evaluateOnNewDocument(lag, LAG); await p.goto(`${BASE}/play?room=${code}`); await p.waitForSelector('input'); await p.type('input', name); await tap(p, '加入'); return p; };
/** 伺服器確認過的位移:側走 0.9 秒 */
const walk = (p) => p.evaluate(async () => { // 側走,正前方可能有文具
  const R = window.__rf, I = R.input, rd = I.read.bind(I), s = R.session, me = () => s.buf.list?.at(-1)?.players[s.me] ?? s.last.players[s.me]; const a = { ...me() }, sh = s.last.self?.seq ?? 0; let far = 0;
  I.read = () => ({ ...rd(), mx: window.__rf.session.me ? -1 : 1 }); for (let i = 0; i < 9; i++) { await new Promise((r) => setTimeout(r, 100)); const q = me(); far = Math.max(far, Math.hypot(q.x - a.x, q.z - a.z)); } I.read = rd; return { far, mySeq: s.constructor.last, server: s.last.self?.seq ?? 0, was: sh };
});
const run = async (mode, n) => {
  console.log(mode === 'solo' ? '單人 + 大螢幕房間' : '雙人房間'); const { code } = await (await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }) })).json(), ps = []; for (let i = 0; i < n; i++) ps.push(await seat(code, `玩家${i + 1}`));
  if (n > 1) for (const p of ps) await tap(p, '準備'); await tap(ps[0], '開始');
  for (let g = 1; g <= 3; g++) {
    for (const p of ps) if (!(await until(p, () => window.__rf.playing && ['play', 'bell'].includes(window.__rf.session?.last?.phase), 9000))) { ok(false, `第 ${g} 局沒有開始`); return; }
    const w = await Promise.all(ps.map(walk)); w.forEach((r, i) => ok(r.far > 1.5, `第 ${g} 局 玩家${i + 1} 走了 ${r.far.toFixed(1)} 公尺(送出 ${r.mySeq} / 伺服器收到 ${r.server})`));
    if (g < 3) { for (const p of ps) if (!(await until(p, () => [...document.querySelectorAll('button')].some((x) => x.textContent === '再來一局' && x.offsetParent && document.querySelector('.result')), 16000))) { ok(false, '沒有出現結算'); return; } await sleep(1200); await Promise.all(ps.map((p) => click(p, '再來一局'))); await sleep(500); }
  }
};
/** 離線單人練習:出局後與結算畫面的「再來一局」都用真正的手指點擊 */
const offline = async () => {
  const p = await phone(b, BASE + '/play', { w: 760, h: 350, dpr: 1 }), pos = () => p.evaluate(() => { const q = window.__rf.session.game.players[0]; return [q.x, q.z, q.alive]; });
  const press = async (t) => { for (let i = 0; i < 80; i++) { const r = await p.evaluate((t) => { const e = [...document.querySelectorAll('button')].find((x) => (x.textContent === t || x.ariaLabel === t) && x.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, t); if (r) { await p.touchscreen.tap(...r); return; } await sleep(100); } throw new Error('點不到 ' + t); };
  const go = async (t) => { if (!(await until(p, () => window.__rf.playing && window.__rf.session.game?.phase === 'play', 8000))) { ok(false, t + ':沒有開始'); return; } const a = await pos(), f = await p.touchscreen.touchStart(120, 240); await f.move(170, 240); await sleep(800); const q = await pos(); await f.end(); const d = Math.hypot(q[0] - a[0], q[1] - a[1]); ok(d > 1.5, `離線單人 ${t}:搖桿走了 ${d.toFixed(1)} 公尺`); };
  await press('單人練習'); await sleep(300); await press('開打'); await go('第一局');
  await p.evaluate(() => window.__rf.session.game.forfeit(0)); await sleep(2500); await press('再來一局'); await go('出局後再來一局');
  await p.evaluate(() => { const g = window.__rf.session.game; for (const i of [1, 2, 3]) g.forfeit(i); }); await until(p, () => !!document.querySelector('.result')?.getClientRects().length, 8000); await press('再來一局'); await go('結算後再來一局'); if (p.errors.length) ok(false, p.errors[0]);
};
try { await Promise.all([run('solo', 1), run('duel', 2), offline()]); } catch (e) { bad++; console.log('  ✗', String(e)); } finally { await b.close(); console.log(bad ? `失敗 ${bad} 項` : '再來一局測試全部通過'); process.exitCode = bad ? 1 : 0; }
