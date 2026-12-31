import { DurableObject } from 'cloudflare:workers';
import type { MapPick, Mode, Pick } from '../shared/config';
import { RoomCore, type Meta, type Sock } from './roomCore';
import type { Env } from './worker';

/** Cloudflare 版:一個房間 = 一個 Durable Object。 */
export class Room extends DurableObject<Env> {
  private core!: RoomCore;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const st = ctx.storage;
      this.core = new RoomCore({ save: (m) => st.put('meta', m), clear: () => st.deleteAll(), alarm: (at) => st.setAlarm(at) }, (await st.get<Meta>('meta')) ?? null, Number(env.TEST_SECONDS) || 0);
    });
  }
  init(code: string, mode: Mode, pick: Pick, map: MapPick): Promise<boolean> { return this.core.init(code, mode, pick, map); }
  info(): Promise<{ mode: Mode; status: string } | null> { return this.core.info(); }
  override alarm(): Promise<void> { return this.core.alarm(); }
  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    this.core.accept(server as unknown as Sock);
    return new Response(null, { status: 101, webSocket: client });
  }
}
