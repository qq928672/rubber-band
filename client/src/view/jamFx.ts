import * as THREE from 'three';
import { JAM } from '../../../shared/config';
import type { Frame } from '../net/session';
import type { Character } from './character';
import type { Fx } from './fx';
import type { Quality } from './palette';

/** 煙霧直接算進材質:依世界座標的距離與流動雜訊決定濃淡,不用粒子也不是整片白遮罩。
 *  借用 Fog 既有的兩個 uniform:near = 濃度(0~1)、far = 流動時間。 */
const f1 = (x: number) => x.toFixed(3);
const PARS = `#ifdef USE_FOG
uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogW; uniform float fogNear; uniform float fogFar;
float fH(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float fN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(fH(i),fH(i+vec2(1,0)),f.x),mix(fH(i+vec2(0,1)),fH(i+vec2(1,1)),f.x),f.y);}
#endif`;
const FRAG = `#ifdef USE_FOG
if(fogNear>.002){
 float ft=fogFar,fam=fogNear;
 // 遠處一律取視線上 13 公尺處的雜訊,看起來是中間有一團團煙,而不是牆面花紋
 vec3 v=vFogW-cameraPosition,w=cameraPosition+v*min(1.,13./max(.01,length(v)));
 vec2 q=w.xz*.22+vec2(ft*.21,-ft*.13)+vec2(w.y*.31,w.y*.12);
 float n=fN(q)*.62+fN(q*2.3-vec2(ft*.33,ft*.12))*.38;
 float d=smoothstep(${f1(JAM.fogNear)},${f1(JAM.fogFar)},vFogDepth*(.72+.56*n));
 float low=(1.-smoothstep(0.,2.6,vFogW.y))*smoothstep(1.2,6.,vFogDepth)*(.1+.42*n*n);
 float front=smoothstep(0.,9.,fam*52.-min(26.,length(vFogW.xz)));
 float a=clamp(d+low*(1.-d),0.,1.)*fam*front;
 gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor*(.9+.2*n),a);
}
#endif`;
/** 只影響有開 fog 的材質;其他模式 scene.fog 為 null,不會用到這段 */
function patch(): void {
  const C = THREE.ShaderChunk as Record<string, string>; if (C.fog_pars_fragment === PARS) return;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth; varying vec3 vFogW;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogDepth=-mvPosition.z; vFogW=(mvPosition.xyz-viewMatrix[3].xyz)*mat3(viewMatrix);\n#endif';
  C.fog_pars_fragment = PARS; C.fog_fragment = FRAG;
}
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 由種子產生固定亂數:同一次噴濺在重連後仍是同一個形狀 */
const seeded = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const IW = 256, IH = 128;
/** 墨水厚度圖:幾團主墨漬、放射狀飛濺與散落墨點;遮蔽比例剛好落在設定範圍。 */
function inkField(seed: number): Uint8Array {
  const r = seeded(seed), h = new Float32Array(IW * IH), blobs: [number, number, number, number][] = [];
  const add = (x: number, y: number, a: number, b = a) => blobs.push([x, y, a, b]);
  const n = 3 + Math.floor(r() * 3), a0 = r() * 6.283;
  for (let i = 0; i < n; i++) {
    const an = a0 + (i / n) * 6.283 + r() * 0.8, cx = 1 + Math.cos(an) * (0.25 + r() * 0.6), cy = 0.5 + Math.sin(an) * (0.12 + r() * 0.3), R = 0.2 + r() * 0.17;
    add(cx, cy, R); for (let k = 0; k < 5; k++) { const b = r() * 6.283, d = R * (0.45 + r() * 0.5); add(cx + Math.cos(b) * d, cy + Math.sin(b) * d, R * (0.3 + r() * 0.35)); }
    const rays = 8 + Math.floor(r() * 7); for (let k = 0; k < rays; k++) { const b = r() * 6.283, l = R * (1.1 + r() * 0.95); for (let j = 0; j < 5; j++) { const u = j / 4, d = R * 0.75 + (l - R * 0.75) * u; add(cx + Math.cos(b) * d, cy + Math.sin(b) * d, R * (0.2 - 0.13 * u) + (j === 4 ? R * 0.07 : 0)); } }
  }
  for (let i = 0; i < 26; i++) add(r() * 2, r(), 0.012 + r() * r() * 0.05);
  for (const [x, y, a] of blobs) {
    const x0 = Math.max(0, Math.floor((x - a * 1.5) * 128)), x1 = Math.min(IW - 1, Math.ceil((x + a * 1.5) * 128)), y0 = Math.max(0, Math.floor((y - a * 1.5) * 128)), y1 = Math.min(IH - 1, Math.ceil((y + a * 1.5) * 128)), q = a * 1.5;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const dx = i / 128 - x, dy = j / 128 - y, d = 1 - (dx * dx + dy * dy) / (q * q); if (d > 0) h[j * IW + i] += d * d * d * (0.6 + a * 2.2); }
  }
  // 以門檻高度正規化:0.5 就是墨水邊緣,越厚越接近 1
  const want = JAM.inkCoverMin + r() * (JAM.inkCoverMax - JAM.inkCoverMin), at = Math.max(1e-4, h.slice().sort()[Math.floor(h.length * (1 - want))]);
  return Uint8Array.from(h, (x) => Math.round((x / (x + at)) * 255));
}

