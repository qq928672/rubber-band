/** 所有音效皆以 WebAudio 即時合成,不需下載素材。 */
type Name = 'twang' | 'tok' | 'thud' | 'hit' | 'hurt' | 'ko' | 'dodge' | 'evade' | 'tick' | 'go' | 'full' | 'spawn' | 'ui' | 'fall' | 'point' | 'drop' | 'item' | 'bad' | 'block' | 'swap' | 'tock' | 'alarm' | 'pass' | 'swish' | 'fuse' | 'boom' | 'splat' | 'fog' | 'foot' | 'meow' | 'bell' | 'splash';

export class Sfx {
  private ac: AudioContext | null = null; private master!: GainNode; private music!: GainNode; private noise!: AudioBuffer; private strings: AudioBuffer[] = [];
  private stretch: { o: OscillatorNode; g: GainNode; n: AudioBufferSourceNode; f: BiquadFilterNode; ng: GainNode } | null = null;
  private seqT = 0; private step = 0; private timer = 0; private intense = false;
  volume = 0.8; musicVolume = 0.35;
  private ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };

  /** 需由使用者手勢呼叫 */
  unlock(): void {
    if (!this.ac) {
      const ac = (this.ac = new AudioContext({ latencyHint: 'interactive' })), comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.connect(ac.destination);
      this.master = ac.createGain(); this.master.connect(comp); this.music = ac.createGain(); this.music.connect(comp); this.apply();
      this.noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // Karplus–Strong 撥弦模型:橡皮筋「啵——嗡」
      for (const f of [118, 156, 205]) {
        const n = Math.floor(ac.sampleRate * 0.42), b = ac.createBuffer(1, n, ac.sampleRate), o = b.getChannelData(0), L = Math.floor(ac.sampleRate / f), r = new Float32Array(L); for (let i = 0; i < L; i++) r[i] = (Math.random() * 2 - 1) * (i < L * 0.4 ? 1 : 0.3);
        let p = 0, last = 0; for (let i = 0; i < n; i++) { const v = r[Math.floor(p) % L]; const w = (v + last) * 0.5 * 0.986; last = v; r[Math.floor(p) % L] = w; o[i] = v * Math.exp((-i / n) * 5.2); p += 1 + 0.35 * Math.exp((-i / ac.sampleRate) * 26); if (p >= L) p -= L; }
        this.strings.push(b);
      }
    }
    if (this.ac.state !== 'running') void this.ac.resume();
  }
  apply(): void { if (this.ac) { this.master.gain.value = this.volume; this.music.gain.value = this.musicVolume * 0.5; } }
  suspend(): void { void this.ac?.suspend(); }
  listener(x: number, y: number, z: number, yaw: number): void { this.ear = { x, y, z, rx: Math.cos(yaw), rz: -Math.sin(yaw) }; }

  at(n: Name, x: number, y: number, z: number, vol = 1, rate = 1): void {
    const dx = x - this.ear.x, dy = y - this.ear.y, dz = z - this.ear.z, d = Math.hypot(dx, dy, dz) || 1, pan = Math.max(-0.85, Math.min(0.85, ((dx * this.ear.rx + dz * this.ear.rz) / d) * Math.min(1, d / 3)));
    this.play(n, vol / (1 + d * 0.13), rate, pan);
  }
  play(n: Name, vol = 1, rate = 1, pan = 0): void {
    const ac = this.ac; if (!ac || ac.state !== 'running' || vol < 0.015) return;
    const t = ac.currentTime, bus = ac.createGain(), pn = ac.createStereoPanner(); bus.gain.value = vol; pn.pan.value = pan; bus.connect(pn).connect(this.master);
    const tone = (type: OscillatorType, f0: number, f1: number, dur: number, g: number, at = 0) => { const o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0 * rate, t + at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * rate), t + at + dur); a.gain.setValueAtTime(0.0001, t + at); a.gain.linearRampToValueAtTime(g, t + at + 0.004); a.gain.exponentialRampToValueAtTime(0.0001, t + at + dur); o.connect(a).connect(bus); o.start(t + at); o.stop(t + at + dur + 0.02); };
    const hiss = (type: BiquadFilterType, f0: number, f1: number, dur: number, g: number, q = 1, at = 0) => { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t + at); f.frequency.exponentialRampToValueAtTime(f1, t + at + dur); a.gain.setValueAtTime(g, t + at); a.gain.exponentialRampToValueAtTime(0.0001, t + at + dur); s.connect(f).connect(a).connect(bus); s.start(t + at, Math.random() * 0.5, dur + 0.02); };
    const pluck = (i: number, r: number, g: number) => { const s = ac.createBufferSource(), a = ac.createGain(); s.buffer = this.strings[i]; s.playbackRate.value = r; a.gain.value = g; s.connect(a).connect(bus); s.start(t); };
    switch (n) {
      case 'twang': pluck(rate > 0.6 ? 2 : rate > 0.3 ? 1 : 0, 0.9 + rate * 0.5 + Math.random() * 0.08, 0.85); hiss('bandpass', 2600, 700, 0.07 + rate * 0.08, 0.35 + rate * 0.4, 0.8); rate = 1; tone('triangle', 520, 150, 0.09, 0.3); break;
      case 'tok': tone('sine', 1250, 640, 0.055, 0.6); tone('triangle', 2500, 1500, 0.025, 0.25); hiss('highpass', 3200, 2400, 0.02, 0.22); break;
      case 'thud': hiss('lowpass', 900, 240, 0.09, 0.6); tone('sine', 170, 90, 0.08, 0.4); break;
      case 'hit': hiss('bandpass', 3000, 900, 0.055, 1, 0.7); tone('square', 1500, 420, 0.045, 0.2); tone('sine', 230, 80, 0.11, 0.8); break;
      case 'hurt': hiss('lowpass', 1700, 260, 0.13, 0.9); tone('sine', 150, 52, 0.2, 1); break;
      case 'ko': tone('sine', 190, 38, 0.36, 1); hiss('lowpass', 2400, 160, 0.3, 0.7); tone('triangle', 660, 220, 0.22, 0.35, 0.03); tone('triangle', 880, 330, 0.24, 0.3, 0.1); break;
      case 'point': [784, 988, 1319].forEach((f, i) => tone('triangle', f, f, 0.16, 0.3, i * 0.055)); break;
      case 'dodge': hiss('bandpass', 500, 2400, 0.2, 0.7, 1.4); break;
      case 'evade': tone('sine', 1400, 2300, 0.18, 0.35); hiss('highpass', 2600, 6000, 0.2, 0.25); break;
      case 'full': tone('sine', 1760, 1760, 0.06, 0.28); tone('sine', 2637, 2637, 0.08, 0.18, 0.02); break;
      case 'tick': tone('triangle', 880, 860, 0.08, 0.5); break;
      case 'go': tone('triangle', 1175, 1175, 0.32, 0.5); tone('triangle', 1760, 1760, 0.32, 0.3); break;
      case 'spawn': tone('sine', 330, 880, 0.2, 0.35); break;
      case 'fall': tone('sine', 900, 110, 0.75, 0.45); break;
      case 'splash': hiss('lowpass', 1500, 260, 0.5, 1, 0.8); hiss('bandpass', 3400, 1300, 0.34, 0.5, 0.9, 0.05); [520, 700, 430, 880].forEach((f, i) => tone('sine', f, f * 1.7, 0.09, 0.26, 0.16 + i * 0.09)); break;
      case 'drop': [1047, 1319, 1047].forEach((f, i) => tone('triangle', f, f, 0.12, 0.34, i * 0.13)); hiss('bandpass', 420, 900, 0.7, 0.22, 2.2, 0.1); break;
      case 'item': [659, 880, 1175, 1568].forEach((f, i) => tone('triangle', f, f * 1.01, 0.13, 0.32, i * 0.045)); break;
      case 'bad': tone('triangle', 392, 370, 0.16, 0.4); tone('triangle', 311, 262, 0.3, 0.4, 0.14); break;
      case 'block': tone('sine', 1900, 1500, 0.16, 0.5); tone('sine', 2850, 2600, 0.1, 0.25); hiss('highpass', 4200, 3000, 0.05, 0.4); break;
      case 'swap': hiss('bandpass', 700, 3000, 0.16, 0.6, 1.6); hiss('bandpass', 3000, 700, 0.18, 0.6, 1.6, 0.14); tone('sine', 520, 1040, 0.14, 0.3); tone('sine', 1040, 520, 0.16, 0.3, 0.14); break;
      case 'tock': tone('sine', 210, 120, 0.07, 0.9); tone('triangle', 620, 420, 0.03, 0.35); hiss('bandpass', 1500, 900, 0.02, 0.4, 1.2); break;
      case 'alarm': tone('square', 988, 988, 0.09, 0.2); tone('square', 740, 740, 0.1, 0.2, 0.11); break;
      case 'pass': hiss('bandpass', 1800, 900, 0.05, 0.9, 0.8); tone('triangle', 1175, 1568, 0.09, 0.5); tone('triangle', 1760, 2349, 0.13, 0.35, 0.05); tone('sine', 210, 110, 0.09, 0.6); break;
      case 'swish': hiss('bandpass', 700, 2200, 0.13, 0.6, 1.3); break;
      case 'fuse': hiss('highpass', 3200, 6500, 0.4, 0.4, 0.8); tone('triangle', 494, 466, 0.12, 0.3); tone('triangle', 370, 349, 0.2, 0.3, 0.12); break;
      case 'boom': tone('sine', 150, 28, 0.6, 1.2); hiss('lowpass', 3200, 90, 0.75, 1.2, 0.7); hiss('bandpass', 900, 240, 0.3, 0.7, 0.8, 0.03); tone('triangle', 240, 60, 0.25, 0.6); tone('sine', 1500, 500, 0.5, 0.14, 0.28); break;
      case 'splat': hiss('lowpass', 1500, 260, 0.16, 1.2, 1.4); tone('sine', 420, 90, 0.12, 0.7); hiss('bandpass', 700, 1900, 0.09, 0.6, 3, 0.03); [0.16, 0.25, 0.37, 0.56].forEach((d, i) => tone('sine', 520 + i * 90, 880 + i * 120, 0.045, 0.22 - i * 0.035, d)); break;
      case 'fog': hiss('lowpass', 260, 1100, 1.1, 0.75, 0.6); hiss('bandpass', 1900, 700, 1.4, 0.24, 0.7, 0.25); break;
      // 喵:音高先揚後抑,疊一層帶鼻音的共鳴
      case 'meow': tone('sawtooth', 430, 760, 0.13, 0.13); tone('triangle', 430, 780, 0.13, 0.6); tone('sawtooth', 770, 400, 0.3, 0.12, 0.12); tone('triangle', 790, 410, 0.32, 0.6, 0.12); tone('sine', 1560, 850, 0.24, 0.16, 0.12); hiss('bandpass', 1500, 2300, 0.12, 0.14, 4); break;
      case 'bell': tone('sine', 2350, 2320, 0.12, 0.3); tone('sine', 3560, 3500, 0.08, 0.16); break;
      case 'foot': hiss('lowpass', 620, 220, 0.05, 0.55); tone('sine', 140, 84, 0.05, 0.4); break;
      case 'ui': tone('triangle', 700, 940, 0.05, 0.25); break;
    }
  }
  /** 蓄力時橡皮繃緊的聲音 */
  tension(v: number): void {
    const ac = this.ac; if (!ac || ac.state !== 'running') return;
    if (v <= 0) { if (this.stretch) { const s = this.stretch, t = ac.currentTime; s.g.gain.setTargetAtTime(0, t, 0.01); s.ng.gain.setTargetAtTime(0, t, 0.01); s.o.stop(t + 0.1); s.n.stop(t + 0.1); this.stretch = null; } return; }
    if (!this.stretch) { const o = ac.createOscillator(), g = ac.createGain(), n = ac.createBufferSource(), f = ac.createBiquadFilter(), ng = ac.createGain(); o.type = 'triangle'; g.gain.value = 0; ng.gain.value = 0; n.buffer = this.noise; n.loop = true; f.type = 'bandpass'; f.Q.value = 9; o.connect(g).connect(this.master); n.connect(f).connect(ng).connect(this.master); o.start(); n.start(); this.stretch = { o, g, n, f, ng }; }
    const s = this.stretch, t = ac.currentTime, full = v >= 1; s.o.frequency.setTargetAtTime(92 + v * 150, t, 0.02); s.g.gain.setTargetAtTime(full ? 0.018 : 0.02 + v * 0.03, t, 0.02); s.f.frequency.setTargetAtTime(420 + v * 1300, t, 0.02); s.ng.gain.setTargetAtTime(full ? 0.02 : 0.09, t, 0.02);
  }
  /** 下課鐘:西敏鐘聲旋律(公有領域) */
  bell(): void {
    const ac = this.ac; if (!ac || ac.state !== 'running') return; const E = 659.3, C = 523.3, D = 587.3, G = 392;
    [[E, C, D, G], [G, D, E, C]].flat().forEach((f, i) => { const t = ac.currentTime + i * 0.42 + (i > 3 ? 0.3 : 0); [[1, 0.2, 1.7], [2, 0.09, 1.1], [2.76, 0.06, 0.6], [5.4, 0.025, 0.25]].forEach(([m, g, d]) => { const o = ac.createOscillator(), a = ac.createGain(); o.frequency.value = f * m; a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(g, t + 0.006); a.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(a).connect(this.master); o.start(t); o.stop(t + d + 0.05); }); });
  }
  /** 簡單的撥奏背景音樂 */
  startMusic(): void { if (this.timer || !this.ac) return; this.seqT = this.ac.currentTime + 0.1; this.step = 0; this.timer = window.setInterval(() => this.pump(), 60); }
  stopMusic(): void { clearInterval(this.timer); this.timer = 0; this.intense = false; }
  setIntense(v: boolean): void { this.intense = v; }
  private pump(): void {
    const ac = this.ac!; if (ac.state !== 'running') return; const spb = 60 / (this.intense ? 152 : 122) / 2; if (this.seqT < ac.currentTime - 0.3) this.seqT = ac.currentTime + 0.05;
    while (this.seqT < ac.currentTime + 0.15) {
      const s = this.step++ % 64, bar = Math.floor(s / 16), b = s % 16, root = [146.8, 116.5, 130.8, 110][bar], t = this.seqT; this.seqT += spb;
      const n = (f: number, g: number, d: number, type: OscillatorType = 'triangle') => { const o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f * 1.02, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.03); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(a).connect(this.music); o.start(t); o.stop(t + d + 0.02); };
      if ([0, 3, 6, 10, 12].includes(b)) n(root / 2, 0.5, 0.22); if ([0, 6, 8, 14].includes(b) || (this.intense && b % 2 === 0)) n(root * [2, 3, 2.378, 3][(b >> 1) % 4], 0.14, 0.16);
      if (b % 4 === 2) { const q = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain(); q.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 6000; a.gain.setValueAtTime(0.09, t); a.gain.exponentialRampToValueAtTime(0.0001, t + 0.04); q.connect(f).connect(a).connect(this.music); q.start(t, Math.random() * 0.5, 0.06); }
      if (b === 4 || b === 12) n(980, 0.1, 0.035, 'sine');
    }
  }
}
export const sfx = new Sfx();
