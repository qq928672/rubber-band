import { CORS, ROOM_PATH, newCode, parseMap, parseMode, parsePick } from './api';
import type { Room } from './room';
export { Room } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  /** 本機區網模式時由 scripts/lan.mjs 帶入,讓 QR Code 指向區網 IP */
  LAN_ORIGIN: string;
  /** 只供自動化測試縮短對戰時間 */
  TEST_SECONDS: string;
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    if (url.pathname === '/api/info') return json({ lanOrigin: env.LAN_ORIGIN || null });

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const b = await req.json().catch(() => null), mode = parseMode(b);
      if (!mode) return json({ error: 'bad mode' }, 400);
      for (let i = 0; i < 6; i++) {
        const code = newCode();
        if (await env.ROOM.getByName(code).init(code, mode, parsePick(b), parseMap(b))) return json({ code });
      }
      return json({ error: 'busy' }, 503);
    }

    const m = url.pathname.match(ROOM_PATH);
    if (m) {
      const stub = env.ROOM.getByName(m[1]);
      if (m[2]) {
        if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'websocket only' }, 426);
        return stub.fetch(req);
      }
      const info = await stub.info();
      return info ? json(info) : json({ error: 'not found' }, 404);
    }
    return json({ error: 'not found' }, 404);
  },
} satisfies ExportedHandler<Env>;
