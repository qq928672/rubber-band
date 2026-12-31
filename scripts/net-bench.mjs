/**
 * 連線與伺服器負載量測:不開瀏覽器,用真實 WebSocket 客戶端打一局。
 * 用法:node scripts/net-bench.mjs <duel|ffa> [觀戰數] [秒數];BASE 指定伺服器,PIDCPU=1 時伺服器需以 --import 量測檔啟動。
 * 輸出:每秒快照數、快照到達間隔(抖動)、操作往返(送出操作到快照確認)、每人流量。
 */
const [, , mode = 'ffa', specs = '0', secs = '60'] = process.argv, BASE = process.env.BASE ?? 'http://localhost:8787', WS = BASE.replace('http', 'ws'), n = mode === 'duel' ? 2 : 4;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length * p)] : NaN; };
const { code } = await (await fetch(`${BASE}/api/rooms`, { method: 'POST', body: JSON.stringify({ mode, pick: process.env.PICK ?? 'survival', rules: process.env.PICK ?? 'survival' }) })).json();
class C {
  constructor(role, i) { Object.assign(this, { role, i, seq: 0, at: [], ack: [], ping: [], sent: new Map(), bytes: 0, msgs: 0, go: false, over: false }); this.ws = new WebSocket(`${WS}/api/rooms/${code}/ws`); this.ws.binaryType = 'arraybuffer'; this.ready = new Promise((r) => { this.ok = r; }); this.ws.onopen = () => this.json({ t: 'join', role, name: `測${i}`, token: '' }); this.ws.onmessage = (e) => this.on(e.data); }
  json(m) { this.ws.send(JSON.stringify(m)); }
  on(d) {
    this.msgs++; if (typeof d === 'string') { this.bytes += Buffer.byteLength(d); const m = JSON.parse(d); if (m.t === 'welcome') { this.ok(); } if (m.t === 'start') this.go = true; if (m.t === 'room' && m.room.status === 'result') this.over = true; if (m.t === 'pong') this.ping.push(performance.now() - m.c); return; }
    this.bytes += d.byteLength; const now = performance.now(); this.at.push(now); const v = new DataView(d), c = v.getUint8(14) & 127, o = 15 + c * 35; if (this.role === 'player' && process.env.ACK) { const s = v.getUint32(o + Number(process.env.ACK)); const t = this.sent.get(s); if (t) this.ack.push(now - t); }
  }
  input() { const b = new ArrayBuffer(7 + 22), v = new DataView(b); v.setUint8(0, 1); v.setUint8(1, 2); v.setUint8(2, 24); v.setFloat32(3, -1); for (let k = 0; k < 2; k++) { const o = 7 + k * 11, s = ++this.seq; v.setUint32(o, s); v.setInt8(o + 4, Math.sin(s / 50 + this.i) * 120); v.setInt8(o + 5, Math.cos(s / 70) * 120); v.setUint16(o + 6, ((s * 90 + this.i * 16000) % 65536)); v.setUint8(o + 10, process.env.QUIET ? 0 : s % 40 < 26 ? 1 : 0); this.sent.set(s, performance.now()); if (s > 400) this.sent.delete(s - 400); } this.ws.send(b); }
}
const ps = Array.from({ length: n }, (_, i) => new C('player', i)); for (const p of ps) await p.ready; const sp = Array.from({ length: +specs }, (_, i) => new C('spectator', 9 + i)); for (const p of sp) await p.ready;
ps.forEach((p) => p.json({ t: 'ready', v: true })); await wait(900); ps.forEach((p) => p.json({ t: 'start' })); await wait(1200); if (!ps[0].go) throw new Error('沒有開始'); const all = [...ps, ...sp], t0 = performance.now(); all.forEach((c) => { c.at = []; c.bytes = 0; c.msgs = 0; });
const iv = setInterval(() => ps.forEach((p) => p.input()), 33), pv = setInterval(() => ps.forEach((p) => p.json({ t: 'ping', c: performance.now() })), 1000);
while (performance.now() - t0 < +secs * 1000 && !ps[0].over) await wait(100); clearInterval(iv); clearInterval(pv); const T = (performance.now() - t0) / 1000, gaps = all.flatMap((c) => c.at.slice(1).map((t, i) => t - c.at[i])), sd = Math.sqrt(gaps.reduce((a, g) => a + (g - 33.3) ** 2, 0) / gaps.length), f = (x) => x.toFixed(1);
console.log(JSON.stringify({ 模式: mode, 觀戰: sp.length, 秒: +f(T), 每秒快照: +f(all[0].at.length / T), 間隔中位: +f(q(gaps, 0.5)), 間隔p99: +f(q(gaps, 0.99)), 間隔標準差: +f(sd), 往返中位: +f(q(ps.flatMap((p) => p.ping), 0.5)), 往返p95: +f(q(ps.flatMap((p) => p.ping), 0.95)), 每人KBs: +f(all[0].bytes / T / 1024), 每人訊息每秒: +f(all[0].msgs / T) })); all.forEach((c) => c.ws.close()); process.exit(0);
