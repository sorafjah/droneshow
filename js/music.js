// BGM：アプリの中で作って鳴らす（音楽ファイルなし）

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const STYLES = {
  wakuwaku: {
    bpm: 108,
    chords: [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]], // C G Am F
    roots: [48, 43, 45, 41],
    melody: [[76, 74, 72, 74], [74, 71, 74, 79], [72, 76, 79, 76], [77, 76, 72, 69]],
  },
};

export class Music {
  constructor() { this.ctx = null; this.timer = null; this.playing = false; }

  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      this.ctx = new AC();
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.impulse = this.makeImpulse(2.4);
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  makeImpulse(sec) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return b;
  }

  start(styleName = 'wakuwaku') {
    this.unlock();
    if (!this.ctx) return;
    clearTimeout(this.fadeTimer);
    this.stop(true);
    const ctx = this.ctx;
    this.style = STYLES[styleName] || STYLES.wakuwaku;
    this.spb = 60 / this.style.bpm;

    this.master = ctx.createGain();
    this.master.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.master.gain.exponentialRampToValueAtTime(0.8, ctx.currentTime + 1.2);
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(ctx.destination);
    this.dry = ctx.createGain(); this.dry.connect(this.master);
    const rev = ctx.createConvolver(); rev.buffer = this.impulse;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.35;
    this.wet.connect(rev); rev.connect(this.master);

    this.startTime = ctx.currentTime + 0.08;
    this.nextBeat = 0;
    this.playing = true;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  // 拍のどこにいるか（0〜1）。ハートの鼓動などに使う
  beatPhase(fallbackTime) {
    if (this.ctx && this.playing) {
      const b = (this.ctx.currentTime - this.startTime) / this.spb;
      return b < 0 ? 0 : b - Math.floor(b);
    }
    const b = fallbackTime / (60 / 108);
    return b - Math.floor(b);
  }

  schedule() {
    const ctx = this.ctx;
    while (this.startTime + this.nextBeat * this.spb < ctx.currentTime + 0.2) {
      this.playBeat(this.nextBeat, this.startTime + this.nextBeat * this.spb);
      this.nextBeat++;
    }
  }

  playBeat(b, t) {
    const st = this.style, spb = this.spb;
    const bar = Math.floor(b / 4), beat = b % 4, ci = bar % 4;
    const chord = st.chords[ci];
    if (beat === 0) this.pad(chord, t, spb * 4);
    if (bar >= 1 && (beat === 0 || beat === 2)) this.bass(st.roots[ci], t, spb * 1.8);
    if (bar >= 2) {
      const arp = [chord[0], chord[1], chord[2], chord[0] + 12, chord[2], chord[1], chord[0] + 12, chord[2] + 12];
      for (let j = 0; j < 2; j++) this.pluck(arp[(beat * 2 + j) % 8] + 12, t + j * spb / 2);
    }
    if (bar >= 4) { this.kick(t); this.hat(t + spb / 2); }
    if (bar >= 6) this.bell(st.melody[ci][beat], t);
  }

  out(node, wet = 0.3) {
    node.connect(this.dry);
    const s = this.ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(this.wet);
  }

  pad(notes, t, dur) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + 0.5);
    g.gain.setValueAtTime(0.07, t + dur - 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
    f.connect(g); this.out(g, 0.5);
    for (const n of notes) for (const det of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = mtof(n); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.5);
    }
  }

  pluck(n, t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = mtof(n);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.13, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g); this.out(g, 0.35); o.start(t); o.stop(t + 0.32);
  }

  bass(n, t, dur) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = mtof(n);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); this.out(g, 0.05); o.start(t); o.stop(t + dur + 0.05);
  }

  kick(t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(this.dry); o.start(t); o.stop(t + 0.3);
  }

  hat(t) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7000;
    g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    s.connect(f); f.connect(g); g.connect(this.dry); s.start(t); s.stop(t + 0.06);
  }

  bell(n, t) {
    const ctx = this.ctx, g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    this.out(g, 0.7);
    for (const [ratio, amp] of [[1, 1], [2.01, 0.35], [3.98, 0.12]]) {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.type = 'sine'; o.frequency.value = mtof(n) * ratio; a.gain.value = amp;
      o.connect(a); a.connect(g); o.start(t); o.stop(t + 1.5);
    }
  }

  fadeOut(sec) {
    if (!this.master) return;
    const g = this.master.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(g.value, 0.0001), now);
    g.exponentialRampToValueAtTime(0.0001, now + sec);
    clearTimeout(this.fadeTimer);
    this.fadeTimer = setTimeout(() => this.stop(true), sec * 1000 + 200);
  }

  stop(immediate) {
    clearInterval(this.timer); this.timer = null;
    this.playing = false;
    if (this.master) {
      const m = this.master;
      if (!immediate) { m.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.1); setTimeout(() => m.disconnect(), 600); }
      else m.disconnect();
      this.master = null;
    }
  }
}