const iconTex = () => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; const b = g.createRadialGradient(50, 62, 4, 64, 78, 50); b.addColorStop(0, '#5b5f8a'); b.addColorStop(0.4, '#23264a'); b.addColorStop(1, '#0c0d1c'); g.fillStyle = b; g.beginPath(); g.moveTo(64, 8); g.bezierCurveTo(74, 34, 102, 54, 102, 82); g.arc(64, 82, 38, 0, Math.PI); g.bezierCurveTo(26, 54, 54, 34, 64, 8); g.fill(); for (const [x, y, r] of [[16, 60, 7], [112, 50, 6], [104, 118, 5]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.ellipse(50, 74, 6, 13, 0.4, 0, 7); g.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

/** 干擾事件的畫面:墨水(第一人稱全螢幕液體 shader、旁觀時人物沾墨)與煙霧。 */
export class JamFx {
  /** 大螢幕設為 true:煙霧較淡 */
  cast = false;
  private fog = new THREE.Fog(0xffffff, 0, 0); private amt = 0; private level = 0;
  private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private mat: THREE.ShaderMaterial; private map: THREE.DataTexture; private seed = -1; private t = 9; private total = 1; private on = false;
  private icon: THREE.Sprite; private hit = -1; private P = new THREE.Vector3(); private world: THREE.Scene; private fx: Fx;

  constructor(scene: THREE.Scene, fx: Fx, q: Quality) {
    patch(); this.fog.color.setRGB(0.76, 0.765, 0.765); this.world = scene; this.fx = fx; this.map = new THREE.DataTexture(new Uint8Array(IW * IH), IW, IH, THREE.RedFormat); this.map.minFilter = this.map.magFilter = THREE.LinearFilter; this.map.unpackAlignment = 1;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { m: { value: this.map }, t: { value: 0 }, T: { value: 1 }, s: { value: 0 }, asp: { value: 2 } },
      vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `precision highp float;varying vec2 u;uniform sampler2D m;uniform float t,T,s,asp;
float h1(float x){return fract(sin(x*127.1+s)*43758.5453);}
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h1(i),h1(i+1.),f);}
// 往下流的墨痕:每一格隨機有一條,圓頭、寬窄長短不同
float drip(float x,float c,float w0,float o){float i=floor(x*c),r=h1(i+o),q=(fract(x*c)-.5-(h1(i+o+9.)-.5)*.5)/(w0*(.55+.9*h1(i+o+5.)));return r<.55&&q*q<1.?sqrt(1.-q*q)*(.25+1.2*h1(i+o+3.)):0.;}
float F(vec2 p){
  float x=p.x*asp,k=max(0.,t-.3);
  p.y+=k*.008;p.x+=(n1(p.y*8.+s)-.5)*.004*min(1.,k*2.);
  float sl=(k*.06+k*k*.012)*max(drip(x,7.,.17,0.),drip(x+.31,13.,.15,40.)*.75),f=texture2D(m,p).r;
  if(sl>.001)f=max(f,max(texture2D(m,p+vec2(0.,sl)).r,max(texture2D(m,p+vec2(0.,sl*.66)).r,texture2D(m,p+vec2(0.,sl*.33)).r))*.985);
  return f;
}
void main(){
  float grow=1.-pow(1.-clamp(t/.2,0.,1.),3.),left=T-t,fade=1.-smoothstep(0.,1.2,left);
  vec2 p=(u-.5)*(1.+.55*(1.-grow))+.5;
  // 消散:從邊緣往內變薄、破成幾塊再不見
  float cut=mix(.86,.5,grow)+fade*(.36+.16*n1(u.x*asp*6.)*n1(u.y*7.+3.));
  float f=F(p),e=.018+fwidth(f),a=smoothstep(cut-e,cut+e,f);if(a<.004)discard;
  vec2 d=vec2(1./110.,1./55.);vec2 g=vec2(F(p+vec2(d.x,0.))-F(p-vec2(d.x,0.)),F(p+vec2(0.,d.y))-F(p-vec2(0.,d.y)));
  float th=clamp((f-cut)/(1.-cut),0.,1.);
  vec3 n=normalize(vec3(-g*(3.1-1.9*th),1.)),l=normalize(vec3(-.5,.75,.62));
  float sp=pow(max(0.,dot(n,normalize(l+vec3(0.,0.,1.)))),70.),soft=pow(max(0.,dot(n,l)),3.),rim=1.-smoothstep(0.,.3,th);
  vec3 col=mix(vec3(.006,.007,.016),vec3(.02,.022,.07),rim*.7)+vec3(.02,.024,.06)*soft*.6+vec3(.75,.8,1.)*sp*.8;
  gl_FragColor=vec4(col,a*mix(.88,.99,smoothstep(0.,.25,th))*smoothstep(0.,.4,left));
#include <colorspace_fragment>
}`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); quad.frustumCulled = false; this.scene.add(quad);
    this.icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(), transparent: true, depthWrite: false, fog: false })); this.icon.renderOrder = 11; this.icon.visible = false; scene.add(this.icon); void q;
  }
  /** 炸彈模式一開始就讓材質帶著煙霧編譯好,事件發生時才不會卡一下 */
  setMode(bomb: boolean): void { this.world.fog = bomb ? this.fog : null; this.fog.near = 0; this.amt = this.level = 0; this.seed = -1; this.on = false; this.hit = -1; this.icon.visible = false; }
  /** 給頭頂圖示與名牌:在這個距離還剩多少可見度 */
  clear(d: number): number { return 1 - this.amt * 0.9 * sm(JAM.fogNear, JAM.fogFar, d); }
  get inkOn(): boolean { return this.on; }

  update(dt: number, f: Frame, chars: Character[], cam: THREE.Camera, time: number, hideId: number, me: number): void {
    if (!f.bomb) return; const j = f.phase === 'over' ? null : f.bomb.jam, fog = j?.kind === 'fog' ? j : null, ink = j?.kind === 'ink' ? j : null;
    // 煙霧:擴散進場,剩最後一段時間自然淡出;事件提早結束也會平順散去
    const want = fog ? sm(0, JAM.fogIn, fog.total - fog.left) * sm(0, JAM.fogOut, fog.left) : 0; this.level += Math.max(-dt / (JAM.fogOut * 0.7), Math.min(dt / (JAM.fogIn * 0.7), want - this.level)); if (this.level < 0.003 && !fog) this.level = 0;
    this.amt = this.level * JAM.fogDensity * (this.cast ? JAM.castFog : 1); this.fog.near = this.amt; this.fog.far = time % 900;
    // 第一人稱墨水
    const mine = !!ink && ink.target === hideId && ink.target === me; if (mine && this.seed !== ink!.seed) { this.seed = ink!.seed; (this.map.image.data as Uint8Array).set(inkField(ink!.seed)); this.map.needsUpdate = true; this.mat.uniforms.s.value = (ink!.seed % 997) / 10; this.total = ink!.total; this.t = Math.max(0, ink!.total - ink!.left); if (this.t < 0.4) this.t = 0; }
    this.on = mine || (this.t < this.total && this.seed >= 0 && hideId === me && !f.bomb.boom); if (!mine && this.on && this.t < this.total - 0.5) this.t = this.total - 0.5; if (this.on) { this.t += dt; if (mine && Math.abs(this.t - (this.total - ink!.left)) > 0.4) this.t = this.total - ink!.left; } else this.seed = mine ? this.seed : -1;
    // 旁觀者看到的:噴濺、沾墨、頭頂圖示(排在炸彈圖示旁邊,較小)
    const id = ink ? ink.target : -1; if (id !== this.hit) { this.hit = id; if (id >= 0 && id !== hideId && ink!.total - ink!.left < 1) { const p = f.players[id]; this.fx.ink(p.x, chars[id].groundY + 1.25, p.z); } }
    for (const c of chars) { const w = c.team === id ? sm(0, 0.12, ink!.total - ink!.left) * sm(0, 0.8, ink!.left) : 0; c.ink = w > c.ink ? w : Math.max(w, c.ink - dt * 2.5); }
    const p = id >= 0 && id !== hideId && f.players[id].alive ? f.players[id] : null; this.icon.visible = !!p;
    if (p) { const y = chars[id].groundY + 1.98, d = cam.position.distanceTo(this.P.set(p.x, y, p.z)), tag = Math.max(0.9, Math.min(4.2, d * 0.105)), s = Math.max(0.42, Math.min(2, d * 0.058)) * sm(0, 0.15, ink!.total - ink!.left), held = f.bomb.holder === id, u = this.R.set(1, 0, 0).applyQuaternion(cam.quaternion); this.icon.position.set(p.x, y + tag * 0.2 + s * (held ? 0.35 : 0.6) + Math.sin(time * 3) * 0.03, p.z).addScaledVector(u, held ? Math.max(0.7, Math.min(3.6, d * 0.115)) * 0.72 : 0); this.icon.scale.set(s, s, 1); this.icon.material.opacity = sm(0, 0.5, ink!.left) * this.clear(d); }
  }
  private R = new THREE.Vector3();
  /** 疊在場景與雙手之上、HUD(DOM)之下,所以按鍵、生命、倒數都不會被遮住 */
  draw(r: THREE.WebGLRenderer, asp: number): void { if (!this.on) return; const u = this.mat.uniforms; u.t.value = this.t; u.T.value = this.total; u.asp.value = asp; r.render(this.scene, this.cam); }
  warm(r: THREE.WebGLRenderer): void { r.compile(this.scene, this.cam); }
}
