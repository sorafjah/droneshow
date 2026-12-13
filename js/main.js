import * as THREE from 'three';
import { makeShape, mulberry32 } from './shapes.js';
import { Music } from './music.js';
import { DEMO_SHOW } from './show-data.js';

const N = 1000;                       // ドローンの数（固定）
const CENTER = new THREE.Vector3(0, 55, 0);
const TEST = new URLSearchParams(location.search).has('test');

// ---------- 画面 ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 1, 4000);

// 地面と町のシルエット
{
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshBasicMaterial({ color: 0x03050b }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const rng = mulberry32(99);
  const mat = new THREE.MeshBasicMaterial({ color: 0x070a14 });
  const winPos = [];
  for (let i = 0; i < 70; i++) {
    const w = 10 + rng() * 22, h = 6 + rng() * 34, d = 10 + rng() * 14;
    const x = -420 + i * 12 + rng() * 6, z = -170 - rng() * 60;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    b.position.set(x, h / 2, z); scene.add(b);
    for (let k = 0; k < 6; k++) if (rng() < 0.6) winPos.push(x + (rng() - 0.5) * w * 0.8, 2 + rng() * (h - 4), z + d / 2 + 0.3);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(winPos, 3));
  scene.add(new THREE.Points(wg, new THREE.PointsMaterial({ color: 0xffd27a, size: 1.6, transparent: true, opacity: 0.45 })));
  // 星
  const sp = [];
  for (let i = 0; i < 700; i++) {
    const a = rng() * Math.PI * 2, el = 0.12 + rng() * 1.3, r = 1500;
    sp.push(Math.cos(a) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(a) * Math.cos(el) * r);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55 })));
}

// ドローン（光る点）
const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), bright = new Float32Array(N);
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
geo.setAttribute('bright', new THREE.BufferAttribute(bright, 1).setUsage(THREE.DynamicDrawUsage));
const droneMat = new THREE.ShaderMaterial({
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
const drones = new THREE.Points(geo, droneMat);
drones.frustumCulled = false;
scene.add(drones);

// ---------- カメラ（観客席から見上げる） ----------
let camDist = 100;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const needW = 120, needH = 86;
  camDist = Math.max((needH / 2) / tanH, (needW / 2) / (tanH * camera.aspect));
  camera.updateProjectionMatrix();
  droneMat.uniforms.uScale.value = (h * renderer.getPixelRatio()) / (2 * tanH);
  droneMat.uniforms.uMin.value = 2.5 * renderer.getPixelRatio();
}
window.addEventListener('resize', resize);
resize();

function placeCamera(t) {
  const a = Math.sin(t * 0.07) * 0.38;
  const camY = 16;
  const horiz = Math.sqrt(Math.max(camDist * camDist - (CENTER.y - camY) ** 2, 400));
  camera.position.set(Math.sin(a) * horiz, camY, Math.cos(a) * horiz);
  // 離陸のときは少し下を見て、地面のドローンが見えるようにする
  const low = state === 'title' ? 1 : state === 'playing' ? 1 - smooth(1.5, 5.5, showTime) : 0;
  camera.lookAt(CENTER.x, CENTER.y - 2 - low * 16, CENTER.z);
}

// ---------- ショーの組み立て ----------
const music = new Music();
let show = null;          // { scenes:[{...data, pts}], segs, total }
let padPos = null;

function makePads() {
  const p = new Float32Array(N * 3);
  const cols = 50, rows = Math.ceil(N / cols);
  for (let i = 0; i < N; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    p[i * 3] = (c - (cols - 1) / 2) * 1.9;
    p[i * 3 + 1] = 0.6;
    p[i * 3 + 2] = (r - (rows - 1) / 2) * 1.9 - 10;
  }
  return p;
}

function buildShow(data) {
  const scenes = data.scenes.map((s) => ({ ...s, pts: makeShape(s.shape, N) }));
  const segs = [];
  let t = 0;
  segs.push({ type: 'launch', start: 0, dur: 2.2 }); t = 2.2;
  scenes.forEach((s, k) => {
    const d = k === 0 ? 4.5 : 3.2;
    segs.push({ type: 'enter', k, start: t, dur: d, style: k === 0 ? 'rise' : s.enter }); t += d;
    segs.push({ type: 'hold', k, start: t, dur: s.hold }); t += s.hold;
  });
  segs.push({ type: 'finale', start: t, dur: 5 }); t += 5;
  return { music: data.music, scenes, segs, total: t };
}

// ---------- ドローンの割り当て（なるべく近い点へ） ----------
function mortonOrder(p) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) {
    mn[a] = Math.min(mn[a], p[i * 3 + a]); mx[a] = Math.max(mx[a], p[i * 3 + a]);
  }
  const spread = (v) => { v &= 1023; v = (v | (v << 16)) & 0x030000ff; v = (v | (v << 8)) & 0x0300f00f; v = (v | (v << 4)) & 0x030c30c3; return (v | (v << 2)) & 0x09249249; };
  const keys = new Array(N);
  for (let i = 0; i < N; i++) {
    const q = [0, 1, 2].map((a) => { const r = mx[a] - mn[a]; return r < 1e-3 ? 512 : Math.floor(((p[i * 3 + a] - mn[a]) / r) * 1023); });
    keys[i] = [(spread(q[1]) << 2) | (spread(q[0]) << 1) | spread(q[2]), i];
  }
  keys.sort((a, b) => a[0] - b[0]);
  return keys.map((k) => k[1]);
}

