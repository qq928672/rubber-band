/** 觸控可靠度:用瀏覽器真正的多指觸控,模擬系統手勢吃掉「放開」訊號。需先啟動伺服器,BASE 可指定網址。 */
import { launch, phone, click, sleep } from './browser.mjs';
const BASE = process.env.BASE ?? 'http://localhost:8787', b = await launch(); let bad = 0; const ok = (c, t) => { if (!c) bad++; console.log(c ? '  ✓' : '  ✗', t); };
try {
  const p = await phone(b, BASE + '/play', { w: 760, h: 350 }); await sleep(1200);
  // 可切換的攔截器:開啟時,遊戲收不到任何放開或取消訊號
  await p.evaluate(() => { window.__eat = false; for (const e of ['pointerup', 'pointercancel', 'lostpointercapture', 'touchend', 'touchcancel']) window.addEventListener(e, (x) => { if (window.__eat) x.stopImmediatePropagation(); }, true); });
  await click(p, '單人練習'); await sleep(300); await click(p, '開打'); await sleep(4300);
  const c = await p.createCDPSession(), T = new Map(), send = (type) => c.send('Input.dispatchTouchEvent', { type, touchPoints: [...T].map(([id, [x, y]]) => ({ id, x, y })) });
  const down = async (id, x, y) => { T.set(id, [x, y]); await send('touchStart'); await sleep(40); }, move = async (id, x, y) => { T.set(id, [x, y]); await send('touchMove'); await sleep(40); }, up = async (id) => { const [x, y] = T.get(id); T.delete(id); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id, x, y }] }); await sleep(60); }; // touchEnd 列的是「離開」的手指
  const eat = (v) => p.evaluate((v) => { window.__eat = v; }, v), rd = () => p.evaluate(() => { const r = __rf.input.read(), k = document.querySelector('.fire'); return { mx: r.mx, mz: r.mz, fire: !!(r.btn & 1), yaw: r.yaw, on: k.classList.contains('on') }; }), box = (q) => p.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, q);
  const [fx, fy] = await box('.fire');
  await down(1, 120, 240); await move(1, 120, 180); let r = await rd(); ok(r.mz > 0.9, '搖桿往前'); await up(1); r = await rd(); ok(r.mz === 0, '放開後停下');
  await down(1, 120, 240); await move(1, 120, 180); await eat(true); await up(1); await eat(false); r = await rd(); console.log(`    漏掉放開訊號後 mz=${r.mz.toFixed(2)}`);
  await down(2, 120, 240); await move(2, 120, 310); r = await rd(); ok(r.mz < -0.9, `漏掉放開後,重新按搖桿立刻有反應(mz=${r.mz.toFixed(2)})`); await up(2); r = await rd(); ok(r.mz === 0 && r.mx === 0, '再放開就停下,不會一直走');
  await down(1, fx, fy); await eat(true); await up(1); await eat(false); await down(2, 120, 240); r = await rd(); ok(!r.fire && !r.on, '射擊鈕漏掉放開,碰一下別處就會放開'); await up(2);
  // 正常三指操作不能被誤清
  await down(1, 120, 240); await move(1, 120, 180); await down(2, fx, fy); await down(3, 480, 120); const y0 = (await rd()).yaw; for (let i = 1; i <= 5; i++) await move(3, 480 + i * 45, 120); r = await rd(); ok(r.mz > 0.9 && r.fire && Math.abs(r.yaw - y0) > 0.3, '三指同時:移動、蓄力、快速轉視角都保留');
  await up(3); r = await rd(); ok(r.mz > 0.9 && r.fire, '放開一指,其他兩指不受影響'); await down(4, 200, 120); r = await rd(); ok(r.mz > 0.9, '手掌碰到左側不會搶走搖桿'); await up(4); r = await rd(); ok(r.mz > 0.9 && r.fire, '手掌離開後仍可移動'); await up(2); await up(1); r = await rd(); ok(r.mz === 0 && !r.fire, '全部放開後靜止');
  // 跳通知等造成畫面短暫失去焦點:停下,但手指還按著就要能接著操作
  const blur = () => p.evaluate(() => { window.dispatchEvent(new Event('blur')); });
  await down(1, 120, 240); await move(1, 120, 180); await down(2, fx, fy); await blur(); r = await rd(); ok(r.mz === 0 && !r.fire, '失去焦點時先停下'); await move(1, 121, 181); r = await rd(); ok(r.mz > 0.9 && !r.fire, `手指沒放開,接著拖就恢復移動,不會誤射(mz=${r.mz.toFixed(2)})`);
  const y1 = (await rd()).yaw; await move(2, fx - 40, fy); await move(2, fx - 80, fy); r = await rd(); ok(Math.abs(r.yaw - y1) > 0.1 && !r.fire, '另一根手指接著可以轉視角'); await up(2); await up(1); r = await rd(); ok(r.mz === 0, '放開後停下');
  await down(1, 120, 240); await move(1, 120, 180); await blur(); await up(1); await down(2, 480, 120); await move(2, 500, 120); r = await rd(); ok(r.mz === 0 && r.mx === 0, '失去焦點後放開,不會自己走'); await up(2);
} finally { await b.close(); console.log(bad ? `失敗 ${bad} 項` : '觸控測試全部通過'); process.exitCode = bad ? 1 : 0; }
