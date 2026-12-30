import type { Mode } from '../shared/config';

// 去除易混淆字元(0/O、1/I/L)
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MODES: Mode[] = ['solo', 'duel', 'ffa'];
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST', 'access-control-allow-headers': 'content-type' };
export function newCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(r, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
export const parseMode = (body: unknown): Mode | null => {
  const m = (body as { mode?: Mode } | null)?.mode;
  return m && MODES.includes(m) ? m : null;
};
export const ROOM_PATH = /^\/api\/rooms\/([A-Z0-9]{4})(\/ws)?$/;
