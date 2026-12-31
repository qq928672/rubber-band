import { BAL } from '../../../shared/config';
import { BTN_DODGE, BTN_FIRE } from '../../../shared/sim';
import type { Arena } from '../../../shared/arena';
import { lineClear } from '../../../shared/physics';
import type { Look, PV } from '../net/session';
import { settings } from './settings';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
interface Touch { role: 'stick' | 'look' | 'fire' | 'dodge'; x: number; y: number; ox: number; oy: number }

/** 多點觸控 + 鍵鼠輸入。每根手指以 pointerId 各自追蹤,互不干擾。 */
export class Input {
  yaw = 0; pitch = 0; enabled = false;
  private t = new Map<number, Touch>(); /** 被 reset 清掉、但可能還按著的手指 */ private lost = new Map<number, Touch>(); private mx = 0; private mz = 0; private keys = new Set<string>(); private mouseFire = false; private fireMin = 0; private dodgeUntil = 0; private slow = 1; private pend: { id: number; x: number; y: number } | null = null;
  readonly layer: HTMLElement; private knob: HTMLElement; private base: HTMLElement; private fire: HTMLElement; private fire2: HTMLElement; private dodge: HTMLElement;
  onLock: ((locked: boolean) => void) | null = null;

  constructor(layer: HTMLElement, base: HTMLElement, knob: HTMLElement, fire: HTMLElement, dodge: HTMLElement, fire2: HTMLElement) {
    this.fire2 = fire2;
    this.layer = layer; this.base = base; this.knob = knob; this.fire = fire; this.dodge = dodge;
    const o = { passive: false } as const;
    layer.addEventListener('pointerdown', this.down, o); layer.addEventListener('pointermove', this.move, o);
    for (const e of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) layer.addEventListener(e, this.up, o);
    // 阻擋捲動、縮放、長按選單與文字選取
    for (const e of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'contextmenu', 'dblclick', 'selectstart']) layer.addEventListener(e, (x) => { if (x.cancelable) x.preventDefault(); }, o);
    // 手指清單以系統回報的為準:漏掉放開訊號時,下一次碰觸就會清掉殘留的手指
    for (const e of ['touchstart', 'touchend', 'touchcancel'] as const) addEventListener(e, this.sync, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    addEventListener('keydown', (e) => { if (!this.enabled || e.target instanceof HTMLInputElement) return; this.keys.add(e.code); if (e.code === 'Space' || e.code === 'ShiftLeft') { if (!e.repeat) this.pressDodge(); e.preventDefault(); } });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.reset());
    document.addEventListener('mousemove', (e) => { if (document.pointerLockElement === layer && this.enabled) this.turn(e.movementX * 0.42, e.movementY * 0.42); });
    document.addEventListener('mousedown', (e) => { if (document.pointerLockElement !== layer) return; if (e.button === 0) this.pressFire(true); else if (e.button === 2) this.pressDodge(); });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseFire = false; });
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== layer) this.mouseFire = false; this.onLock?.(document.pointerLockElement === layer); });
  }
  private pressFire(mouse = false): void { this.fireMin = performance.now() + 36; if (mouse) this.mouseFire = true; }
  private pressDodge(): void { this.dodgeUntil = performance.now() + 60; }
  reset(): void { for (const [id, q] of this.t) this.lost.set(id, q); this.t.clear(); this.pend = null; this.keys.clear(); this.mouseFire = false; this.mx = this.mz = 0; this.fireMin = this.dodgeUntil = 0; this.showStick(false); this.fire.classList.remove('on'); }
  private showStick(on: boolean): void { this.base.classList.toggle('on', on); if (!on) { this.base.style.translate = ''; this.knob.style.translate = ''; } }

  private down = (e: PointerEvent): void => {
    this.lost.delete(e.pointerId); e.preventDefault(); if (!this.enabled) return;
    if (e.pointerType === 'mouse') { if (document.pointerLockElement !== this.layer) void Promise.resolve(this.layer.requestPointerLock?.()).catch(() => undefined); return; }
    try { this.layer.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ }
    const el = e.target as HTMLElement; let role: Touch['role'];
    if (this.fire.contains(el) || this.fire2.contains(el)) { role = 'fire'; this.pressFire(); this.fire.classList.add('on'); }
    else if (this.dodge.contains(el)) { role = 'dodge'; this.pressDodge(); navigator.vibrate?.(8); }
    else role = e.clientX < innerWidth * 0.45 ? 'stick' : 'look';
    if (role === 'stick') {
      // 已有搖桿手指時先記著,由 sync 確認舊的那根是否真的還按著
      if ([...this.t.values()].some((q) => q.role === 'stick')) { this.pend = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
      this.grab(e.pointerId, e.clientX, e.clientY);
    } else this.t.set(e.pointerId, { role, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY });
  };
  private grab(id: number, cx: number, cy: number): void {
    const r = this.base.getBoundingClientRect(), m = 64, x = Math.max(m, cx), y = Math.min(innerHeight - m, cy);
    this.showStick(true); this.base.style.translate = `${x - r.left - r.width / 2}px ${y - r.top - r.height / 2}px`; this.t.set(id, { role: 'stick', x: cx, y: cy, ox: x, oy: y }); this.stick(cx, cy, x, y);
  }
  private drop(id: number): void {
    const q = this.t.get(id); if (!q) return; this.t.delete(id);
    if (q.role === 'stick') { this.mx = this.mz = 0; this.showStick(false); } if (q.role === 'fire' && ![...this.t.values()].some((o) => o.role === 'fire')) this.fire.classList.remove('on');
  }
  /** 由新到舊,把記錄中的手指與螢幕上實際的觸點配對;配不到的就是漏掉放開訊號的殘留 */
  private sync = (e: TouchEvent): void => {
    const p = this.pend; this.pend = null; if (this.t.size + (p ? 1 : 0) <= e.touches.length) return; // 數量相符就不動
    const live = [...e.touches], take = (x: number, y: number) => { let k = -1, d = 120; live.forEach((o, i) => { const l = Math.hypot(o.clientX - x, o.clientY - y); if (l < d) { d = l; k = i; } }); if (k < 0) return false; live.splice(k, 1); return true; };
    const fresh = !!p && take(p.x, p.y);
    for (const [id, q] of [...this.t].reverse()) if (!take(q.x, q.y)) this.drop(id);
    if (p && fresh && ![...this.t.values()].some((q) => q.role === 'stick')) this.grab(p.id, p.x, p.y);
  };
  private move = (e: PointerEvent): void => {
    const q = this.t.get(e.pointerId) ?? this.regain(e); if (!q) return; e.preventDefault();
    if (q.role === 'stick') this.stick(e.clientX, e.clientY, q.ox, q.oy);
    // 按住射擊鈕的同一根拇指也能轉視角
    else if (q.role !== 'dodge') this.turn(e.clientX - q.x, e.clientY - q.y);
    q.x = e.clientX; q.y = e.clientY;
  };
  /** 失去焦點又回來時手指沒放開:接回原本的搖桿;射擊鈕只接回轉視角,避免誤射 */
  private regain(e: PointerEvent): Touch | undefined {
    const q = this.lost.get(e.pointerId); if (!q || !this.enabled) return undefined; this.lost.delete(e.pointerId);
    if (q.role !== 'stick') this.t.set(e.pointerId, { ...q, role: 'look', x: e.clientX, y: e.clientY }); else if (![...this.t.values()].some((o) => o.role === 'stick')) this.grab(e.pointerId, q.ox, q.oy);
    return this.t.get(e.pointerId);
  }
  private up = (e: PointerEvent): void => {
    this.lost.delete(e.pointerId); if (this.pend?.id === e.pointerId) this.pend = null; this.drop(e.pointerId);
  };
  private stick(x: number, y: number, ox: number, oy: number): void {
    const R = 46, dx = x - ox, dy = y - oy, l = Math.hypot(dx, dy), k = l > R ? R / l : 1; this.knob.style.translate = `${dx * k}px ${dy * k}px`;
    const m = Math.min(1, l / R), dead = 0.14, v = m < dead ? 0 : Math.min(1, (m - dead) / 0.62); this.mx = l ? (dx / l) * v : 0; this.mz = l ? (-dy / l) * v : 0;
  }
  /** 單次位移有上限,避免觸控跳點造成視角暴衝 */
  private turn(dx: number, dy: number): void {
    const c = (v: number) => Math.max(-90, Math.min(90, v)), s = 0.0056 * settings.sens * this.slow, sp = Math.hypot(dx, dy), gain = sp > 7 ? Math.min(1.35, 1 + (sp - 7) * 0.012) : 1;
    this.yaw = wrap(this.yaw - c(dx) * s * gain); this.pitch = Math.max(-1.15, Math.min(1.15, this.pitch - c(dy) * s * 0.78 * gain));
  }
  face(yaw: number): void { this.yaw = wrap(yaw); this.pitch = 0; }

  read(): Look {
    if (!this.enabled) return { mx: 0, mz: 0, yaw: this.yaw, pitch: this.pitch, btn: 0 };
    const now = performance.now(), k = (c: string) => (this.keys.has(c) ? 1 : 0); let mx = this.mx + k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), mz = this.mz + k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'); const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    let fire = this.mouseFire || now < this.fireMin; for (const q of this.t.values()) if (q.role === 'fire') fire = true;
    return { mx, mz, yaw: this.yaw, pitch: this.pitch, btn: (fire ? BTN_FIRE : 0) | (now < this.dodgeUntil ? BTN_DODGE : 0) };
  }

  /**
   * 輕微瞄準輔助:準星靠近敵人時降低靈敏度,並在玩家自己有操作時給極小的跟隨力。
   * 不會自動鎖定、不會自動射擊,放開手就完全沒有作用。
   */
  assist(dt: number, me: PV, all: PV[], arena: Arena): number {
    this.slow = 1; if (!settings.assist || !me.alive) return -1;
    let best = 0.12, hit = -1, ty = 0, tp = 0;
    for (const p of all) {
      if (p.id === me.id || !p.alive || p.falling || p.protect || p.ghost) continue;
      const dx = p.x - me.x, dz = p.z - me.z, d = Math.hypot(dx, dz); if (d > 24 || d < 0.6) continue;
      const a = wrap(Math.atan2(-dx, -dz) - this.yaw), q = Math.atan2(p.y - me.y + 1 - BAL.eyeHeight + d * d * 0.0016, d) - this.pitch, ang = Math.hypot(a, q * 0.55);
      if (ang < best && lineClear(arena, me.x, me.y + BAL.eyeHeight, me.z, p.x, p.y + 1.1, p.z)) { best = ang; hit = p.id; ty = a; tp = q; }
    }
    if (hit < 0) return -1;
    this.slow = 0.62 + 0.38 * Math.min(1, best / 0.12);
    const acting = this.mouseFire ? 0 : [...this.t.values()].some((q) => q.role === 'fire' || q.role === 'look') ? 1 : 0, max = 0.13 * dt * acting; // 約 7.5 度/秒
    this.yaw = wrap(this.yaw + Math.max(-max, Math.min(max, ty * 0.1))); this.pitch += Math.max(-max * 0.6, Math.min(max * 0.6, tp * 0.07));
    return best < 0.045 ? hit : -1;
  }
}
