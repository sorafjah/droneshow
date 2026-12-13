// ショーの再生（3D）
import * as THREE from 'three';
import { makeShape, mulberry32 } from './shapes.js';
import { TIMING } from './show-data.js';

export const N = 1000;                 // ドローンの数（固定）
const CENTER = new THREE.Vector3(0, 55, 0);
const TILT_C = Math.cos(0.36), TILT_S = Math.sin(0.36);
const LINES = 10, PER = N / LINES, SPEED = 46, GAP = 1.7;

const ease = (e) => (e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Player {
  constructor(canvas, music) {
    this.music = music;
    this.state = 'idle';     // idle | playing | done
    this.active = true;      // 画面に出ているか
    this.onEnd = null;
    this.clock = 0; this.time = 0;

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 1, 4000);
    this.buildWorld();
    this.buildDrones();
    this.buildLines();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  buildWorld() {
    const scene = this.scene, rng = mulberry32(99);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshBasicMaterial({ color: 0x03050b }));
    ground.rotation.x = -Math.PI / 2; scene.add(ground);
    const mat = new THREE.MeshBasicMaterial({ color: 0x070a14 });
    const win = [];
    for (let i = 0; i < 70; i++) {
      const w = 10 + rng() * 22, h = 6 + rng() * 34, d = 10 + rng() * 14;
      const x = -420 + i * 12 + rng() * 6, z = -170 - rng() * 60;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(x, h / 2, z); scene.add(b);
      for (let k = 0; k < 6; k++) if (rng() < 0.6) win.push(x + (rng() - 0.5) * w * 0.8, 2 + rng() * (h - 4), z + d / 2 + 0.3);
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(win, 3));
    scene.add(new THREE.Points(wg, new THREE.PointsMaterial({ color: 0xffd27a, size: 1.6, transparent: true, opacity: 0.45 })));
    const sp = [];
    for (let i = 0; i < 700; i++) {
      const a = rng() * Math.PI * 2, el = 0.12 + rng() * 1.3, R = 1500;
      sp.push(Math.cos(a) * Math.cos(el) * R, Math.sin(el) * R, Math.sin(a) * Math.cos(el) * R);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55 })));
  }

  buildDrones() {
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3); this.bright = new Float32Array(N);
    this.from = new Float32Array(N * 3); this.fromCol = new Float32Array(N * 3); this.fromBright = new Float32Array(N);
    this.delay = new Float32Array(N); this.phase = new Float32Array(N); this.rnd = new Float32Array(N);
    const rng = mulberry32(17);
    for (let i = 0; i < N; i++) { this.phase[i] = rng() * Math.PI * 2; this.rnd[i] = rng(); }
    const geo = (this.geo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('bright', new THREE.BufferAttribute(this.bright, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSize: { value: 2.8 }, uScale: { value: 500 }, uMin: { value: 3 } },
      vertexShader: `
        attribute vec3 color; attribute float bright;
        uniform float uSize, uScale, uMin;
        varying vec3 vColor; varying float vBright;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(uSize * uScale / -mv.z, uMin);
          vColor = color; vBright = bright;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vBright;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float core = smoothstep(0.32, 0.0, r);
          float halo = exp(-r * r * 5.0) * 0.55;
          float a = (core + halo) * vBright;
          if (a < 0.01) discard;
          vec3 c = vColor * halo * 1.3 + mix(vColor, vec3(1.0), 0.55) * core;
          gl_FragColor = vec4(c * vBright, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, this.mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  // 列になって飛んでくるための、列ごとの高さ・奥行き・出発の時間
  buildLines() {
    const rng = mulberry32(23);
    const ys = Array.from({ length: LINES }, (_, l) => 28 + (l / (LINES - 1)) * 58);
    for (let i = ys.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [ys[i], ys[j]] = [ys[j], ys[i]]; }
    this.lines = ys.map((y, l) => ({ side: l % 2 ? -1 : 1, y, z: -18 + rng() * 36, delay: l * 0.16, ph: rng() * 6 }));
  }
  streamPos(i, t, out) {
    const L = this.lines[Math.floor(i / PER)], k = i % PER;
    const head = -L.side * 130 + L.side * SPEED * Math.max(0, t - L.delay);
    const x = head - L.side * k * GAP;
    out[0] = x; out[1] = L.y + Math.sin(x * 0.045 + L.ph) * 5; out[2] = L.z + Math.cos(x * 0.03 + L.ph) * 4;
    return L.side;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camDist = Math.max(43 / tanH, 60 / (tanH * this.camera.aspect));
    this.camera.updateProjectionMatrix();
    this.mat.uniforms.uScale.value = (h * this.renderer.getPixelRatio()) / (2 * tanH);
    this.mat.uniforms.uMin.value = 2.5 * this.renderer.getPixelRatio();
  }

  placeCamera() {
    const a = Math.sin(this.clock * 0.07) * 0.38, camY = 16;
    const horiz = Math.sqrt(Math.max(this.camDist ** 2 - (CENTER.y - camY) ** 2, 400));
    this.camera.position.set(Math.sin(a) * horiz, camY, Math.cos(a) * horiz);
    this.camera.lookAt(CENTER.x, CENTER.y - 2, CENTER.z);
  }

  // ---------- ショーの準備 ----------
  load(show) {
    const scenes = show.scenes.map((s) => ({ ...s, pts: makeShape(s.shape, N) }));
    const segs = []; let t = 0;
    segs.push({ type: 'launch', start: 0, dur: TIMING.launch }); t = TIMING.launch;
    scenes.forEach((s, k) => {
      const d = k === 0 ? TIMING.firstEnter : TIMING.enter;
      const enter = { type: 'enter', k, start: t, dur: d, style: s.enter };
      segs.push(enter); t += d;
      segs.push({ type: 'hold', k, start: t, dur: s.hold, enter }); t += s.hold;
      enter.enter = enter;
    });
    segs.push({ type: 'finale', start: t, dur: TIMING.finale }); t += TIMING.finale;
    this.show = { music: show.music, scenes, segs, total: t };
  }

  start() {
    this.time = 0; this.seg = null; this.segRng = mulberry32(5);
    this.state = 'playing';
    this.music.start(this.show.music);
    this.update(0);
  }
  stop() {
    this.state = 'idle';
    this.music.stop(false);
    this.bright.fill(0); this.geo.attributes.bright.needsUpdate = true;
  }

  // ---------- 割り当て（なるべく近い点へ） ----------
  mortonOrder(p) {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[i * 3 + a]); mx[a] = Math.max(mx[a], p[i * 3 + a]); }
    const spread = (v) => { v &= 1023; v = (v | (v << 16)) & 0x030000ff; v = (v | (v << 8)) & 0x0300f00f; v = (v | (v << 4)) & 0x030c30c3; return (v | (v << 2)) & 0x09249249; };
    const keys = new Array(N);
    for (let i = 0; i < N; i++) {
      const q = [0, 1, 2].map((a) => { const r = mx[a] - mn[a]; return r < 1e-3 ? 512 : Math.floor(((p[i * 3 + a] - mn[a]) / r) * 1023); });
      keys[i] = [(spread(q[1]) << 2) | (spread(q[0]) << 1) | spread(q[2]), i];
    }
    keys.sort((a, b) => a[0] - b[0]);
    return keys.map((k) => k[1]);
  }
  assign(from, to, rng) {
    const a = this.mortonOrder(from), b = this.mortonOrder(to);
    const map = new Int32Array(N);
    for (let k = 0; k < N; k++) map[a[k]] = b[k];
    const d2 = (i, j) => { const x = from[i * 3] - to[j * 3], y = from[i * 3 + 1] - to[j * 3 + 1], z = from[i * 3 + 2] - to[j * 3 + 2]; return x * x + y * y + z * z; };
    for (let it = 0; it < N * 80; it++) {
      const i = Math.floor(rng() * N), j = Math.floor(rng() * N);
      if (d2(i, map[j]) + d2(j, map[i]) < d2(i, map[i]) + d2(j, map[j])) { const t = map[i]; map[i] = map[j]; map[j] = t; }
    }
    return map;
  }

  // ---------- 形になってからの動き ----------
  motionPos(sc, idx, tm, out) {
    const p = sc.pts.pos;
    let x = p[idx * 3], y = p[idx * 3 + 1], z = p[idx * 3 + 2], b = 1;
    const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); const nx = x * c + z * s; z = -x * s + z * c; x = nx; };
    const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); const nx = x * c - y * s; y = x * s + y * c; x = nx; };
    const ramp = Math.min(1, tm / 3);   // 動きは少しずつ始める
    switch (sc.motion) {
      case 'spin': rotY(tm * 0.5); break;
      case 'swing': rotY(Math.sin(tm * 0.8) * 0.5 * ramp); break;
      case 'bank': rotZ(Math.sin(tm * 0.9) * 0.22 * ramp); rotY(Math.sin(tm * 0.45) * 0.9 * ramp); y += Math.sin(tm * 0.9) * 2 * ramp; break;
      case 'swim': z +=Math.sin(tm * 3 - x * 0.15) * (x < 0 ? -x * 0.08 : 0) * ramp; rotY(Math.sin(tm * 0.6) * 0.45 * ramp); break;
      case 'beat': { // ゆっくり2拍に1回
        const ph = (this.music.beatPos(tm) / 2) % 1;
        const pulse = ph < 0.18 ? smooth(0, 0.18, ph) : Math.exp(-(ph - 0.18) * 3.2);
        const k = 1 + 0.06 * pulse * ramp; x *= k; y *= k; z *= k; b = 0.88 + 0.12 * pulse; break;
      }
      case 'wave': { const w = Math.sin(x * 0.09 - tm * 3); y += w * 2.2 * ramp; z += Math.cos(x * 0.07 - tm * 2) * 2 * ramp; b = 1 - 0.28 * ramp * (0.5 - 0.5 * w); break; }
    }
    // 下から見上げるので、少し手前にかたむけて正面が見えるようにする
    const ty = y * TILT_C - z * TILT_S, tz = y * TILT_S + z * TILT_C;
    out[0] = x + CENTER.x; out[1] = ty + CENTER.y; out[2] = tz + CENTER.z;
    return b;
  }

  enterSeg(seg) {
    this.seg = seg;
    this.from.set(this.pos); this.fromCol.set(this.col); this.fromBright.set(this.bright);
    for (let i = 0; i < N; i++) this.delay[i] = this.segRng();
    if (seg.type === 'enter') {
      const sc = this.show.scenes[seg.k], tgt = new Float32Array(N * 3), o = [0, 0, 0];
      for (let j = 0; j < N; j++) { this.motionPos(sc, j, 0, o); tgt.set(o, j * 3); }
      this.map = this.assign(this.from, tgt, this.segRng);
    }
    if (seg.type === 'finale') this.music.fadeOut(TIMING.finale - 0.8);
  }

  update(t) {
    const { pos, col, bright, from, fromCol, fromBright, delay, phase, rnd } = this;
    const segs = this.show.segs;
    let seg = segs[segs.length - 1];
    for (const s of segs) if (t < s.start + s.dur) { seg = s; break; }
    if (seg !== this.seg) this.enterSeg(seg);
    const tl = t - seg.start, o = [0, 0, 0], s0 = [0, 0, 0];
    // ふわふわ浮いている感じ（1機ずつ少しゆれる＋全体もゆっくり上下）
    const sway = Math.sin(t * 0.45) * 1.2;
    const bob = (i, k) => { const p = phase[i]; o[0] += Math.sin(t * 0.9 + p) * 0.45 * k; o[1] += (Math.sin(t * 1.3 + p * 1.7) * 0.55 + sway) * k; o[2] += Math.cos(t * 0.8 + p) * 0.45 * k; };

    if (seg.type === 'launch') {
      for (let i = 0; i < N; i++) {
        this.streamPos(i, t, o); pos.set(o, i * 3);
        col[i * 3] = 1; col[i * 3 + 1] = 0.95; col[i * 3 + 2] = 0.85; bright[i] = 1;
      }
    } else if (seg.type === 'enter' || seg.type === 'hold') {
      const sc = this.show.scenes[seg.k], tm = t - seg.enter.start, tc = sc.pts.col;
      const lag = seg.style === 'stream' ? 0.3 : 0.35, travel = seg.dur * (1 - lag);
      for (let i = 0; i < N; i++) {
        const j = this.map[i], i3 = i * 3;
        const b = this.motionPos(sc, j, tm, o);
        if (seg.type === 'hold') {
          bob(i, 1); pos.set(o, i3);
          col[i3] = tc[j * 3]; col[i3 + 1] = tc[j * 3 + 1]; col[i3 + 2] = tc[j * 3 + 2];
          bright[i] = b * (0.93 + 0.07 * Math.sin(t * 3 + phase[i]));
          continue;
        }
        bob(i, smooth(0.5, 1, tl / seg.dur));
        const wait = delay[i] * seg.dur * lag;
        const e = Math.min(1, Math.max(0, (tl - wait) / travel));
        const ee = ease(e), arc = Math.sin(Math.PI * e);
        let fx = from[i3], fy = from[i3 + 1], fz = from[i3 + 2], x, y, z;
        switch (seg.style) {
          case 'stream': { // 列のまま進みながら、なめらかに形へ
            const side = this.streamPos(i, seg.start, s0);
            const v = side * SPEED, tw = Math.min(tl, wait);
            fx += v * tw;
            const h00 = 2 * e ** 3 - 3 * e ** 2 + 1, h10 = e ** 3 - 2 * e ** 2 + e, h01 = -2 * e ** 3 + 3 * e ** 2;
            x = h00 * fx + h10 * v * travel * 0.5 + h01 * o[0];
            y = h00 * fy + h01 * o[1]; z = h00 * fz + h01 * o[2];
            break;
          }
          case 'wind': {
            const ph = fx * 0.05 + fy * 0.04 + e * 4;
            x = fx + (o[0] - fx) * ee + arc * (12 + Math.cos(ph) * 10);
            y = fy + (o[1] - fy) * ee + arc * Math.sin(ph * 1.3) * 6;
            z = fz + (o[2] - fz) * ee + arc * Math.sin(ph) * 10;
            break;
          }
          case 'spiral': {
            x = fx + (o[0] - fx) * ee; y = fy + (o[1] - fy) * ee; z = fz + (o[2] - fz) * ee;
            const a = arc * Math.PI * 0.9, c = Math.cos(a), s = Math.sin(a), dx = x - CENTER.x, dz = z - CENTER.z;
            x = CENTER.x + dx * c + dz * s; z = CENTER.z - dx * s + dz * c; y += arc * 4;
            break;
          }
          default:
            x = fx + (o[0] - fx) * ee; y = fy + (o[1] - fy) * ee + arc * 4; z = fz + (o[2] - fz) * ee;
        }
        pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;
        const ce = smooth(0.2, 0.9, e);
        for (let a = 0; a < 3; a++) col[i3 + a] = fromCol[i3 + a] + (tc[j * 3 + a] - fromCol[i3 + a]) * ce;
        bright[i] = fromBright[i] + (b - fromBright[i]) * ce;
      }
    } else if (seg.type === 'finale') {
      // 雨がふるように、ゆったり下がりながら消えていく
      for (let i = 0; i < N; i++) {
        const i3 = i * 3, st = 0.4 + delay[i] * 3;
        const fall = (2.2 + rnd[i] * 3) * tl + 0.55 * tl * tl;
        pos[i3] = from[i3] + Math.sin(tl * 0.8 + phase[i]) * 0.6 + tl * 0.8;
        pos[i3 + 1] = from[i3 + 1] - fall;
        pos[i3 + 2] = from[i3 + 2];
        bright[i] = fromBright[i] * (1 - smooth(st, st + 3, tl));
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.bright.needsUpdate = true;

    if (t >= this.show.total + 0.4 && this.state === 'playing') {
      this.state = 'done';
      if (this.onEnd) this.onEnd();
    }
  }

  step(dt) {
    dt = Math.min(dt, 1 / 30);
    this.clock += dt;
    if (this.state === 'playing') { this.time += dt; this.update(this.time); }
    if (!this.active) return;
    this.placeCamera();
    this.renderer.render(this.scene, this.camera);
  }

  // テスト用：t秒まで早送り
  seek(t) {
    while (this.time < t) { const d = Math.min(1 / 30, t - this.time); this.time += d; this.clock += d; this.update(this.time); }
    this.placeCamera(); this.renderer.render(this.scene, this.camera);
  }
}
