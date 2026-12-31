/**
 * Node 版伺服器(Render 等一般主機):靜態檔、API 與 WebSocket 同一個連接埠。
 * 房間存在記憶體,適合單一執行個體;服務重啟後房間會消失。
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { CORS, ROOM_PATH, newCode, parseMap, parseMode, parsePick } from '../api';
import { RoomCore, type Sock } from '../roomCore';

const PORT = Number(process.env.PORT) || 8787, HOST = process.env.HOST || '0.0.0.0', DIST = resolve(process.env.DIST || 'dist');
const TEST = Number(process.env.TEST_SECONDS) || 0, MAX_ROOMS = Number(process.env.MAX_ROOMS) || 200;

// ---------- 靜態檔:啟動時讀入並壓縮,之後不再碰磁碟,也沒有路徑穿越問題 ----------
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png' };
interface File { raw: Buffer; gz: Buffer | null; type: string; cache: string }
const files = new Map<string, File>();
for (const e of readdirSync(DIST, { recursive: true, withFileTypes: true })) {
  if (!e.isFile()) continue;
  const p = join(e.parentPath, e.name), url = '/' + relative(DIST, p).replaceAll('\\', '/'), ext = extname(p), raw = readFileSync(p);
  const f: File = { raw, gz: /\.(html|js|css|svg|json|webmanifest)$/.test(p) ? gzipSync(raw, { level: 9 }) : null, type: MIME[ext] ?? 'application/octet-stream', cache: url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
  files.set(url, f);
  if (ext === '.html') files.set(url === '/index.html' ? '/' : url.slice(0, -5), f);
}

// ---------- 房間 ----------
const rooms = new Map<string, RoomCore>();
function openRoom(code: string): RoomCore {
  let timer: NodeJS.Timeout | undefined;
  const room: RoomCore = new RoomCore({
    save: async () => undefined,
    clear: async () => { clearTimeout(timer); rooms.delete(code); },
    alarm: async (at) => { clearTimeout(timer); timer = setTimeout(() => void room.alarm(), Math.max(1000, at - Date.now())); timer.unref(); },
  }, null, TEST, process.env.DEV_TOOLS === '1');
  rooms.set(code, room); return room;
}

/** 沒有人的房間 5 分鐘後回收,不用等到 2 小時的期限 */
const IDLE_ROOM = 5 * 60_000;
setInterval(() => { const now = Date.now(); for (const r of rooms.values()) if (r.idleFor(now) > IDLE_ROOM) void r.alarm(); }, 60_000).unref();

const json = (res: ServerResponse, v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS }); res.end(JSON.stringify(v)); };
async function body(req: IncomingMessage): Promise<unknown> {
  let s = '';
  for await (const c of req) { s += String(c); if (s.length > 1000) return null; }
  try { return JSON.parse(s); } catch { return null; }
}

const http = createServer((req, res) => {
  void handle(req, res).catch((e) => { console.error('request', e); if (!res.headersSent) json(res, { error: 'server' }, 500); });
});
async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  if (!path.startsWith('/api/')) {
    const f = files.get(path);
    if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('找不到頁面'); return; }
    const gz = f.gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')), b = gz ? f.gz! : f.raw;
    res.writeHead(200, { 'content-type': f.type, 'content-length': b.length, 'cache-control': f.cache, vary: 'accept-encoding', 'x-content-type-options': 'nosniff', ...(gz ? { 'content-encoding': 'gzip' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : b); return;
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
  if (path === '/api/info') return json(res, { lanOrigin: process.env.LAN_ORIGIN || null });
  if (path === '/api/rooms' && req.method === 'POST') {
    const b = await body(req), mode = parseMode(b);
    if (!mode) return json(res, { error: 'bad mode' }, 400);
    // 房間數到上限時,先回收沒有人的房間
    if (rooms.size >= MAX_ROOMS) for (const [c, r] of rooms) if (r.idle) { rooms.delete(c); if (rooms.size < MAX_ROOMS) break; }
    if (rooms.size >= MAX_ROOMS) return json(res, { error: 'busy' }, 503);
    let code = newCode(); while (rooms.has(code)) code = newCode();
    await openRoom(code).init(code, mode, parsePick(b), parseMap(b));
    return json(res, { code });
  }
  const m = path.match(ROOM_PATH);
  if (m && !m[2]) { const i = await rooms.get(m[1])?.info(); return i ? json(res, i) : json(res, { error: 'not found' }, 404); }
  json(res, { error: m ? 'websocket only' : 'not found' }, m ? 426 : 404);
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false }), alive = new WeakSet<WebSocket>();
http.on('upgrade', (req, socket, head) => {
  const m = new URL(req.url ?? '/', 'http://x').pathname.match(ROOM_PATH);
  if (!m?.[2]) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    alive.add(ws); ws.on('pong', () => alive.add(ws));
    // 房間不存在時交給空房間回覆「房間不存在或已過期」
    (rooms.get(m[1]) ?? new RoomCore({ save: async () => undefined, clear: async () => undefined, alarm: async () => undefined }, null)).accept(ws as unknown as Sock);
  });
});
// 手機斷網時 TCP 不會立刻關閉:20 秒沒回應就視為離線
setInterval(() => { for (const ws of wss.clients) { if (!alive.has(ws)) { ws.terminate(); continue; } alive.delete(ws); ws.ping(); } }, 10_000).unref();

http.listen(PORT, HOST, () => console.log(`橡皮筋武鬥場已啟動 http://${HOST}:${PORT}(${files.size} 個靜態路徑)`));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { for (const ws of wss.clients) ws.close(1012, 'restart'); http.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
