// 形（点の集まり）を作る
// どの形も「N個の点の位置と色」を返す。中心は原点。

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

// --- 候補点からN個をなるべく均等に選ぶ（最遠点サンプリング） ---
function farthestPick(cand, ccol, M, N, rng) {
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const minD = new Float32Array(M).fill(Infinity);
  let cur = Math.floor(rng() * M);
  for (let k = 0; k < N; k++) {
    const cx = cand[cur * 3], cy = cand[cur * 3 + 1], cz = cand[cur * 3 + 2];
    pos[k * 3] = cx; pos[k * 3 + 1] = cy; pos[k * 3 + 2] = cz;
    col[k * 3] = ccol[cur * 3]; col[k * 3 + 1] = ccol[cur * 3 + 1]; col[k * 3 + 2] = ccol[cur * 3 + 2];
    let best = 0, bi = 0;
    for (let i = 0; i < M; i++) {
      const dx = cand[i * 3] - cx, dy = cand[i * 3 + 1] - cy, dz = cand[i * 3 + 2] - cz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < minD[i]) minD[i] = d;
      if (minD[i] > best) { best = minD[i]; bi = i; }
    }
    cur = bi;
  }
  return { pos, col };
}

// 大きさをそろえる（いちばん長い辺を size に）
function normalize(pos, size) {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3)
    for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], pos[i + a]); mx[a] = Math.max(mx[a], pos[i + a]); }
  const c = [0, 1, 2].map((a) => (mn[a] + mx[a]) / 2);
  const s = size / Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  for (let i = 0; i < pos.length; i += 3)
    for (let a = 0; a < 3; a++) pos[i + a] = (pos[i + a] - c[a]) * s;
}

// --- 立体の部品（表面に点を置く） ---
// 部品 = { area, weight, sample(rng) -> [x,y,z, r,g,b] }
function boxParts(cx, cy, cz, sx, sy, sz, colorFn, { skip = [] } = {}) {
  const parts = [];
  const faces = [
    ['+x', sy * sz], ['-x', sy * sz], ['+y', sx * sz], ['-y', sx * sz], ['+z', sx * sy], ['-z', sx * sy],
  ];
  for (const [f, area] of faces) {
    if (skip.includes(f)) continue;
    parts.push({
      area, weight: 1,
      sample(rng) {
        let x = cx + (rng() - 0.5) * sx, y = cy + (rng() - 0.5) * sy, z = cz + (rng() - 0.5) * sz;
        if (f === '+x') x = cx + sx / 2; if (f === '-x') x = cx - sx / 2;
        if (f === '+y') y = cy + sy / 2; if (f === '-y') y = cy - sy / 2;
        if (f === '+z') z = cz + sz / 2; if (f === '-z') z = cz - sz / 2;
        return [x, y, z, ...colorFn(x, y, z, f)];
      },
    });
  }
  return parts;
}

// z方向を向いた車輪（外側の面＋まわり）
function wheelParts(cx, cy, cz, r, w, color, hubColor) {
  const side = Math.sign(cz) || 1;
  return [
    { area: Math.PI * r * r, weight: 1.3, sample(rng) {
      const a = rng() * Math.PI * 2, rr = r * Math.sqrt(rng());
      return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, cz + side * w / 2, ...(rr < r * 0.35 ? hubColor : color)];
    } },
    { area: 2 * Math.PI * r * w, weight: 1, sample(rng) {
      const a = rng() * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz + (rng() - 0.5) * w, ...color];
    } },
  ];
}

function sphereParts(cx, cy, cz, r, color, weight = 3) {
  return [{ area: 4 * Math.PI * r * r, weight, sample(rng) {
    const u = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return [cx + s * Math.cos(a) * r, cy + u * r, cz + s * Math.sin(a) * r, ...color];
  } }];
}

function fromParts(parts, N, size, seed) {
  const rng = mulberry32(seed);
  const M = N * 7;
  const total = parts.reduce((s, p) => s + p.area * p.weight, 0);
  const cand = new Float32Array(M * 3), ccol = new Float32Array(M * 3);
  for (let i = 0; i < M; i++) {
    let r = rng() * total, p = parts[0];
    for (const q of parts) { r -= q.area * q.weight; if (r <= 0) { p = q; break; } }
    const s = p.sample(rng);
    cand.set(s.slice(0, 3), i * 3); ccol.set(s.slice(3, 6), i * 3);
  }
  const out = farthestPick(cand, ccol, M, N, rng);
  normalize(out.pos, size);
  return out;
}