function assign(from, to, rng) {
  const a = mortonOrder(from), b = mortonOrder(to);
  const map = new Int32Array(N);
  for (let k = 0; k < N; k++) map[a[k]] = b[k];
  const d2 = (i, j) => { const x = from[i * 3] - to[j * 3], y = from[i * 3 + 1] - to[j * 3 + 1], z = from[i * 3 + 2] - to[j * 3 + 2]; return x * x + y * y + z * z; };
  for (let it = 0; it < N * 80; it++) {
    const i = Math.floor(rng() * N), j = Math.floor(rng() * N);
    if (d2(i, map[j]) + d2(j, map[i]) < d2(i, map[i]) + d2(j, map[j])) { const t = map[i]; map[i] = map[j]; map[j] = t; }
  }
  return map;
}

// ---------- 動き ----------
const tmp = new THREE.Vector3();
function motionPos(sc, idx, tm, out) {
  const p = sc.pts.pos;
  let x = p[idx * 3], y = p[idx * 3 + 1], z = p[idx * 3 + 2];
  let b = 1;
  switch (sc.motion) {
    case 'spin': { const a = tm * 0.5, c = Math.cos(a), s = Math.sin(a); const nx = x * c + z * s; z = -x * s + z * c; x = nx; break; }
    case 'beat': { const ph = music.beatPhase(tm); const k = 1 + 0.07 * Math.exp(-ph * 6); x *= k; y *= k; z *= k; b = 0.85 + 0.15 * Math.exp(-ph * 6); break; }
    case 'wave': { const w = Math.sin(x * 0.09 - tm * 3); y += w * 2.2; z += Math.cos(x * 0.07 - tm * 2) * 2; b = 0.72 + 0.28 * w; break; }
    case 'sway': { x += Math.sin(tm * 1.4 + y * 0.06) * 4; break; }
  }
  out.set(x + CENTER.x, y + CENTER.y, z + CENTER.z);
  return b;
}

