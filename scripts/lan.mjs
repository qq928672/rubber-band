/** 區網開局:同一個 Wi-Fi 的手機掃 QR 即可加入,不需部署。 */
import { networkInterfaces } from 'node:os';
import { startServer } from './serve.mjs';
const port = Number(process.env.PORT) || 8787;
const list = Object.entries(networkInterfaces()).flatMap(([n, a]) => (a ?? []).filter((x) => x.family === 'IPv4' && !x.internal).map((x) => ({ n, ip: x.address })));
// 避開虛擬網卡(WSL / Hyper-V / Docker / VPN)
const score = (x) => (/vEthernet|WSL|Hyper|Docker|VMware|VirtualBox|Tailscale|TAP/i.test(x.n) ? -5 : 0) + (/^192\.168\./.test(x.ip) ? 3 : /^10\./.test(x.ip) ? 2 : 1);
const ip = process.env.LAN_IP || list.sort((a, b) => score(b) - score(a))[0]?.ip || '127.0.0.1';
const lan = `http://${ip}:${port}`;
const s = await startServer({ port, ip: '0.0.0.0', lan, persist: '.wrangler/lan', seconds: process.env.TEST_SECONDS ?? '' });
console.log(`\n橡皮筋武鬥場已開局\n  手機玩家  ${lan}/play\n  大螢幕    ${lan}/spectate\n  本機      ${s.origin}/play\n\n手機連不上時,請確認同一個 Wi-Fi,並允許 Node.js / workerd 通過 Windows 防火牆。\n按 Ctrl+C 結束。`);
for (const e of ['SIGINT', 'SIGTERM']) process.on(e, () => { s.stop(); setTimeout(() => process.exit(0), 300); });
