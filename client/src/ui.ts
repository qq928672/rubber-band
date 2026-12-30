import qrcode from 'qrcode-generator';
type Attrs = Record<string, unknown>;
/** 極簡 DOM 建構函式。文字一律走 textContent,玩家暱稱不會被當成 HTML。 */
export function h(tag: string, attrs: Attrs | null = null, ...kids: (Node | string | null | false | undefined)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') e.innerHTML = v as string;
    else if (k in e && k !== 'list') (e as unknown as Attrs)[k] = v; else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c || c === '') e.append(c);
  return e;
}
export function qrSvg(text: string): string {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="加入房間 QR Code"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fbf5e6"/><path d="${d}" fill="#2a1c12"/></svg>`;
}
/** 標誌:字被一條繃緊的橡皮筋套住 */
export const LOGO = `<div class="logo"><svg class="logo-band" viewBox="0 0 420 150" preserveAspectRatio="none" aria-hidden="true"><path d="M16 74C16 38 60 24 150 20L388 58c22 4 26 22 4 27L150 130C60 128 16 110 16 74Z"/></svg><b>橡皮筋<br>武鬥場</b><i>RUBBER FIGHT</i></div>`;
export const clockText = (s: number) => { const n = Math.ceil(s - 1e-3); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