const ease = (e) => (e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- 再生の状態 ----------
let state = 'title';      // title | playing | ended
let showTime = 0, curSeg = null;
let map = null;
const from = new Float32Array(N * 3), fromCol = new Float32Array(N * 3), fromBright = new Float32Array(N);
const delay = new Float32Array(N), phase = new Float32Array(N);
let segRng = mulberry32(1);

function resetDrones() {
  pos.set(padPos);
  for (let i = 0; i < N; i++) { col[i * 3] = 1; col[i * 3 + 1] = 1; col[i * 3 + 2] = 1; bright[i] = 0; phase[i] = Math.random() * 6.28; }
}

function enterSeg(seg) {
  curSeg = seg;
  from.set(pos); fromCol.set(col); fromBright.set(bright);
  for (let i = 0; i < N; i++) delay[i] = segRng();
  if (seg.type === 'enter') {
    const sc = show.scenes[seg.k];
    const tgt = new Float32Array(N * 3);
    for (let j = 0; j < N; j++) { motionPos(sc, j, 0, tmp); tgt[j * 3] = tmp.x; tgt[j * 3 + 1] = tmp.y; tgt[j * 3 + 2] = tmp.z; }
    map = assign(from, tgt, segRng);
  }
  if (seg.type === 'finale') music.fadeOut(4.6);
}

function update(t) {
  let seg = show.segs[show.segs.length - 1];
  for (const s of show.segs) if (t < s.start + s.dur) { seg = s; break; }
  if (seg !== curSeg) enterSeg(seg);
  const tl = t - seg.start;

  if (seg.type === 'launch') {
    for (let i = 0; i < N; i++) bright[i] = smooth(0, 0.5, tl - delay[i] * 1.5) * 0.9;
  } else if (seg.type === 'enter' || seg.type === 'hold') {
    const sc = show.scenes[seg.k];
    const enter = show.segs.find((s) => s.type === 'enter' && s.k === seg.k);
    const tm = t - enter.start;
    const tc = sc.pts.col;
    for (let i = 0; i < N; i++) {
      const j = map[i];
      const b = motionPos(sc, j, tm, tmp);
      const i3 = i * 3;
      if (seg.type === 'hold') {
        pos[i3] = tmp.x; pos[i3 + 1] = tmp.y; pos[i3 + 2] = tmp.z;
        col[i3] = tc[j * 3]; col[i3 + 1] = tc[j * 3 + 1]; col[i3 + 2] = tc[j * 3 + 2];
        bright[i] = b * (0.93 + 0.07 * Math.sin(t * 3 + phase[i]));
        continue;
      }
      const lag = seg.style === 'rise' ? 0.25 : 0.35;
      const e = Math.min(1, Math.max(0, (tl - delay[i] * seg.dur * lag) / (seg.dur * (1 - lag))));
      const ee = ease(e), arc = Math.sin(Math.PI * e);
      const fx = from[i3], fy = from[i3 + 1], fz = from[i3 + 2];
      let x, y, z;
      switch (seg.style) {
        case 'rise': {
          const ey = 1 - Math.pow(1 - Math.min(1, e / 0.75), 3);
          const exz = smooth(0.25, 1, e);
          x = fx + (tmp.x - fx) * exz; y = fy + (tmp.y - fy) * ey; z = fz + (tmp.z - fz) * exz;
          break;
        }
        case 'wind': {
          const ph = fx * 0.05 + fy * 0.04 + e * 4;
          x = fx + (tmp.x - fx) * ee + arc * (12 + Math.cos(ph) * 10);
          y = fy + (tmp.y - fy) * ee + arc * Math.sin(ph * 1.3) * 6;
          z = fz + (tmp.z - fz) * ee + arc * Math.sin(ph) * 10;
          break;
        }
        case 'spiral': {
          x = fx + (tmp.x - fx) * ee; y = fy + (tmp.y - fy) * ee; z = fz + (tmp.z - fz) * ee;
          const a = arc * Math.PI * 0.9, c = Math.cos(a), s = Math.sin(a);
          const dx = x - CENTER.x, dz = z - CENTER.z;
          x = CENTER.x + dx * c + dz * s; z = CENTER.z - dx * s + dz * c;
          y += arc * 4;
          break;
        }
        default: { // fly
          x = fx + (tmp.x - fx) * ee; y = fy + (tmp.y - fy) * ee + arc * 4; z = fz + (tmp.z - fz) * ee;
        }
      }
      pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;
      const ce = smooth(0.2, 0.9, e);
      for (let a = 0; a < 3; a++) col[i3 + a] = fromCol[i3 + a] + (tc[j * 3 + a] - fromCol[i3 + a]) * ce;
      bright[i] = fromBright[i] + (b - fromBright[i]) * ce;
    }
  } else if (seg.type === 'finale') {
    const s = Math.pow(Math.min(1, tl / seg.dur), 2);
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      const dx = from[i3] - CENTER.x, dy = from[i3 + 1] - CENTER.y, dz = from[i3 + 2] - CENTER.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      pos[i3] = from[i3] + (dx / len) * s * 14;
      pos[i3 + 1] = from[i3 + 1] + (dy / len) * s * 14 + s * 12;
      pos[i3 + 2] = from[i3 + 2] + (dz / len) * s * 14;
      bright[i] = fromBright[i] * (1 - smooth(0, 2.6, tl - delay[i] * 1.6));
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
  geo.attributes.bright.needsUpdate = true;

  if (t >= show.total + 0.6 && state === 'playing') finish();
}

// ---------- 画面の切りかえ ----------
const $ = (id) => document.getElementById(id);
const titleEl = $('title'), endEl = $('end'), quitBtn = $('quitBtn'), startBtn = $('startBtn');

function play() {
  music.unlock();
  titleEl.classList.add('hidden'); endEl.classList.add('hidden'); quitBtn.classList.remove('hidden');
  resetDrones();
  showTime = 0; curSeg = null; segRng = mulberry32(5);
  state = 'playing';
  music.start(show.music);
}
function finish() {
  state = 'ended';
  quitBtn.classList.add('hidden'); endEl.classList.remove('hidden');
}
function quit() {
  music.stop(false);
  state = 'title';
  resetDrones();
  quitBtn.classList.add('hidden'); endEl.classList.add('hidden'); titleEl.classList.remove('hidden');
}
startBtn.addEventListener('click', play);
$('againBtn').addEventListener('click', play);
quitBtn.addEventListener('click', quit);
// ダブルタップでの拡大を防ぐ
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

// ---------- ループ ----------
let clock = 0, last = performance.now();
function step(dt) {
  dt = Math.min(dt, 1 / 30);
  clock += dt;
  if (state === 'playing') { showTime += dt; update(showTime); }
  placeCamera(clock);
  renderer.render(scene, camera);
}
function loop(now) {
  step((now - last) / 1000); last = now;
  requestAnimationFrame(loop);
}

async function init() {
  try { await Promise.race([document.fonts.load('700 100px "BIZ UDPGothic"', 'ありがとう'), new Promise((r) => setTimeout(r, 3000))]); } catch (e) {}
  padPos = makePads();
  show = buildShow(DEMO_SHOW);
  resetDrones();
  startBtn.disabled = false; startBtn.textContent = '▶ スタート';
  window.__G.ready = true;
}

// テスト用
window.__G = {
  ready: false,
  get state() { return state; }, get time() { return showTime; }, get total() { return show && show.total; },
  start: play,
  seek(t) { // t秒まで早送り（テスト用）
    if (state !== 'playing') play();
    while (showTime < t) { const d = Math.min(1 / 30, t - showTime); showTime += d; update(showTime); }
    placeCamera(clock); renderer.render(scene, camera);
  },
  step,
};

init();
if (!TEST) requestAnimationFrame(loop);
else step(0);
