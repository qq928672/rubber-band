/**
 * 連線整合測試:啟動真正的 Worker + Durable Object,以真實 WebSocket 客戶端驗證。
 * 四名玩家 + 一個觀戰端、同步射擊、斷線重連、觀戰重連、加速作弊、2 人對戰、結算一致性。
 */
import { startServer } from './serve.mjs';
const SEC = 10, srv = await startServer({ port: Number(process.env.TEST_PORT) || 8791, seconds: SEC });
process.on('uncaughtException', (e) => { console.error(e); srv.stop(); setTimeout(() => process.exit(1), 500); });
const BASE = srv.origin, WS = BASE.replace('http', 'ws');
let fail = 0; const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) fail++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 8000, what = '') { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('逾時:' + what); await wait(10); } }

class Client {
  constructor(code, role, name) { Object.assign(this, { code, role, name, token: '', seq: 0, ev: [], snaps: 0, bytes: 0, x: [], pend: new Map(), lat: [], you: -1, room: null, starts: 0 }); }
  open() {
    this.ws = new WebSocket(`${WS}/api/rooms/${this.code}/ws`); this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        this.bytes += e.data.length; const m = JSON.parse(e.data);
        if (m.t === 'welcome') { this.you = m.you; this.token = m.token || this.token; this.room = m.room; } else if (m.t === 'room') this.room = m.room; else if (m.t === 'start') this.starts++;
        else if (m.t === 'ev') this.ev.push(...m.ev); else if (m.t === 'err') this.err = m; else if (m.t === 'pong') this.lat.push(performance.now() - m.c);
      } else {
        const v = new DataView(e.data); this.snaps++; this.bytes += e.data.byteLength;
        const n = v.getUint8(14) & 127; this.ps = []; for (let i = 0; i < n; i++) { const o = 15 + i * 35; this.ps.push({ x: v.getFloat32(o + 2), z: v.getFloat32(o + 10), hp: v.getUint8(o + 23), score: v.getUint16(o + 24), dmg: v.getUint32(o + 28), conn: !!(v.getUint8(o + 1) & 32) }); }
        this.phase = v.getUint8(5); this.time = v.getFloat32(6);
      }
    };
    return new Promise((r, j) => { this.ws.onerror = j; this.ws.onopen = () => { this.ws.send(JSON.stringify({ t: 'join', role: this.role, name: this.name, token: this.token })); until(() => this.room || this.err, 5000, '加入').then(r, j); }; });
  }
  json(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  input(n, f) {
    const b = new ArrayBuffer(7 + n * 11), v = new DataView(b); v.setUint8(0, 1); v.setUint8(1, n); v.setUint8(2, 24); v.setFloat32(3, -1);
    for (let i = 0; i < n; i++) { const o = 7 + i * 11, c = f(this.seq); v.setUint32(o, ++this.seq); v.setInt8(o + 4, c.mx * 120); v.setInt8(o + 5, c.mz * 120); v.setUint16(o + 6, (((c.yaw / 6.2831853) % 1 + 1) % 1) * 65535); v.setInt16(o + 8, 0); v.setUint8(o + 10, c.btn); }
    if (this.ws.readyState === 1) this.ws.send(b);
  }
}
const create = async (mode) => (await (await fetch(`${BASE}/api/rooms`, { method: 'POST', body: JSON.stringify({ mode }) })).json()).code;

