// BGM：アプリの中で作って鳴らす（音楽ファイルなし）

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export const MUSIC = [
  { id: 'wakuwaku', label: 'わくわく', icon: '🎈' },
  { id: 'shittori', label: 'しっとり', icon: '🌙' },
  { id: 'omatsuri', label: 'おまつり', icon: '🏮' },
  { id: 'kirakira', label: 'きらきら', icon: '✨' },
];

const STYLES = {
  wakuwaku: {
    bpm: 108, drums: 'pop', arp: '8th', lead: 'bell', leadFrom: 6, padCut: 1100,
    chords: [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]], roots: [48, 43, 45, 41],
    melody: [[76, 74, 72, 74], [74, 71, 74, 79], [72, 76, 79, 76], [77, 76, 72, 69]],
  },
  shittori: {
    bpm: 72, drums: 'none', arp: 'slow', lead: 'bell', leadFrom: 2, padCut: 850,
    chords: [[65, 69, 72, 76], [64, 67, 71, 74], [62, 65, 69, 72], [60, 64, 67, 71]], roots: [41, 40, 38, 36],
    melody: [[81, null, 79, null], [79, null, 76, null], [77, null, 76, 74], [72, null, null, null]],
  },
  omatsuri: {
    bpm: 116, drums: 'taiko', arp: 'none', lead: 'flute', leadFrom: 2, padCut: 700,
    chords: [[62, 69, 74], [60, 67, 72], [62, 69, 74], [57, 64, 69]], roots: [50, 48, 50, 45],
    melody: [[74, 76, 79, 76], [74, 72, 69, 72], [74, 76, 79, 81], [79, 76, 74, null]],
  },
  kirakira: {
    bpm: 126, drums: 'dance', arp: '16th', lead: 'bell', leadFrom: 4, padCut: 1600,
    chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]], roots: [45, 41, 48, 43],
    melody: [[76, 79, 81, 79], [77, 76, 72, 74], [76, 79, 84, 83], [79, 74, 76, null]],
  },
};

export class Music {
  constructor() { this.ctx = null; this.timer = null; this.playing = false; this.spb = 60 / 108; }

  // ボタンを押したときに呼ぶ（iPadで音を出すため）
  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
      this.ctx = new AC();
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.impulse = this.makeImpulse(2.4);
      // 無音を一度鳴らして音の出口をひらく
      const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050);
      s.connect(this.ctx.destination); s.start(0);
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

  start(styleName) {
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

  // いま何拍目か（小数）。動きを曲に合わせるのに使う
  beatPos(fallbackTime) {
    if (this.ctx && this.playing) return Math.max(0, (this.ctx.currentTime - this.startTime) / this.spb);
    return fallbackTime / this.spb;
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
    const chord = st.chords[ci], root = st.roots[ci];
    if (beat === 0) this.pad(chord, t, spb * 4, st.padCut);

    // ベース
    if (st.drums === 'none') { if (bar >= 1 && beat === 0) this.bass(root, t, spb * 3.5, 0.26); }
    else if (bar >= 1 && (beat === 0 || beat === 2)) this.bass(root, t, spb * 1.8);

    // アルペジオ
    const arp = [chord[0], chord[1], chord[2], chord[0] + 12, chord[2], chord[1], chord[0] + 12, chord[2] + 12];
    if (st.arp === '8th' && bar >= 2) for (let j = 0; j < 2; j++) this.pluck(arp[(beat * 2 + j) % 8] + 12, t + (j * spb) / 2);
    if (st.arp === '16th' && bar >= 2) for (let j = 0; j < 4; j++) this.pluck(arp[(beat * 4 + j) % 8] + 12, t + (j * spb) / 4, 0.08, 0.16, 'square', 2400);
    if (st.arp === 'slow' && bar >= 1) this.pluck(arp[(b * 3) % 8] + 12, t, 0.12, 1.6, 'sine');

    // たいこ
    if (st.drums === 'pop' && bar >= 4) { this.kick(t); this.hat(t + spb / 2); }
    if (st.drums === 'dance' && bar >= 2) {
      this.kick(t); this.hat(t + spb / 2);
      if (bar >= 4 && (beat === 1 || beat === 3)) this.clap(t);
    }
    if (st.drums === 'taiko') {
      if (beat === 0 || beat === 2) this.taiko(t, 1);
      if (beat === 3 && bar >= 1) this.taiko(t + spb / 2, 0.7);
      if (bar >= 1 && (beat === 1 || beat === 3)) this.rim(t);
      if (bar >= 2) { this.hat(t + spb / 2, 0.03); this.hat(t, 0.02); }
    }

    // メロディー
    const n = st.melody[ci][beat];
    if (bar >= st.leadFrom && n) {
      if (st.lead === 'flute') this.flute(n, t, spb * 0.95);
      else this.bell(n, t);
    }
  }

  out(node, wet = 0.3) {
    node.connect(this.dry);
    const s = this.ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(this.wet);
  }

  pad(notes, t, dur, cut) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.6;
    const g = ctx.createGain(), v = 0.21 / notes.length;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.5);
    g.gain.setValueAtTime(v, t + dur - 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
    f.connect(g); this.out(g, 0.5);
    for (const n of notes) for (const det of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = mtof(n); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.5);
    }
  }

  pluck(n, t, vol = 0.13, dec = 0.3, type = 'triangle', cut = 0) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = mtof(n);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
    if (cut) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; o.connect(f); f.connect(g); }
    else o.connect(g);
    this.out(g, 0.35); o.start(t); o.stop(t + dec + 0.02);
  }

  bass(n, t, dur, vol = 0.32) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = mtof(n);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); this.out(g, 0.05); o.start(t); o.stop(t + dur + 0.05);
  }

  kick(t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(this.dry); o.start(t); o.stop(t + 0.3);
  }

  noiseHit(t, type, freq, vol, dec, wet = 0) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
    s.connect(f); f.connect(g);
    if (wet) this.out(g, wet); else g.connect(this.dry);
    s.start(t, Math.random() * 0.5); s.stop(t + dec + 0.02);
  }
  hat(t, vol = 0.05) { this.noiseHit(t, 'highpass', 7000, vol, 0.05); }
  clap(t) { this.noiseHit(t, 'bandpass', 1500, 0.22, 0.14, 0.3); }
  rim(t) { this.noiseHit(t, 'bandpass', 3200, 0.12, 0.04); }

  taiko(t, vol) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(100, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.3);
    g.gain.setValueAtTime(0.75 * vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g); this.out(g, 0.25); o.start(t); o.stop(t + 0.65);
    this.noiseHit(t, 'lowpass', 500, 0.35 * vol, 0.12);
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

  flute(n, t, dur) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = mtof(n);
    lfo.frequency.value = 5.5; lg.gain.value = 6; lfo.connect(lg); lg.connect(o.detune);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.1, t + 0.06);
    g.gain.setValueAtTime(0.1, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g); this.out(g, 0.5);
    o.start(t); o.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05);
    this.noiseHit(t, 'bandpass', mtof(n) * 2, 0.02, 0.08);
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
      if (!immediate) { m.gain.cancelScheduledValues(this.ctx.currentTime); m.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.1); setTimeout(() => m.disconnect(), 600); }
      else m.disconnect();
      this.master = null;
    }
  }
}
