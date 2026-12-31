import * as THREE from 'three';
import { MIRROR } from '../../../shared/config';
import type { Frame } from '../net/session';
import type { Quality } from './palette';

/** 追自己的人是不是在背後不遠處。已顯示時放寬一點,避免在邊界閃爍。 */
export function chasedFrom(f: Frame, me: number, yaw: number, shown: boolean): number {
  const p = f.players[me], hunting = f.cat ? f.cat.stage === 'hunt' : !!f.bomb && f.bomb.holder >= 0; if (!p?.alive || p.falling || !hunting || f.phase === 'countdown' || f.phase === 'over') return -1;
  if (f.cat ? f.cat.cats[me] : f.bomb!.holder === me) return -1;
  const range = MIRROR.range + (shown ? MIRROR.keep : 0), side = Math.cos(MIRROR.side - (shown ? 0.3 : 0)); let best = -1, bd = range;
  for (const q of f.players) {
    if (q.id === me || !q.alive || q.falling || !(f.cat ? f.cat.cats[q.id] : f.bomb!.holder === q.id)) continue;
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); if (d >= bd || d < 1e-3) continue;
    if ((-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d < side) { bd = d; best = q.id; }
  }
  return best;
}

/** 後視鏡:只在被追時,把背後的畫面以低解析度、較低頻率畫進一小塊。外框與位置由 HUD 的元素決定。 */
export class Mirror {
  el: HTMLElement | null = null; want = false; amt = 0; frames = 0;
  private hold = 0; private acc = 1; private readonly cam = new THREE.PerspectiveCamera(36, 3.4, 0.1, 420); private rt: THREE.WebGLRenderTarget | null = null; private readonly scene = new THREE.Scene(); private readonly mat: THREE.ShaderMaterial; private readonly step: number; private box = { x: 0, y: 0, w: 0, h: 0 };

  constructor(q: Quality) {
    this.step = 1 / (q === 'low' ? MIRROR.hzLow : MIRROR.hz);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { m: { value: null }, b: { value: new THREE.Vector4() }, s: { value: new THREE.Vector2(1, 1) }, a: { value: 0 } },
      vertexShader: 'varying vec2 u;uniform vec4 b;void main(){u=uv;gl_Position=vec4(b.xy+position.xy*b.zw,0.,1.);}',
      // 像真的鏡子一樣左右相反:背後左邊的人出現在左邊
      fragmentShader: 'varying vec2 u;uniform sampler2D m;uniform vec2 s;uniform float a;void main(){vec2 q=abs(u-.5)*s-s*.5+12.;float d=length(max(q,0.))-12.;gl_FragColor=vec4(texture2D(m,vec2(1.-u.x,u.y)).rgb,a*(1.-smoothstep(-1.,.4,d)));}',
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); quad.frustumCulled = false; this.scene.add(quad);
  }
  reset(): void { this.want = false; this.amt = this.hold = 0; this.acc = 1; if (this.el) this.el.style.opacity = '0'; }

  /** 量一次位置並準備貼圖;尺寸沒變就沿用 */
  private fit(w: number, h: number, px: number): void {
    const r = this.el!.getBoundingClientRect(), W = Math.max(2, Math.round(r.width * px)), H = Math.max(2, Math.round(r.height * px)); this.box = { x: r.left, y: r.top, w: r.width, h: r.height };
    if (!this.rt || this.rt.width !== W || this.rt.height !== H) {
      this.rt?.dispose(); this.rt = new THREE.WebGLRenderTarget(W, H, { samples: 0, generateMipmaps: false });
      // 讓鏡子沿用主畫面同一組 shader(同樣的色調與色彩輸出),出現時才不必重新編譯而卡頓
      this.rt.texture.colorSpace = THREE.SRGBColorSpace; (this.rt as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true; this.mat.uniforms.m.value = this.rt.texture;
    }
    this.cam.aspect = r.width / r.height; this.cam.fov = (Math.atan(Math.tan(MIRROR.fov / 2) / this.cam.aspect) * 360) / Math.PI; this.cam.updateProjectionMatrix();
    (this.mat.uniforms.b.value as THREE.Vector4).set(((r.left + r.width / 2) / w) * 2 - 1, 1 - ((r.top + r.height / 2) / h) * 2, r.width / w, r.height / h); (this.mat.uniforms.s.value as THREE.Vector2).set(r.width, r.height);
  }

  draw(dt: number, r: THREE.WebGLRenderer, world: THREE.Scene, main: THREE.PerspectiveCamera, w: number, h: number): void {
    if (!this.el) return; this.hold = this.want ? MIRROR.linger : this.hold - dt; const on = this.hold > 0, was = this.amt;
    this.amt = Math.max(0, Math.min(1, this.amt + (on ? dt / 0.16 : -dt / 0.25))); if (this.amt !== was) this.el.style.opacity = this.amt.toFixed(2); if (this.amt <= 0) { this.acc = 1; return; }
    if (was <= 0) this.fit(w, h, Math.min(1.5, r.getPixelRatio()));
    this.acc += dt;
    if (this.acc >= this.step - 0.004) {
      this.acc = 0; this.frames++; E.setFromQuaternion(main.quaternion, 'YXZ'); this.cam.position.copy(main.position); this.cam.rotation.set(-0.13, E.y + Math.PI, 0, 'YXZ'); this.cam.updateMatrixWorld();
      const sh = r.shadowMap.autoUpdate, mw = world.matrixWorldAutoUpdate; r.shadowMap.autoUpdate = false; world.matrixWorldAutoUpdate = false; r.setRenderTarget(this.rt); r.clear(); r.render(world, this.cam); r.setRenderTarget(null); r.shadowMap.autoUpdate = sh; world.matrixWorldAutoUpdate = mw;
    }
    this.mat.uniforms.a.value = this.amt; r.render(this.scene, main);
  }
  resized(): void { if (this.amt > 0 && this.box.w) this.amt = 0; }
}
const E = new THREE.Euler();
