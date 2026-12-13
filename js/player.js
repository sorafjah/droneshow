// ショーの再生（3D）
import * as THREE from 'three';
import { makeShape, mulberry32 } from './shapes.js';
import { TIMING } from './show-data.js';

export const N = 1000;                 // ドローンの数（固定）
const CENTER = new THREE.Vector3(0, 55, 0);
const TILT_C = Math.cos(0.36), TILT_S = Math.sin(0.36);   // 見上げても正面が見えるように手前へかたむける
const LINES = 25, PER = N / LINES, GAP = 4.4, X0 = 95, SPEED = 42, BRAKE = 3.0;   // 列：本数・1本の数・間隔・出発位置・速さ・ブレーキにかける秒数

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Player {
  constructor(canvas, music) {
    this.music = music;
    this.state = 'idle';     // idle | playing | done
    this.active = true;      // 画面に出ているか
    this.onEnd = null;
    this.clock = 0; this.time = 0;
    this.cur = null; this.seg = null;

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x04060f, 1);
    // 夜空は画面の後ろの絵ではなく、描画の中に入れる（光のまわりが黒くぬけないように）
    const sky = document.createElement('canvas'); sky.width = 4; sky.height = 256;
    const sg = sky.getContext('2d'), gr = sg.createLinearGradient(0, 0, 0, 256);
    for (const [o, c] of window.__SKY || [[0, '#04060f'], [0.7, '#0c1230'], [1, '#1a2142']]) gr.addColorStop(o, c);
    sg.fillStyle = gr; sg.fillRect(0, 0, 4, 256);
    this.skyTex = new THREE.CanvasTexture(sky); this.skyTex.colorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene(); this.scene.background = this.skyTex;
    this.camera = new THREE.PerspectiveCamera(50, 1, 1, 4000);
    this.buildWorld();
    this.buildDrones();
    this.lines = [];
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
    const f3 = () => new Float32Array(N * 3), f1 = () => new Float32Array(N);
    this.pos = f3(); this.col = f3(); this.bright = f1();
    this.fromCol = f3(); this.fromBright = f1();
    this.P0 = f3(); this.T0 = f3(); this.A0 = f3(); this.P1 = f3(); this.T1 = f3(); this.A1 = f3();   // なめらかな道すじ（出発・到着の位置・速さ・加速）
    this.td = f1(); this.te = f1();                                     // 列を離れる時刻・形に着く時刻
    this.phase = f1(); this.rnd = f1();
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

  // 列になって飛んでくる：左右から、一定の速さで進み、1機ずつ行き先の手前で減速して形に入る（止まらない）
  streamPos(i, t, out) {
    const L = this.lines[Math.floor(i / PER)], k = i % PER;
    const x = -L.side * (X0 + k * GAP) + L.side * SPEED * (t - L.delay);   // 最初から動いている（止まって待つ光はない）
    out[0] = x;
    out[1] = L.y + Math.sin(x * 0.045 + L.ph) * 2.5 + (this.rnd[i] - 0.5) * 1;
    out[2] = L.z + Math.cos(x * 0.03 + L.ph) * 3;
  }

  // 三々五々：1機ずつ、地上や左右の画面の外のばらばらの場所から、ばらばらの時刻に飛びたち、まっすぐ行き先へ。行き先の手前でブレーキ
  scatterPos(i, t, out) {
    const S = this.sc[i], w = S.w, a = Math.min(S.L, S.dB + SPEED * S.v * (S.td - t));   // 飛びたつまでは、地上の出発点にいる（消灯）
    out[0] = S.tx - w[0] * a; out[1] = S.ty - w[1] * a; out[2] = S.tz - w[2] * a;
  }

  planScatter(sc) {
    sc.t0 = 0;
    const o = [0, 0, 0], rng = mulberry32(57);
    this.sc = new Array(N);
    const map = new Int32Array(N), td = new Float32Array(N), dB0 = 0.55 * SPEED * BRAKE;
    let end = 0;
    for (let i = 0; i < N; i++) {
      this.motionPos(sc, i, 0, o); map[i] = i;
      const m = rng(), side = rng() < 0.5 ? -1 : 1;
      const g = m < 0.5 ? [o[0] * 0.5 + (rng() - 0.5) * 100, 1.5, -70 + rng() * 130]          // 地上の出発点
        : [side * (135 + rng() * 25), 6 + rng() * 60, -45 + rng() * 85];                      // 左右の画面の外の出発点
      const d = [o[0] - g[0], o[1] - g[1], o[2] - g[2]], L = Math.hypot(...d), w = d.map((x) => x / L);
      const v = m < 0.5 ? 0.6 + rng() * 0.35 : 0.85 + rng() * 0.4;                // 速さのちがい
      const dB = Math.min(dB0 * v, 0.6 * L), tl = 0.3 + rng() * 4.8;          // 飛びたつ時刻（ばらばら）
      const tdi = tl + (L - dB) / (SPEED * v);
      this.sc[i] = { tx: o[0], ty: o[1], tz: o[2], w, v, dB, L, tl, td: tdi };
      td[i] = tdi; end = Math.max(end, tdi + BRAKE);
    }
    return { map, td, dur: end + 0.3 };
  }

  // 最初の形に合わせて、列の割り当てと「どこで減速を始めるか」を決める
  // 形を下から40機ずつの「段」に分け、1本の列が1段になる。段の中は、先頭が進行方向のいちばん先へ。
  planStream(sc) {
    sc.t0 = 0;
    const o = [0, 0, 0], tg = new Float32Array(N * 3);
    for (let j = 0; j < N; j++) { this.motionPos(sc, j, 0, o); tg.set(o, j * 3); }
    const idx = Array.from({ length: N }, (_, j) => j).sort((a, b) => tg[a * 3 + 1] - tg[b * 3 + 1]);
    const rows = []; let maxAbs = 1;
    for (let r = 0; r < LINES; r++) {
      const ch = idx.slice(r * PER, (r + 1) * PER).sort((a, b) => tg[a * 3] - tg[b * 3]);
      let ym = 0; for (const j of ch) ym += tg[j * 3 + 1];
      ch.ym = ym / PER; maxAbs = Math.max(maxAbs, Math.abs(ch.ym - CENTER.y));
      rows.push(ch);
    }
    const scale = Math.min(1.7, 36 / maxAbs);                   // 列どうしの上下の間隔を少し広げる
    const rng = mulberry32(23);
    this.lines = rows.map((ch, r) => ({ side: r % 2 ? -1 : 1, y: Math.max(12, CENTER.y + (ch.ym - CENTER.y) * scale), z: -22 + rng() * 44, delay: r * 0.05, ph: rng() * 6 }));
    const map = new Int32Array(N), td = new Float32Array(N), dB = 0.55 * SPEED * BRAKE;   // ブレーキを始める手前の距離
    let end = 0;
    rows.forEach((ch, r) => {
      const L = this.lines[r];
      for (let k = 0; k < PER; k++) {
        const i = r * PER + k, j = L.side > 0 ? ch[PER - 1 - k] : ch[k];
        map[i] = j;
        td[i] = L.delay + (L.side * (tg[j * 3] - CENTER.x) - dB + X0 + k * GAP) / SPEED;
        end = Math.max(end, td[i] + BRAKE);
      }
    });
    return { map, td, dur: end + 0.3 };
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
    this.scatter = show.opening === 'scatter';
    this.plan = this.scatter ? this.planScatter(scenes[0]) : this.planStream(scenes[0]);
    const segs = []; let t = 0;
    scenes.forEach((s, k) => {
      const d = k === 0 ? this.plan.dur : TIMING.enter;
      segs.push({ type: 'enter', k, start: t, dur: d, style: s.enter }); t += d;
      segs.push({ type: 'hold', k, start: t, dur: s.hold }); t += s.hold;
    });
    segs.push({ type: 'finale', start: t, dur: TIMING.finale }); t += TIMING.finale;
    this.show = { music: show.music, scenes, segs, total: t };
  }

  start() {
    this.time = 0; this.seg = null; this.cur = null; this.segRng = mulberry32(5);
    this.state = 'playing';
    for (let i = 0; i < N; i++) { this.col[i * 3] = 1; this.col[i * 3 + 1] = 0.95; this.col[i * 3 + 2] = 0.85; this.bright[i] = 1; }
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
    tm = Math.max(0, tm);
    let x = p[idx * 3], y = p[idx * 3 + 1], z = p[idx * 3 + 2], b = 1;
    const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); const nx = x * c + z * s; z = -x * s + z * c; x = nx; };
    const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); const nx = x * c - y * s; y = x * s + y * c; x = nx; };
    const ramp = Math.min(1, tm / 3);   // 動きは少しずつ始める
    switch (typeof sc.motion === 'string' ? sc.motion : (sc.motion && sc.motion.preset) || 'none') {
      case 'spin': rotY(0.5 * (tm + 1.5 * (Math.exp(-tm / 1.5) - 1))); break;   // 回りはじめはゆっくり
      case 'swing': rotY(Math.sin(tm * 0.8) * 0.5 * ramp); break;
      case 'bank': rotZ(Math.sin(tm * 0.9) * 0.22 * ramp); rotY(Math.sin(tm * 0.45) * 0.35 * ramp); y += Math.sin(tm * 0.9) * 2 * ramp; break;
      case 'swim': z += Math.sin(tm * 3 - x * 0.15) * (x < 0 ? -x * 0.08 : 0) * ramp; rotY(Math.sin(tm * 0.6) * 0.45 * ramp); break;
      case 'beat': { // ゆっくり2拍に1回
        const ph = ((tm + (sc.t0 || 0)) / this.music.spb / 2) % 1;   // ショー開始からの時間だけで決める（先の位置を前もって計算しても、ずれない）
        const pulse = (ph < 0.18 ? smooth(0, 0.18, ph) : Math.exp(-3.2 * (ph - 0.18) ** 2 / (ph - 0.18 + 0.12))) - 0.1013 * ph;   // 周期の終わりでちょうど0にもどる
        const k = 1 + 0.06 * pulse * ramp; x *= k; y *= k; z *= k; b = 0.88 + 0.12 * pulse; break;
      }
      case 'wave': { const w = Math.sin(x * 0.09 - tm * 3); y += w * 2.2 * ramp; z += Math.cos(x * 0.07 - tm * 2) * 2 * ramp; b = 1 - 0.28 * ramp * (0.5 - 0.5 * w); break; }
    }
    // 道すじ（時間にそって 位置・向き・大きさ・明るさが変わる）
    if (sc.motion && sc.motion.path && !(sc.pts.still && sc.pts.still[idx])) {
      const k = this.pathAt(sc, tm);
      x *= k.s; y *= k.s; z *= k.s;
      let c = Math.cos(k.rz), s = Math.sin(k.rz); [x, y] = [x * c - y * s, x * s + y * c];   // 機首の上げ下げ
      c = Math.cos(k.rx); s = Math.sin(k.rx); [y, z] = [y * c - z * s, y * s + z * c];          // 横だおし
      c = Math.cos(k.ry); s = Math.sin(k.ry); [x, z] = [x * c + z * s, -x * s + z * c];         // 向き
      x += k.x; y += k.y; z += k.z; b *= k.b;
    }
    // 下から見上げるので、少し手前にかたむけて正面が見えるようにする
    const ty = y * TILT_C - z * TILT_S, tz = y * TILT_S + z * TILT_C;
    out[0] = x + CENTER.x; out[1] = ty + CENTER.y; out[2] = tz + CENTER.z;
    return b;
  }

  // 道すじのその時刻の値（なめらかな曲線でつなぐ）。キーの t は「形になっている時間」の 0〜1
  pathAt(sc, tm) {
    if (sc._pk === tm) return sc._pv;
    if (!sc._keys) {
      const d = Math.PI / 180, n = (v, def) => (Number.isFinite(+v) ? +v : def);
      sc._keys = sc.motion.path.map((q) => ({ t: n(q.t, 0), x: n(q.x, 0), y: n(q.y, 0), z: n(q.z, 0), rx: n(q.rx, 0) * d, ry: n(q.ry, 0) * d, rz: n(q.rz, 0) * d, s: n(q.s, 1), b: n(q.b, 1) })).sort((a, b) => a.t - b.t);
    }
    const K = sc._keys, len = Math.max(0.5, sc.hold || 5);
    const u = Math.min(1, Math.max(0, (tm - (sc.lead || 0)) / len));
    let i = 0; while (i < K.length - 2 && u > K[i + 1].t) i++;
    const a = K[Math.max(0, i - 1)], p = K[i], q = K[Math.min(K.length - 1, i + 1)], r = K[Math.min(K.length - 1, i + 2)];
    const f = K.length < 2 || q.t <= p.t ? 0 : Math.min(1, Math.max(0, (u - p.t) / (q.t - p.t)));
    const f2 = f * f, f3 = f2 * f, v = {};
    for (const key of ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'b'])
      v[key] = 0.5 * (2 * p[key] + (q[key] - a[key]) * f + (2 * a[key] - 5 * p[key] + 4 * q[key] - r[key]) * f2 + (3 * p[key] - a[key] - 3 * q[key] + r[key]) * f3);
    v.s = Math.max(0.05, v.s); v.b = Math.min(1.2, Math.max(0, v.b));
    sc._pk = tm; sc._pv = v;
    return v;
  }

  // 空中でふわふわ浮いている感じ（1機ずつ少しゆれる＋全体もゆっくり上下）
  bob(i, t, o) {
    const p = this.phase[i];
    o[0] += Math.sin(t * 0.9 + p) * 0.45;
    o[1] += Math.sin(t * 1.3 + p * 1.7) * 0.55 + Math.sin(t * 0.45) * 1.2;
    o[2] += Math.cos(t * 0.8 + p) * 0.45;
  }

  // 場面 sc の中での i番目のドローンの位置（t0 = その場面が始まった時刻）。明るさを返す
  placeIn(sc, map, t0, i, t, out) {
    const b = this.motionPos(sc, map[i], t - t0, out);
    this.bob(i, t, out);
    return b;
  }

  // ---------- 場面のきりかえ ----------
  // 前の動きの続きから、次の形の動きの続きへ「速さも加速も切れ目なく」つなぐ（5次のエルミート曲線）
  enterSeg(seg) {
    this.seg = seg;
    this.fromCol.set(this.col); this.fromBright.set(this.bright);
    if (seg.type === 'finale') { this.music.fadeOut(TIMING.finale - 1); return; }
    if (seg.type !== 'enter') return;

    const prev = this.cur, sc = this.show.scenes[seg.k], stream = seg.style === 'stream';
    const tEnd = seg.start + seg.dur;
    const t0 = stream ? tEnd : seg.start;          // 形の動きが始まる時刻（列のときは、全員そろってから）
    sc.t0 = t0; sc.lead = stream ? 0 : seg.dur;
    const oldFn = prev ? (i, t, o) => this.placeIn(prev.sc, prev.map, prev.t0, i, t, o) : (i, t, o) => (this.scatter ? this.scatterPos(i, t, o) : this.streamPos(i, t, o));
    const o = [0, 0, 0];
    let map;
    if (stream) {
      map = this.plan.map;
      for (let i = 0; i < N; i++) { this.td[i] = this.plan.td[i]; this.te[i] = this.plan.td[i] + BRAKE; }
    } else {
      const from = new Float32Array(N * 3), tgt = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) { oldFn(i, seg.start, o); from.set(o, i * 3); }
      for (let j = 0; j < N; j++) { this.motionPos(sc, j, 0, o); tgt.set(o, j * 3); }
      map = this.assign(from, tgt, this.segRng);
      // 出発の順番：まとまりのある順番（下から／左から／まん中から）
      const key = new Float32Array(N); let mn = 1e9, mx = -1e9;
      for (let i = 0; i < N; i++) {
        const x = from[i * 3] - CENTER.x, y = from[i * 3 + 1] - CENTER.y, z = from[i * 3 + 2] - CENTER.z;
        key[i] = seg.style === 'wind' ? x : seg.style === 'spiral' ? Math.hypot(x, z) : y;
        mn = Math.min(mn, key[i]); mx = Math.max(mx, key[i]);
      }
      for (let i = 0; i < N; i++) {
        const c = 0.8 * ((key[i] - mn) / (mx - mn + 1e-6)) + 0.2 * this.segRng();
        this.td[i] = seg.start + 0.3 * seg.dur * c; this.te[i] = tEnd;
      }
    }
    this.cur = { sc, map, t0 }; this.oldFn = oldFn;
    const newFn = (i, t, o2) => this.placeIn(sc, map, t0, i, t, o2);

    const h = 0.03, A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const td = this.td[i], te = this.te[i], D = te - td, i3 = i * 3;
      oldFn(i, td, A); oldFn(i, td - h, B); oldFn(i, td + h, C);
      for (let a = 0; a < 3; a++) {
        this.P0[i3 + a] = A[a];
        this.T0[i3 + a] = ((C[a] - B[a]) / (2 * h)) * D;
        this.A0[i3 + a] = ((C[a] - 2 * A[a] + B[a]) / (h * h)) * D * D;
      }
      newFn(i, te, A); newFn(i, te - h, B); newFn(i, te + h, C);
      for (let a = 0; a < 3; a++) {
        this.P1[i3 + a] = A[a];
        this.T1[i3 + a] = ((C[a] - B[a]) / (2 * h)) * D;
        this.A1[i3 + a] = ((C[a] - 2 * A[a] + B[a]) / (h * h)) * D * D;
      }
      // 速さ・加速が大きすぎて道すじが大きくふくらまないように、おさえる
      const dist = Math.hypot(this.P1[i3] - this.P0[i3], this.P1[i3 + 1] - this.P0[i3 + 1], this.P1[i3 + 2] - this.P0[i3 + 2]);
      for (const [T, lim] of [[this.T0, 2 * dist + 10], [this.T1, 2 * dist + 10], [this.A0, 3 * dist + 20], [this.A1, 3 * dist + 20]]) {
        const len = Math.hypot(T[i3], T[i3 + 1], T[i3 + 2]);
        if (len > lim) { const k = lim / len; T[i3] *= k; T[i3 + 1] *= k; T[i3 + 2] *= k; }
      }
    }
  }

  update(t) {
    const segs = this.show.segs;
    let seg = segs[segs.length - 1];
    for (const s of segs) if (t < s.start + s.dur) { seg = s; break; }
    if (seg !== this.seg) this.enterSeg(seg);
    const { pos, col, bright, phase, rnd } = this;
    const tl = t - seg.start, o = [0, 0, 0];

    if (seg.type === 'enter') {
      const { sc, map, t0 } = this.cur, tc = sc.pts.col, { P0, T0, A0, P1, T1, A1, td, te, fromCol, fromBright } = this;
      for (let i = 0; i < N; i++) {
        const j = map[i], i3 = i * 3;
        if (t < td[i]) { this.oldFn(i, t, o); pos[i3] = o[0]; pos[i3 + 1] = o[1]; pos[i3 + 2] = o[2]; if (seg.style === 'stream') bright[i] = this.scatter ? smooth(this.sc[i].tl, this.sc[i].tl + 1.2, t) : smooth(0, 2.2, t); continue; }  // まだ出発前：前の動きをつづける（列のときは、消灯から じわっと点灯）
        const tw = 0.93 + 0.07 * Math.sin(t * 3 + phase[i]);
        if (t >= te[i]) {                                // もう着いた：形の中の動きに合流
          const b = this.placeIn(sc, map, t0, i, t, o);
          pos[i3] = o[0]; pos[i3 + 1] = o[1]; pos[i3 + 2] = o[2];
          col[i3] = tc[j * 3]; col[i3 + 1] = tc[j * 3 + 1]; col[i3 + 2] = tc[j * 3 + 2]; bright[i] = b * tw;
          continue;
        }
        const b = this.motionPos(sc, j, t - t0, o) * tw;
        const u = (t - td[i]) / (te[i] - td[i]), u2 = u * u, u3 = u2 * u, u4 = u3 * u, u5 = u4 * u;
        // 5次のエルミート：位置・速さ・加速が、出発と到着でぴったりつながる
        const h0 = 1 - 10 * u3 + 15 * u4 - 6 * u5, h1 = u - 6 * u3 + 8 * u4 - 3 * u5, h2 = 0.5 * u2 - 1.5 * u3 + 1.5 * u4 - 0.5 * u5;
        const g0 = 10 * u3 - 15 * u4 + 6 * u5, g1 = -4 * u3 + 7 * u4 - 3 * u5, g2 = 0.5 * u3 - u4 + 0.5 * u5;
        const arc = 64 * u3 * (1 - u) * (1 - u) * (1 - u);       // 0→1→0（はじめと終わりで速さも加速もゼロ）
        let x = h0 * P0[i3] + h1 * T0[i3] + h2 * A0[i3] + g0 * P1[i3] + g1 * T1[i3] + g2 * A1[i3];
        let y = h0 * P0[i3 + 1] + h1 * T0[i3 + 1] + h2 * A0[i3 + 1] + g0 * P1[i3 + 1] + g1 * T1[i3 + 1] + g2 * A1[i3 + 1];
        let z = h0 * P0[i3 + 2] + h1 * T0[i3 + 2] + h2 * A0[i3 + 2] + g0 * P1[i3 + 2] + g1 * T1[i3 + 2] + g2 * A1[i3 + 2];
        if (seg.style === 'wind') {
          const ph = P0[i3] * 0.05 + P0[i3 + 1] * 0.04 + u * 4;
          x += arc * (12 + Math.cos(ph) * 10); y += arc * Math.sin(ph * 1.3) * 6; z += arc * Math.sin(ph) * 10;
        } else if (seg.style === 'spiral') {
          const a = arc * Math.PI * 0.9, c = Math.cos(a), s = Math.sin(a), dx = x - CENTER.x, dz = z - CENTER.z;
          x = CENTER.x + dx * c + dz * s; z = CENTER.z - dx * s + dz * c; y += arc * 4;
        } else if (seg.style === 'fly') y += arc * 4;
        pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;
        const ce = smooth(0.1, 0.9, u);
        for (let a = 0; a < 3; a++) col[i3 + a] = fromCol[i3 + a] + (tc[j * 3 + a] - fromCol[i3 + a]) * ce;
        bright[i] = fromBright[i] + (b - fromBright[i]) * ce;
      }
    } else if (seg.type === 'hold') {
      const { sc, map, t0 } = this.cur, tc = sc.pts.col;
      for (let i = 0; i < N; i++) {
        const j = map[i], i3 = i * 3;
        const b = this.placeIn(sc, map, t0, i, t, o);
        pos[i3] = o[0]; pos[i3 + 1] = o[1]; pos[i3 + 2] = o[2];
        col[i3] = tc[j * 3]; col[i3 + 1] = tc[j * 3 + 1]; col[i3 + 2] = tc[j * 3 + 2];
        bright[i] = b * (0.93 + 0.07 * Math.sin(t * 3 + phase[i]));
      }
    } else if (seg.type === 'finale') {
      // 形はその場にのこして、1機ずつ ゆっくりフェードアウト（少しだけ外へひろがる）
      const { sc, map, t0 } = this.cur, e = smooth(0, 1, tl / seg.dur);
      for (let i = 0; i < N; i++) {
        const i3 = i * 3;
        const b = this.placeIn(sc, map, t0, i, t, o);
        const dx = o[0] - CENTER.x, dy = o[1] - CENTER.y, dz = o[2] - CENTER.z, len = Math.hypot(dx, dy, dz) || 1, dr = e * 3.5;
        pos[i3] = o[0] + (dx / len) * dr; pos[i3 + 1] = o[1] + (dy / len) * dr + e * 2.5; pos[i3 + 2] = o[2] + (dz / len) * dr;
        const k = smooth(rnd[i] * (seg.dur - 3.4), rnd[i] * (seg.dur - 3.4) + 2.8, tl);   // 1機ずつ、時間をずらして ゆっくり消えていく
        bright[i] = b * (0.93 + 0.07 * Math.sin(t * 3 + phase[i])) * (1 - k);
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
