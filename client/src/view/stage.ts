import * as THREE from 'three';
import { arenaKey, type Arena } from '../../../shared/arena';
import { BATH, type Rules } from '../../../shared/config';
import { groundAt, inSink } from '../../../shared/physics';
import type { GameEvent } from '../../../shared/sim';
import type { BandTracker, Frame, VisBand } from '../net/session';
import { buildArenaView } from './arenaView';
import { BombFx } from './bombFx';
import { CatFx } from './catFx';
import { BandMesh } from './bandMesh';
import { Character } from './character';
import { Fx } from './fx';
import { JamFx } from './jamFx';
import { Mirror } from './mirror';
import { ItemsView } from './itemsView';
import { FirstPersonHands, type HandState } from './hands';
import { ITEM_COLOR, TEAM, type Quality } from './palette';
import type { Sfx } from './audio';

const TR = 14;
interface BandView { mesh: BandMesh; trail: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; pts: Float32Array; n: number; used: boolean; ox: number; oy: number; oz: number }
interface Limp { mesh: BandMesh; t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; rot: number; g: number }

/** 3D 舞台:玩家端、觀戰端、選單背景與精華回放共用。只負責畫,不影響勝負。 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(74, 1, 0.08, 420); readonly hands = new FirstPersonHands();
  chars: Character[] = []; fx: Fx; quality: Quality; scale = 1; time = 0; sfx: Sfx | null = null;
  /** 由外部設定:聽者位置用相機;hideId 不顯示的角色;showHands 顯示第一人稱雙手 */
  hideId = -1; tagThrough = false; /** 選單背景的示範對戰不顯示名牌,避免和文字疊在一起 */ tags = true;
  /** 轉播可看見隱形玩家 */
  seeGhost = false; readonly items: ItemsView; readonly bomb: BombFx; readonly jam: JamFx; readonly cat: CatFx; readonly mirror: Mirror; /** 目前操作的玩家;-1 為旁觀 */ me = -1;
  private world: THREE.Group | null = null; private arenaKey = ''; private bandViews = new Map<VisBand, BandView>(); private pool: BandView[] = []; private limps: Limp[] = []; private teamCol = TEAM.map((c) => new THREE.Color(c)); private bandCol = TEAM.map((c) => new THREE.Color(c).lerp(new THREE.Color(0xe0bd7c), 0.3)); private sun: THREE.DirectionalLight; private hemi: THREE.HemisphereLight; private maxDpr: number;
  private w = 0; private h = 0;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.autoClear = false; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.12;
    this.maxDpr = quality === 'low' ? 1 : quality === 'mid' ? 1.6 : 2;
    this.scene.background = new THREE.Color(0xd8c8a6);
    this.scene.add((this.hemi = new THREE.HemisphereLight(0xfff0d8, 0xa9713f, 1.55)));
    const sun = (this.sun = new THREE.DirectionalLight(0xffcf94, quality === 'low' ? 2.3 : 3.1)); sun.position.set(-34, 40, 17); this.scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(0xbcd6ff, 0.55); fill.position.set(30, 18, -24); this.scene.add(fill);
    if (quality !== 'low') {
      this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; sun.castShadow = true;
      const s = quality === 'high' ? 4096 : 2048; sun.shadow.mapSize.set(s, s); const c = sun.shadow.camera; c.left = -30; c.right = 30; c.top = 24; c.bottom = -24; c.near = 5; c.far = 110; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
      // 手機:文具影子只烘一次,角色用柔邊圓影,省下每格重繪陰影
      if (quality === 'mid') this.renderer.shadowMap.autoUpdate = false;
    }
    this.fx = new Fx(this.scene); this.items = new ItemsView(this.scene, this.fx, quality); this.bomb = new BombFx(this.scene, this.fx, quality); this.jam = new JamFx(this.scene, this.fx, quality); this.cat = new CatFx(this.fx); this.mirror = new Mirror(quality); this.items.onLand = (x, y, z) => this.sfx?.at('thud', x, y, z, 1.3);
    this.resize();
  }

  private arena: Arena | null = null;
  setArena(a: Arena, teams: number, rules: Rules = 'survival'): void {
    this.arena = a; this.items.reset(); this.bomb.reset(); this.mirror.reset(); this.jam.setMode(rules === 'bomb');
    if (this.arenaKey !== arenaKey(a)) {
      if (this.world) { this.scene.remove(this.world); this.world.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.dispose(); }); }
      this.world = buildArenaView(a, this.quality); this.scene.add(this.world); this.arenaKey = arenaKey(a); this.mood(a.map === 'bath'); this.renderer.shadowMap.needsUpdate = true;
    }
    while (this.chars.length < 4) { const c = new Character(this.chars.length, this.quality); c.addTo(this.scene); this.chars.push(c); }
    this.chars.forEach((c, i) => { c.reset(); if (i >= teams) { c.root.visible = c.tag.visible = false; } });
    for (const v of this.bandViews.values()) this.release(v); this.bandViews.clear();
  }

  /** 光線:教室是午後斜陽,浴室是清亮的晨光 */
  private mood(bath: boolean): void {
    const low = this.quality === 'low'; (this.scene.background as THREE.Color).setHex(bath ? 0x9cc6ca : 0xd8c8a6);
    this.hemi.color.setHex(bath ? 0xf0fbff : 0xfff0d8); this.hemi.groundColor.setHex(bath ? 0x9dbdc0 : 0xa9713f); this.hemi.intensity = (low ? 1.9 : 1.55) * (bath ? 0.7 : 1);
    this.sun.color.setHex(bath ? 0xffeccb : 0xffcf94); this.sun.intensity = (low ? 2.3 : 3.1) * (bath ? 0.86 : 1);
  }

  resize(): void {
    const el = this.renderer.domElement, w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight; this.w = w; this.h = h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.maxDpr) * this.scale); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.mirror?.resized();
  }
  /** 自動降解析度(1 → 0.6) */
  setScale(s: number): void { s = Math.max(0.6, Math.min(1, s)); if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this.resize(); } }

  /** 綁定橡皮筋的碰撞特效 */
  hook(t: BandTracker): void {
    const n = new THREE.Vector3(), d = new THREE.Vector3();
    t.hooks = {
      launch: (b) => { d.set(b.vx, b.vy, b.vz).normalize(); this.fx.launch(b.x, b.y, b.z, d, b.charge, this.teamCol[b.owner]); },
      bounce: (b, h, dead) => {
        n.set(h.nx, h.ny, h.nz);
        if (dead) { this.fx.thud(b.x, b.y, b.z, n); this.sfx?.at('thud', b.x, b.y, b.z, 0.5); }
        else { this.fx.bounce(b.x, b.y, b.z, n); this.sfx?.at('tok', b.x, b.y, b.z, 0.35 + b.charge * 0.5, h.col ? (h.col.prop === 'pencilcase' || h.col.prop === 'sharpener' ? 0.7 : 1.15) : 0.85); }
      },
      spent: (b) => this.dropLimp(b),
      touch: (b) => { d.set(b.vx, b.vy, b.vz).normalize(); this.fx.hit(b.x, b.y, b.z, d, b.charge * 0.3, this.teamCol[b.owner]); },
    };
  }

  onEvent(e: GameEvent, f: Frame): void {
    const d = new THREE.Vector3(); this.bomb.onEvent(e, f, this.chars, this.hideId); this.cat.onEvent(e, f, this.chars, this.hideId);
    switch (e.e) {
      case 'shot': this.chars[e.o]?.onShot(); break;
      case 'hit': d.set(e.k[0], 0.4, e.k[1]).normalize(); this.chars[e.t]?.onHit(e.k[0], e.k[1], e.c); if (e.t !== this.hideId) this.fx.hit(e.p[0], e.p[1], e.p[2], d, 0.3 + e.c * 0.7, this.teamCol[e.f]); break;
      case 'ko': if (e.fall && this.arena && inSink(this.arena, e.p[0], e.p[2])) { this.fx.splash(e.p[0], BATH.water, e.p[2]); this.sfx?.at('splash', e.p[0], 0, e.p[2], 1.2); } this.chars[e.v]?.onKo(e.d[0], e.d[1]); if (!e.fall && e.v !== this.hideId) this.fx.ko(e.p[0], e.p[1], e.p[2], this.teamCol[e.v]); break;
      case 'dodge': { const p = f.players[e.v]; this.chars[e.v]?.onDodge(e.d[0], e.d[1]); if (p) this.fx.dash(p.x, p.z, e.d[0], e.d[1]); break; }
      case 'evade': { const p = f.players[e.v]; if (p && e.v !== this.hideId) this.fx.evade(p.x, p.y, p.z, this.teamCol[e.v]); break; }
      case 'take': this.fx.pick(e.p[0], e.p[1], e.p[2], new THREE.Color(ITEM_COLOR[e.g])); if (e.o >= 0) for (const i of [e.v, e.o]) { const p = f.players[i]; if (p && i !== this.hideId) this.fx.spawn(p.x, p.z, this.teamCol[i]); } break;
      case 'block': this.fx.block(e.p[0], e.p[1], e.p[2]); break;
      case 'spawn': this.chars[e.v]?.onSpawn(); if (e.v !== this.hideId) this.fx.spawn(e.x, e.z, this.teamCol[e.v]); break;
    }
  }

  render(dt: number, f: Frame, t: BandTracker, hand: (HandState & { id: number }) | null): void {
    this.time += dt; this.jam.update(dt, f, this.chars, this.camera, this.time, this.hideId, this.me); this.bomb.update(dt, f, this.chars, this.camera, this.time, this.hideId, this.tagThrough, (d) => this.jam.clear(d));
    this.cat.update(dt, f, this.chars, this.hideId);
    if (f.bomb) for (const p of f.players) { const c = this.chars[p.id]; if (c) c.fade = this.jam.clear(Math.hypot(p.x - this.camera.position.x, p.y + 1 - this.camera.position.y, p.z - this.camera.position.z)); }
    for (const p of f.players) this.chars[p.id]?.update(dt, p, this.time, this.camera, this.tagThrough, p.id === this.hideId, p.ghost && !this.seeGhost); if (!this.tags) for (const c of this.chars) c.tag.visible = false;
    this.items.update(dt, f, this.time, this.hideId, this.camera.position);
    this.drawBands(dt, t); this.fx.update(dt, this.h * this.renderer.getPixelRatio());
    const r = this.renderer; r.clear(); r.render(this.scene, this.camera); this.mirror.draw(dt, r, this.scene, this.camera, this.w, this.h);
    if (hand) { this.hands.setTeam(hand.id); this.hands.setCat(!!f.cat?.cats[hand.id]); this.hands.update(dt, hand, this.time, this.w / this.h); r.clearDepth(); r.render(this.hands.scene, this.hands.camera); }
    this.jam.draw(r, this.w / this.h);
  }

  private acquire(owner: number): BandView {
    let v = this.pool.pop();
    if (!v) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TR * 6), 3).setUsage(THREE.DynamicDrawUsage)); const c = new Float32Array(TR * 8), ix: number[] = [];
      for (let i = 0; i < TR; i++) { const a = (1 - i / (TR - 1)) ** 1.6; for (let k = 0; k < 2; k++) c.set([1, 1, 1, a], (i * 2 + k) * 4); if (i < TR - 1) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
      g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.setIndex(ix);
      const trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide })); trail.frustumCulled = false; trail.renderOrder = 5;
      v = { mesh: new BandMesh(new THREE.MeshLambertMaterial()), trail, pts: new Float32Array(TR * 3), n: 0, used: true, ox: 0, oy: 0, oz: 0 }; this.scene.add(v.mesh.mesh, trail);
    }
    const m = v.mesh.mesh.material as THREE.MeshLambertMaterial; m.color.copy(this.bandCol[owner]); m.emissive.copy(this.bandCol[owner]).multiplyScalar(0.28); v.trail.material.color.copy(this.teamCol[owner]).lerp(WHITE, 0.35); v.n = 0; v.mesh.mesh.visible = v.trail.visible = true; return v;
  }
  private release(v: BandView): void { v.mesh.mesh.visible = v.trail.visible = false; this.pool.push(v); }

  private drawBands(dt: number, t: BandTracker): void {
    for (const v of this.bandViews.values()) v.used = false;
    for (const b of t.list) {
      let v = this.bandViews.get(b);
      if (!v) {
        this.bandViews.set(b, (v = this.acquire(b.owner))); if (b.kind === 3) { const m = v.mesh.mesh.material as THREE.MeshLambertMaterial; m.emissive.setHex(ITEM_COLOR.bouncy).multiplyScalar(0.5); v.trail.material.color.setHex(ITEM_COLOR.bouncy); }
        // 起點對齊手部,再平滑併入真實彈道(準星與判定不受影響)
        if (b.owner === this.hideId) { R.set(1, 0, 0).applyQuaternion(this.camera.quaternion); U.set(0, 1, 0).applyQuaternion(this.camera.quaternion); v.ox = R.x * 0.1 - U.x * 0.2; v.oy = R.y * 0.1 - U.y * 0.2; v.oz = R.z * 0.1 - U.z * 0.2; } else { v.ox = 0; v.oy = -0.42; v.oz = 0; }
      }
      v.used = true; const k = Math.exp(-b.age * 13), x = b.rx + v.ox * k, y = b.ry + v.oy * k, z = b.rz + v.oz * k; v.mesh.mesh.visible = v.trail.visible = !b.hidden; if (b.hidden) continue;
      D.set(b.vx, b.vy, b.vz); const big = b.kind === 2 ? 2.3 : b.kind === 1 ? 0.85 : 1; v.mesh.flight(D, (0.25 + b.charge * 0.05) * big, b.charge, b.kick, b.age * (9 + b.charge * 8) + b.owner, 0.034 * (b.kind === 2 ? 2.2 : 1)); v.mesh.mesh.position.set(x, y, z);
      // 殘影緞帶
      if (v.n === 0) { for (let i = 0; i < TR; i++) v.pts.set([x, y, z], i * 3); v.n = 1; } else if (dt > 0) { v.pts.copyWithin(3, 0, (TR - 1) * 3); v.pts.set([x, y, z], 0); }
      const a = v.trail.geometry.attributes.position as THREE.BufferAttribute, w0 = (0.07 + b.charge * 0.1) * big;
      for (let i = 0; i < TR; i++) {
        const j = Math.min(TR - 2, i) * 3; P.set(v.pts[i * 3], v.pts[i * 3 + 1], v.pts[i * 3 + 2]); D.set(v.pts[j] - v.pts[j + 3], v.pts[j + 1] - v.pts[j + 4], v.pts[j + 2] - v.pts[j + 5]); R.subVectors(this.camera.position, P); U.crossVectors(D, R); const l = U.length(); if (l > 1e-6) U.multiplyScalar((w0 * (1 - i / TR)) / l);
        a.setXYZ(i * 2, P.x + U.x, P.y + U.y, P.z + U.z); a.setXYZ(i * 2 + 1, P.x - U.x, P.y - U.y, P.z - U.z);
      }
      a.needsUpdate = true; v.trail.material.opacity = 0.3 + b.charge * 0.35;
    }
    for (const [b, v] of this.bandViews) if (!v.used) { this.release(v); this.bandViews.delete(b); }
    for (const l of this.limps) if (l.t > 0) {
      l.t -= dt; l.vy -= 14 * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.z += l.vz * dt; l.rot += dt * 7; if (l.y < l.g + 0.05) { l.y = l.g + 0.05; l.vy *= -0.3; l.vx *= 0.7; l.vz *= 0.7; }
      const flat = l.y < l.g + 0.12; D.set(Math.cos(l.rot), flat ? 0 : 0.5, Math.sin(l.rot)); if (!flat) l.mesh.flight(D, 0.24, 0, 0.6, l.rot, 0.03); l.mesh.mesh.position.set(l.x, l.y, l.z); l.mesh.mesh.scale.setScalar(Math.min(1, l.t * 3)); if (l.t <= 0) l.mesh.mesh.visible = false;
    }
  }
  /** 力氣用盡的橡皮筋軟軟掉在桌上 */
  private dropLimp(b: VisBand): void {
    let l = this.limps.find((q) => q.t <= 0); if (!l) { if (this.limps.length >= 8) return; const mesh = new BandMesh(new THREE.MeshLambertMaterial()); this.scene.add(mesh.mesh); this.limps.push((l = { mesh, t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rot: 0, g: 0 })); }
    Object.assign(l, { t: 1.6, x: b.x, y: b.y, z: b.z, vx: -b.vx * 0.05, vy: 1.4, vz: -b.vz * 0.05, rot: b.age * 9, g: this.arena ? Math.max(-60, groundAt(this.arena, b.x - b.vx * 0.02, b.z - b.vz * 0.02, b.y)) : 0 }); (l.mesh.mesh.material as THREE.MeshLambertMaterial).color.copy(this.bandCol[b.owner]); l.mesh.mesh.visible = true;
  }
  /** 開場先畫一次,避免第一次射擊時才編譯 shader 造成卡頓 */
  warm(): void { const v = this.acquire(0); v.mesh.flight(new THREE.Vector3(1, 0, 0), 0.2, 0, 0, 0, 0.03); this.fx.ring(0, -50, 0, new THREE.Vector3(0, 1, 0), 1, 0.05, 0xffffff); this.renderer.compile(this.scene, this.camera); this.renderer.compile(this.hands.scene, this.hands.camera); this.jam.warm(this.renderer); this.release(v); void this.sun; }
}
const D = new THREE.Vector3(), P = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3(), WHITE = new THREE.Color(0xffffff);
