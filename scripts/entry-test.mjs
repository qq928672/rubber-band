/** 從設定進大螢幕轉播:點按鈕、輸入代碼、開始轉播、離開房間、回首頁。需先啟動伺服器,BASE 可指定網址。 */
import { launch, phone, click, sleep } from './browser.mjs';
const BASE = process.env.BASE ?? 'http://localhost:8787', b = await launch(); let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log(c ? '  ✓' : '  ✗', t); };
const until = async (p, f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { try { if (await p.evaluate(f)) return true; } catch { /* 換頁中 */ } await sleep(100); } return false; };
const at = (p, path) => new URL(p.url()).pathname === path;
const press = async (p, t) => { const r = await p.evaluate((t) => { const e = [...document.querySelectorAll('button')].find((x) => (x.textContent === t || x.ariaLabel === t)), r = e?.getBoundingClientRect(); if (!r?.width) return null; const x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, top: e.contains(document.elementFromPoint(x, y)) }; }, t); ok(r?.top, `「${t}」看得到也點得到`); if (r) await (p.viewport().hasTouch ? p.touchscreen.tap(r.x, r.y) : p.mouse.click(r.x, r.y)); await sleep(900); };
try {
  const { code } = await (await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'solo' }) })).json();
  const ph = await phone(b, `${BASE}/play?room=${code}`, { dpr: 1 }); await ph.waitForSelector('input'); await ph.type('input', '玩家一'); await click(ph, '加入'); await sleep(900);
  const pc = await phone(b, BASE + '/', { w: 1280, h: 720, dpr: 1, touch: false }); await sleep(800); await press(pc, '設定'); await press(pc, '開啟'); ok(at(pc, '/spectate') && (await until(pc, () => document.activeElement?.classList.contains('code'))), '電腦:直接可以打代碼');
  await pc.keyboard.type(code.toLowerCase()); await sleep(900); await click(ph, '開始'); ok(await until(pc, () => window.__cast.session?.frame.phase === 'countdown' || window.__cast.session?.frame.phase === 'play', 9000), `輸入 ${code} 後開始轉播`);
  await pc.mouse.move(400, 300); await sleep(400); await press(pc, '離開房間'); ok(await until(pc, () => !!document.querySelector('.code')), '離開後回到輸入代碼'); await press(pc, '回首頁'); ok(at(pc, '/'), '電腦:回到首頁');
  const m = await phone(b, BASE + '/', { w: 667, h: 375, dpr: 1 }); await sleep(800); await press(m, '設定'); await press(m, '開啟'); ok(at(m, '/spectate'), '手機:進到轉播頁'); await press(m, '回首頁'); ok(at(m, '/'), '手機:回到首頁');
  await press(m, '單人練習'); await press(m, '開打'); await sleep(500); await m.touchscreen.tap(...(await m.evaluate(() => { const r = document.querySelector('.pause').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }))); await sleep(400); await press(m, '設定'); ok(await m.evaluate(() => !document.querySelector('.cast-row')), '對戰中的設定不顯示,避免誤觸離開');
  // 暱稱在選好模式後才問,填過會記住,沒填就由座位命名
  const n = await phone(b, BASE + '/', { w: 667, h: 375, dpr: 1 }), seat = () => n.evaluate(() => window.__rf.state?.seats[0]?.name), val = () => n.evaluate(() => document.querySelector('.name input')?.value); await sleep(800); ok(!(await n.$('input')), '首頁沒有暱稱欄');
  await press(n, '雙人對戰'); await press(n, '開房間'); await until(n, () => !!window.__rf.state?.seats[0]); ok((await seat()) === '玩家1', `沒填暱稱:${await seat()}`); await n.click('.back'); await sleep(400);
  await press(n, '四人混戰'); await n.type('input', '小明'); await n.keyboard.press('Enter'); await until(n, () => !!window.__rf.state?.seats[0]); ok((await seat()) === '小明', `填暱稱按 Enter 開房:${await seat()}`); await n.click('.back'); await sleep(400);
  for (const t of ['單人練習', '加入房間']) { await press(n, t); ok((await val()) === '小明', `${t}:記得暱稱`); await n.click('.back'); await sleep(300); }
  for (const p of [ph, pc, m, n]) ok(!p.errors.length, p.errors[0] ?? '沒有錯誤');
} catch (e) { bad++; console.log('  ✗', String(e)); } finally { await b.close(); console.log(bad ? `失敗 ${bad} 項` : '大螢幕入口測試全部通過'); process.exitCode = bad ? 1 : 0; }
