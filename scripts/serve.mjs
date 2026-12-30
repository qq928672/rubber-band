/** 以 wrangler(workerd)啟動正式伺服器程式。測試與區網開局共用。 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export async function startServer({ port = 8787, seconds = '', lan = '', ip = '127.0.0.1', echo = false, persist = '' } = {}) {
  const dir = persist || mkdtempSync(join(tmpdir(), 'rubber-'));
  const args = ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(port), '--ip', ip, '--inspector-port', '0', '--persist-to', dir, '--var', `TEST_SECONDS:${seconds}`, '--var', `LAN_ORIGIN:${lan}`, '--show-interactive-dev-session=false'];
  // SERVER=node 時改測 Render 使用的 Node 伺服器(需先 npm run build:node)
  const node = process.env.SERVER === 'node';
  const p = spawn(process.execPath, node ? ['dist-server/server.js'] : args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...(node ? { PORT: String(port), HOST: ip, TEST_SECONDS: String(seconds), LAN_ORIGIN: lan } : {}), WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  let log = '', dead = false;
  const on = (d) => { log += d; if (echo) process.stdout.write(d); };
  p.stdout.on('data', on); p.stderr.on('data', on); p.on('exit', () => { dead = true; });
  const origin = `http://127.0.0.1:${port}`, t0 = Date.now();
  for (;;) {
    if (dead || Date.now() - t0 > 40000) { p.kill(); throw new Error('伺服器啟動失敗\n' + log); }
    try { if ((await fetch(origin + '/api/info')).ok) break; } catch { /* 尚未就緒 */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return { origin, log: () => log, proc: p, stop() { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' }); else p.kill(); if (!persist) setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* 稍後由系統清理 */ } }, 300).unref(); } };
}