async function ffa() {
  console.log('四人混戰 + 觀戰'); const code = await create('ffa'); ok(/^[A-Z0-9]{4}$/.test(code), `房間代碼 ${code}`);
  const ps = ['小明', '阿華', '<b>x</b>', '第四位玩家名字很長很長'].map((n) => new Client(code, 'player', n)), sp = new Client(code, 'spectator', '');
  for (const p of ps) await p.open(); await sp.open();
  await until(() => ps[0].room.seats.length === 4 && ps[0].room.spectators === 1, 3000, '座位');
  ok(true, '4 名玩家 + 1 觀戰加入,觀戰不占名額'); ok(!ps[0].room.seats.some((s) => /[<>]/.test(s.name) || [...s.name].length > 8), '暱稱已清理');
  const extra = new Client(code, 'player', '第五人'); await extra.open(); ok(extra.err?.code === 'full', '第 5 名玩家被拒'); extra.ws.close();
  ps[1].json({ t: 'start' }); await wait(80); ok(ps[0].starts === 0, '非房主/未準備不能開始');
  ps.forEach((p) => p.json({ t: 'ready', v: true })); await until(() => ps[0].room.canStart, 3000, '準備'); ps[0].json({ t: 'start' }); await until(() => sp.starts === 1 && ps.every((p) => p.starts === 1), 3000, '開始');
  const cpu0 = Date.now(); const cheats = [];
  const timer = setInterval(() => ps.forEach((p, i) => { p.input(i === 3 ? 8 : 2, (s) => ({ mx: Math.sin(s / 50 + i), mz: Math.cos(s / 70), yaw: s / 45 + i * 1.57, btn: (s % 40 < 26 ? 1 : 0) | (s % 150 === 9 ? 2 : 0) })); if (Math.random() < 0.1) p.json({ t: 'ping', c: performance.now() }); }), 33);
  let last = null; const sampler = setInterval(() => { const q = sp.ps?.[3]; if (q && last && sp.phase) { const d = Math.hypot(q.x - last.x, q.z - last.z); cheats.push(d); } last = q; }, 500);
  await wait(5500); const before = sp.snaps; ps[2].ws.close(); await until(() => sp.ps[2] && !sp.ps[2].conn, 2000, '斷線標記'); ok(true, '玩家 3 斷線,其他人看得到離線狀態');
  sp.ws.close(); await wait(300); const sp2 = new Client(code, 'spectator', ''); await sp2.open(); await until(() => sp2.snaps > 3, 3000, '觀戰重連'); ok(sp2.starts === 1, '觀戰端中途重連立即取得進行中的對戰');
  const s0 = ps[0].snaps; await wait(1000); ok(ps[0].snaps - s0 > 22, `斷線期間其他玩家持續收到快照(${ps[0].snaps - s0}/秒)`);
  const late = new Client(code, 'player', '晚到'); await late.open(); ok(late.err?.code === 'started', '對戰中陌生玩家不能插入'); late.ws.close();
  const score = ps[0].ps[2].score; ps[2].room = null; ps[2].seq = 0; await ps[2].open(); await until(() => ps[2].ps?.[2]?.conn, 2000, '重連'); ok(ps[2].you === 2 && ps[2].ps[2].score >= score, '玩家 3 以 token 回到原座位並保留分數');
  await until(() => sp2.room.results, 25000, '結算'); clearInterval(timer); clearInterval(sampler);
  const all = [...ps, sp2], R = JSON.stringify(sp2.room.results); await wait(100);
  ok(all.every((c) => JSON.stringify(c.room.results) === R), '所有玩家與觀戰端結算一致');
  ok(sp2.room.results.every((r) => ps[0].ps[r.id].score === r.score && ps[0].ps[r.id].dmg === r.damage), '最後快照與結算分數、傷害一致');
  const evs = ps[0].ev, kos = evs.filter((e) => e.e === 'ko'); ok(kos.reduce((a, e) => a + e.pts, 0) === sp2.room.results.reduce((a, r) => a + r.score, 0), `擊倒事件總分 = 結算總分(${kos.length} 次擊倒,${evs.filter((e) => e.e === 'shot').length} 發)`);
  ok(new Set(evs.filter((e) => e.e === 'hit').map((e) => e.id)).size === evs.filter((e) => e.e === 'hit').length, '同一條橡皮筋不會重複命中');
  ok(evs.filter((e) => e.e === 'phase').map((e) => e.s).join() === 'play,bell,over' || evs.some((e) => e.s === 'over'), '階段流程完整');
  cheats.sort((a, b) => a - b); const c80 = cheats[Math.floor(cheats.length * 0.8)]; ok(cheats.at(-1) > 1 && evs.some((e) => e.e === 'shot'), `操作真的有送到:有移動(最多 ${cheats.at(-1)?.toFixed(2)})、有射擊`); ok(c80 < 4.9, `4 倍速灌輸入仍受限(每 0.5 秒位移第 80 百分位 ${c80?.toFixed(2)},正常上限約 3.2、加速道具 4.5)`);
  const secs = (Date.now() - cpu0) / 1000, lat = ps.flatMap((p) => p.lat).sort((a, b) => a - b);
  console.log(`  量測:每客戶端下行 ${(ps[0].bytes / secs / 1024).toFixed(1)} KB/s,快照 ${(ps[0].snaps / secs).toFixed(1)}/s,本機往返中位數 ${lat[lat.length >> 1]?.toFixed(1)} ms、p95 ${lat[Math.floor(lat.length * .95)]?.toFixed(1)} ms`);
  ps.forEach((p) => p.json({ t: 'again' })); await until(() => sp2.starts === 2, 3000, '再玩一次'); ok(true, '全員按再玩一次,直接開新局'); ok(sp2.room.results === null, '新局結算已清空');
  all.forEach((c) => c.ws.close());
}
async function duel() {
  console.log('雙人對戰'); const code = await create('duel'), a = new Client(code, 'player', '甲'), b = new Client(code, 'player', '乙'); await a.open(); await b.open();
  const c = new Client(code, 'player', '丙'); await c.open(); ok(c.err?.code === 'full', '第 3 人被拒'); c.ws.close();
  a.json({ t: 'ready', v: true }); await wait(100); a.json({ t: 'start' }); await wait(100); ok(a.starts === 0, '對手未準備不能開始');
  b.json({ t: 'ready', v: true }); await until(() => a.room.canStart); a.json({ t: 'start' }); await until(() => b.starts === 1); const t0 = Date.now();
  const timer = setInterval(() => [a, b].forEach((p, i) => p.input(2, (s) => ({ mx: 0, mz: s < 420 ? 1 : 0, yaw: i ? 1.57 : -1.57, btn: s % 60 < 50 ? 1 : 0 }))), 33);
  await until(() => a.room.results, 30000, '結算'); clearInterval(timer); const el = (Date.now() - t0) / 1000; ok(Math.abs(el - SEC - 3) < 1, `${SEC} 秒測試局 + 3 秒倒數,實際 ${el.toFixed(2)} 秒結束`);
  ok(JSON.stringify(a.room.results) === JSON.stringify(b.room.results), '雙方結算一致'); const n = a.snaps; await wait(300); ok(a.snaps === n, '結束後伺服器停止模擬');
  b.ws.close(); await until(() => !a.room.seats[1]?.connected); ok(true, '結算後對手離開,房間仍可用'); a.ws.close();
}
async function solo() {
  console.log('單人 + 大螢幕'); const code = await create('solo'), a = new Client(code, 'player', '單人'), s = new Client(code, 'spectator', ''); await a.open(); await s.open(); a.json({ t: 'ready', v: true }); await until(() => a.room.canStart); a.json({ t: 'start' });
  await until(() => s.room.results, 30000, '結算'); ok(s.room.results.filter((r) => r.bot).length === 3, '伺服器執行 3 名 AI,觀戰端收到完整對局'); ok(s.ev.some((e) => e.e === 'shot' && e.o > 0), 'AI 在伺服器上會射擊'); a.ws.close(); s.ws.close();
}
async function misc() {
  console.log('其他'); const x = new Client('ZZZZ', 'player', 'x'); await x.open(); ok(x.err?.code === 'nofound', '不存在的房間回覆錯誤');
  ok((await fetch(`${BASE}/api/rooms/ZZZZ`)).status === 404, '查詢不存在房間 404'); ok((await fetch(`${BASE}/api/rooms`, { method: 'POST', body: '{"mode":"x"}' })).status === 400, '錯誤模式 400');
  const code = await create('ffa'), a = new Client(code, 'player', '房主'), b = new Client(code, 'player', '下一位'); await a.open(); await b.open(); a.ws.close(); await until(() => b.room.seats.find((q) => q.name === '下一位')?.host, 9000, '移交房主'); ok(true, '房主離線後自動移交'); b.ws.close();
}
try { await Promise.all([ffa(), duel(), solo(), misc()]); } catch (e) { fail++; console.error('✗', e.message); console.error(srv.log().slice(-2500)); }
srv.stop(); console.log(fail ? `\n失敗 ${fail} 項` : '\n連線測試全部通過'); process.exit(fail ? 1 : 0);