// --- スタンプ ---
const STAMPS = {
  car(N) {
    const red = hex(0xff3b30), glass = hex(0x7fe3ff), tire = hex(0xc8d0dc), hub = hex(0xffffff);
    const parts = [
      ...boxParts(0, 6, 0, 40, 8, 18, () => red, { skip: ['-y'] }),
      ...boxParts(-3, 13.5, 0, 20, 7, 16, (x, y, z, f) => {
        if (f === '+y') return red;
        if (Math.abs(y - 13.5) > 2.5) return red;           // まどのわく
        if ((f === '+z' || f === '-z') && Math.abs(x + 3) < 1.2) return red; // まん中のはしら
        return glass;
      }, { skip: ['-y'] }),
      ...wheelParts(12, 3.5, 9.2, 4.2, 3, tire, hub),
      ...wheelParts(-12, 3.5, 9.2, 4.2, 3, tire, hub),
      ...wheelParts(12, 3.5, -9.2, 4.2, 3, tire, hub),
      ...wheelParts(-12, 3.5, -9.2, 4.2, 3, tire, hub),
      ...sphereParts(20.3, 7, 6, 1.4, hex(0xffe066)),
      ...sphereParts(20.3, 7, -6, 1.4, hex(0xffe066)),
      ...sphereParts(-20.3, 7, 6, 1.3, hex(0xff5a2a)),
      ...sphereParts(-20.3, 7, -6, 1.3, hex(0xff5a2a)),
    ];
    return fromParts(parts, N, 66, 11);
  },

  heart(N) {
    const rng = mulberry32(7);
    const M = N * 7;
    const cand = new Float32Array(M * 3), ccol = new Float32Array(M * 3);
    const top = hex(0xff7ab6), bottom = hex(0xff2050);
    let i = 0;
    while (i < M) {
      const x = (rng() * 2 - 1) * 1.25, y = rng() * 2.6 - 1.25;
      const v = Math.pow(x * x + y * y - 1, 3) - x * x * y * y * y;
      if (v > 0) continue;
      cand[i * 3] = x; cand[i * 3 + 1] = y; cand[i * 3 + 2] = (rng() - 0.5) * 0.12;
      const t = Math.min(1, Math.max(0, (y + 1) / 2.3));
      for (let a = 0; a < 3; a++) ccol[i * 3 + a] = bottom[a] + (top[a] - bottom[a]) * t;
      i++;
    }
    const out = farthestPick(cand, ccol, M, N, rng);
    normalize(out.pos, 58);
    return out;
  },
};

export const STAMP_IDS = Object.keys(STAMPS);

// --- 文字 ---
function makeText(text, N) {
  const rng = mulberry32(3);
  const fs = 160;
  const font = `700 ${fs}px "BIZ UDPGothic", "Hiragino Kaku Gothic ProN", sans-serif`;
  const c = document.createElement('canvas');
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 40, h = Math.ceil(fs * 1.35);
  c.width = w; c.height = h;
  g.font = font; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#fff';
  g.fillText(text, w / 2, h / 2);
  const data = g.getImageData(0, 0, w, h).data;
  const pts = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2)
    if (data[(y * w + x) * 4 + 3] > 128) pts.push(x + rng() * 2, y + rng() * 2);
  // 多すぎるときは間引く
  let M = pts.length / 2;
  const maxM = N * 9;
  const idx = Array.from({ length: M }, (_, i) => i);
  for (let i = M - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  M = Math.min(M, maxM);
  const cand = new Float32Array(M * 3), ccol = new Float32Array(M * 3);
  for (let k = 0; k < M; k++) {
    const px = pts[idx[k] * 2], py = pts[idx[k] * 2 + 1];
    cand[k * 3] = px; cand[k * 3 + 1] = h - py; cand[k * 3 + 2] = (rng() - 0.5) * 3;
    const hue = (px / w) * 300;
    ccol.set(hsl(hue, 0.95, 0.62), k * 3);
  }
  const out = farthestPick(cand, ccol, M, N, rng);
  // 横はばを100にする（文字が少ないときは高さで止める）
  normalize(out.pos, 1);
  let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
  for (let i = 0; i < N; i++) {
    mnx = Math.min(mnx, out.pos[i * 3]); mxx = Math.max(mxx, out.pos[i * 3]);
    mny = Math.min(mny, out.pos[i * 3 + 1]); mxy = Math.max(mxy, out.pos[i * 3 + 1]);
  }
  const s = Math.min(100 / (mxx - mnx), 40 / (mxy - mny));
  for (let i = 0; i < N; i++) { out.pos[i * 3] *= s; out.pos[i * 3 + 1] *= s; out.pos[i * 3 + 2] = (rng() - 0.5) * 2; }
  return out;
}

function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export function makeShape(shape, N) {
  if (shape.kind === 'stamp') return (STAMPS[shape.id] || STAMPS.heart)(N);
  if (shape.kind === 'text') return makeText(shape.text || '？', N);
  return STAMPS.heart(N);
}
