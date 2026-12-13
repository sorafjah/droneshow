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
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------- 候補点からN個をなるべく均等に選ぶ ----------
function farthestPick(cand, ccol, M, N, rng) {
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), src = new Int32Array(N);
  const minD = new Float32Array(M).fill(Infinity);
  let cur = Math.floor(rng() * M);
  for (let k = 0; k < N; k++) {
    const cx = cand[cur * 3], cy = cand[cur * 3 + 1], cz = cand[cur * 3 + 2];
    pos[k * 3] = cx; pos[k * 3 + 1] = cy; pos[k * 3 + 2] = cz; src[k] = cur;
    col[k * 3] = ccol[cur * 3]; col[k * 3 + 1] = ccol[cur * 3 + 1]; col[k * 3 + 2] = ccol[cur * 3 + 2];
    let best = -1, bi = 0;
    for (let i = 0; i < M; i++) {
      const dx = cand[i * 3] - cx, dy = cand[i * 3 + 1] - cy, dz = cand[i * 3 + 2] - cz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < minD[i]) minD[i] = d;
      if (minD[i] > best) { best = minD[i]; bi = i; }
    }
    cur = bi;
  }
  return { pos, col, src };
}

function bounds(pos) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3)
    for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], pos[i + a]); mx[a] = Math.max(mx[a], pos[i + a]); }
  return { mn, mx };
}
// いちばん長い辺を size に
function normalize(pos, size) {
  const { mn, mx } = bounds(pos);
  const c = [0, 1, 2].map((a) => (mn[a] + mx[a]) / 2);
  const s = size / Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) pos[i + a] = (pos[i + a] - c[a]) * s;
}
// 横 maxW・縦 maxH におさめる（平たい形用）
function fit(pos, maxW, maxH) {
  const { mn, mx } = bounds(pos);
  const c = [0, 1, 2].map((a) => (mn[a] + mx[a]) / 2);
  const s = Math.min(maxW / Math.max(mx[0] - mn[0], 1e-6), maxH / Math.max(mx[1] - mn[1], 1e-6));
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) pos[i + a] = (pos[i + a] - c[a]) * s;
}

// ---------- 立体の部品（表面に点を置く） ----------
// 部品 = { area, weight, sample(rng) -> [x,y,z, r,g,b] }
const C = (c) => (typeof c === 'function' ? c : () => c);

function box(cx, cy, cz, sx, sy, sz, color, skip = []) {
  const cf = C(color), parts = [];
  const faces = [['+x', sy * sz], ['-x', sy * sz], ['+y', sx * sz], ['-y', sx * sz], ['+z', sx * sy], ['-z', sx * sy]];
  for (const [f, area] of faces) {
    if (skip.includes(f)) continue;
    parts.push({ area, weight: 1, sample(r) {
      let x = cx + (r() - 0.5) * sx, y = cy + (r() - 0.5) * sy, z = cz + (r() - 0.5) * sz;
      if (f === '+x') x = cx + sx / 2; if (f === '-x') x = cx - sx / 2;
      if (f === '+y') y = cy + sy / 2; if (f === '-y') y = cy - sy / 2;
      if (f === '+z') z = cz + sz / 2; if (f === '-z') z = cz - sz / 2;
      return [x, y, z, ...cf(x, y, z, f)];
    } });
  }
  return parts;
}

// だ円体（rot = z軸まわりの回転）
function ellipsoid(cx, cy, cz, rx, ry, rz, color, weight = 1, rot = 0) {
  const cf = C(color), p = 1.6;
  const area = 4 * Math.PI * Math.pow((Math.pow(rx * ry, p) + Math.pow(rx * rz, p) + Math.pow(ry * rz, p)) / 3, 1 / p);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  return [{ area, weight, sample(r) {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const lx = s * Math.cos(a) * rx, ly = u * ry, lz = s * Math.sin(a) * rz;
    const x = cx + lx * cr - ly * sr, y = cy + lx * sr + ly * cr, z = cz + lz;
    return [x, y, z, ...cf(x, y, z, lx / rx, ly / ry, lz / rz)];
  } }];
}
const sphere = (cx, cy, cz, r, color, weight = 1) => ellipsoid(cx, cy, cz, r, r, r, color, weight);

// 円柱（axis: 'x'|'y'|'z'、caps: ふたをつける）
function cylinder(cx, cy, cz, r, h, axis, color, { caps = false, weight = 1 } = {}) {
  const cf = C(color);
  const put = (a, b, c) => (axis === 'x' ? [cx + c, cy + a, cz + b] : axis === 'y' ? [cx + a, cy + c, cz + b] : [cx + a, cy + b, cz + c]);
  const parts = [{ area: 2 * Math.PI * r * h, weight, sample(rr) {
    const t = rr() * Math.PI * 2, p = put(Math.cos(t) * r, Math.sin(t) * r, (rr() - 0.5) * h);
    return [...p, ...cf(...p)];
  } }];
  if (caps) for (const sgn of [-1, 1]) parts.push({ area: Math.PI * r * r, weight, sample(rr) {
    const t = rr() * Math.PI * 2, q = r * Math.sqrt(rr()), p = put(Math.cos(t) * q, Math.sin(t) * q, (sgn * h) / 2);
    return [...p, ...cf(...p)];
  } });
  return parts;
}

// y方向のとんがり（dir=1で上向き）。(cx,cy,cz)が底の中心
function cone(cx, cy, cz, r, h, color, dir = 1, weight = 1) {
  const cf = C(color);
  return [{ area: Math.PI * r * Math.hypot(r, h), weight, sample(rr) {
    const u = 1 - Math.sqrt(rr()), t = rr() * Math.PI * 2, q = r * (1 - u);
    const x = cx + Math.cos(t) * q, y = cy + dir * u * h, z = cz + Math.sin(t) * q;
    return [x, y, z, ...cf(x, y, z, u)];
  } }];
}

// 三角形（うすい板）
function tri(a, b, c, color, weight = 1) {
  const cf = C(color);
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return [{ area: Math.hypot(...cr) / 2, weight, sample(r) {
    let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const p = [0, 1, 2].map((k) => a[k] + e1[k] * u + e2[k] * v);
    return [...p, ...cf(...p)];
  } }];
}
// 平行四辺形
function quad(a, b, d, color, weight = 1) {
  const cf = C(color);
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return [{ area: Math.hypot(...cr), weight, sample(r) {
    const u = r(), v = r(); const p = [0, 1, 2].map((k) => a[k] + e1[k] * u + e2[k] * v);
    return [...p, ...cf(...p)];
  } }];
}

// y軸まわりの回転体。radiusFn(u) u=0(下)〜1(上)
function revolve(cx, cy, cz, h, radiusFn, color, weight = 1) {
  const cf = C(color); let rmax = 0, area = 0;
  for (let i = 0; i <= 40; i++) { const rr = radiusFn(i / 40); rmax = Math.max(rmax, rr); area += 2 * Math.PI * rr * (h / 40); }
  return [{ area, weight, sample(r) {
    let u; do { u = r(); } while (r() * rmax > radiusFn(u));
    const t = r() * Math.PI * 2, q = radiusFn(u);
    const x = cx + Math.cos(t) * q, y = cy + u * h, z = cz + Math.sin(t) * q;
    return [x, y, z, ...cf(x, y, z, u, r)];
  } }];
}

// 部品ぜんたいを回す（roll: 長い軸まわり, pitch: 機首の上げ下げ, yaw: 左右の向き）
function turn(parts, roll, pitch, yaw) {
  const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  return parts.map((p) => ({ ...p, sample(r) {
    const s = p.sample(r); let [x, y, z] = s;
    [y, z] = [y * cr - z * sr, y * sr + z * cr];
    [x, y] = [x * cp - y * sp, x * sp + y * cp];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    return [x, y, z, s[3], s[4], s[5]];
  } }));
}

function fromParts(parts, N, size, seed) {
  const rng = mulberry32(seed);
  const M = N * 7;
  const total = parts.reduce((s, p) => s + p.area * p.weight, 0);
  const cand = new Float32Array(M * 3), ccol = new Float32Array(M * 3), cst = new Uint8Array(M);
  for (let i = 0; i < M; i++) {
    let r = rng() * total, p = parts[parts.length - 1];
    for (const q of parts) { r -= q.area * q.weight; if (r <= 0) { p = q; break; } }
    const s = p.sample(rng);
    cand[i * 3] = s[0]; cand[i * 3 + 1] = s[1]; cand[i * 3 + 2] = s[2];
    ccol[i * 3] = s[3]; ccol[i * 3 + 1] = s[4]; ccol[i * 3 + 2] = s[5];
    if (p.still) cst[i] = 1;
  }
  const out = farthestPick(cand, ccol, M, N, rng);
  normalize(out.pos, size);
  if (parts.some((p) => p.still)) { out.still = new Uint8Array(N); for (let k = 0; k < N; k++) out.still[k] = cst[out.src[k]]; }
  return out;
}

// ---------- 平らな絵をふくらませる（ハート・文字・おえかき） ----------
// まん中ほどふっくら厚くして、横から見ても立体に見えるようにする
function puffCanvas(c, N, maxW, maxH, seed, depthFrac = 0.07) {
  const rng = mulberry32(seed);
  const w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const inside = new Uint8Array(w * h), list = [];
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 100) {
    inside[i] = 1; list.push(i);
    const x = i % w, y = (i / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (list.length < 10) return null;
  // ふちからの距離
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) dist[i] = inside[i] ? 1e9 : 0;
  const D = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : dist[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!inside[i]) continue;
    dist[i] = Math.min(dist[i], D(x - 1, y) + 1, D(x, y - 1) + 1, D(x - 1, y - 1) + 1.414, D(x + 1, y - 1) + 1.414);
  }
  let dmax = 1;
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; if (!inside[i]) continue;
    dist[i] = Math.min(dist[i], D(x + 1, y) + 1, D(x, y + 1) + 1, D(x + 1, y + 1) + 1.414, D(x - 1, y + 1) + 1.414);
    if (dist[i] > dmax) dmax = dist[i];
  }
  const cap = Math.max(1.5, Math.min(depthFrac * Math.max(x1 - x0, y1 - y0), dmax));
  const M = N * 7;
  const cand = new Float32Array(M * 3), ccol = new Float32Array(M * 3);
  for (let k = 0; k < M; k++) {
    const i = list[Math.floor(rng() * list.length)];
    const zz = cap * Math.sqrt(Math.min(1, dist[i] / cap));
    cand[k * 3] = (i % w) + rng();
    cand[k * 3 + 1] = h - ((i / w) | 0) - rng();
    cand[k * 3 + 2] = (rng() < 0.5 ? -1 : 1) * zz * (0.85 + rng() * 0.15);
    ccol[k * 3] = d[i * 4] / 255; ccol[k * 3 + 1] = d[i * 4 + 1] / 255; ccol[k * 3 + 2] = d[i * 4 + 2] / 255;
  }
  const out = farthestPick(cand, ccol, M, N, rng);
  fit(out.pos, maxW, maxH);
  return out;
}

function canvas2d(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// ---------- スタンプ ----------
const STAMP_DEFS = {
  car: { label: 'クルマ', icon: '🚗', motion: 'spin', make(N) {
    const red = hex(0xff3b30), glass = hex(0x7fe3ff), tire = hex(0xc8d0dc), hub = hex(0xffffff);
    const wheel = (x, z) => {
      const s = Math.sign(z);
      return [
        { area: Math.PI * 4.2 * 4.2, weight: 1.3, sample(r) { const a = r() * 6.283, q = 4.2 * Math.sqrt(r()); return [x + Math.cos(a) * q, 3.5 + Math.sin(a) * q, z + s * 1.5, ...(q < 1.5 ? hub : tire)]; } },
        ...cylinder(x, 3.5, z, 4.2, 3, 'z', tire),
      ];
    };
    return fromParts([
      ...box(0, 6, 0, 40, 8, 18, red, ['-y']),
      ...box(-3, 13.5, 0, 20, 7, 16, (x, y, z, f) => {
        if (f === '+y' || Math.abs(y - 13.5) > 2.5) return red;
        if ((f === '+z' || f === '-z') && Math.abs(x + 3) < 1.2) return red;
        return glass;
      }, ['-y']),
      ...wheel(12, 9.2), ...wheel(-12, 9.2), ...wheel(12, -9.2), ...wheel(-12, -9.2),
      ...sphere(20.3, 7, 6, 1.4, hex(0xffe066), 3), ...sphere(20.3, 7, -6, 1.4, hex(0xffe066), 3),
      ...sphere(-20.3, 7, 6, 1.3, hex(0xff5a2a), 3), ...sphere(-20.3, 7, -6, 1.3, hex(0xff5a2a), 3),
    ], N, 66, 11);
  } },

  plane: { label: 'ひこうき', icon: '✈️', motion: 'bank', make(N) {
    const white = hex(0xf2f6ff), blue = hex(0x5ab8ff), red = hex(0xff4b4b);
    // つばさは うしろに ななめ（後退翼）。ななめ前から、少し見上げる向きにして、つばさが よく見えるようにする
    const wing = (sz) => quad([4, -0.6, 0], [-4, -0.6, 0], [-11, -0.6, sz * 21], (x, y, z) => (Math.abs(z) > 17 ? red : blue), 1.6);
    const tailWing = (sz) => quad([-15, 0.6, 0], [-19.5, 0.6, 0], [-21, 0.6, sz * 7.5], blue, 1.4);
    return fromParts(turn([
      ...ellipsoid(0, 0, 0, 20, 3.4, 3.4, white),
      ...ellipsoid(13, 1.8, 0, 4.2, 1.9, 2.4, hex(0x7fe3ff), 2),
      ...wing(1), ...wing(-1), ...tailWing(1), ...tailWing(-1),
      ...quad([-14.5, 2.5, 0], [-19.5, 2.5, 0], [-20.5, 11, 0], red, 1.4),
      ...ellipsoid(-2, -3.2, 7, 3, 1.3, 1.3, hex(0xb8c4d8)), ...ellipsoid(-2, -3.2, -7, 3, 1.3, 1.3, hex(0xb8c4d8)),
      ...sphere(-11, -0.6, 21, 0.9, hex(0x5cff7a), 5), ...sphere(-11, -0.6, -21, 0.9, hex(0xff4b4b), 5),
    ], -0.42, 0.22, 0.62), N, 64, 21);
  } },

  cat: { label: 'ねこ', icon: '🐱', motion: 'swing', make(N) {
    const fur = hex(0xffa53a), light = hex(0xffe0b0);
    const furFn = (x, y, z) => (z > 4 && y > 4 && y < 17 && Math.abs(x) < 4 ? light : fur);
    const tail = [];
    for (let i = 0; i < 12; i++) {
      const t = i / 11, a = t * 2.4;
      tail.push(...sphere(6 + Math.sin(a) * 5, 2 + t * 16, -6 - Math.cos(a) * 3, 1.7, fur));
    }
    return fromParts([
      ...ellipsoid(0, 11, 0, 9, 11, 8, furFn),
      ...ellipsoid(0, 26, 1, 8.5, 7.5, 7.5, fur),
      ...cone(-4.6, 31.5, 1, 2.9, 5.5, fur), ...cone(4.6, 31.5, 1, 2.9, 5.5, fur),
      ...sphere(-3.2, 27.2, 7.4, 1.7, hex(0x5cffd0), 7), ...sphere(3.2, 27.2, 7.4, 1.7, hex(0x5cffd0), 7),
      ...sphere(0, 24.6, 8.3, 0.9, hex(0xff7aa8), 7),
      ...ellipsoid(-3.6, 1.6, 6, 2.6, 1.6, 3, light), ...ellipsoid(3.6, 1.6, 6, 2.6, 1.6, 3, light),
      ...tail,
    ], N, 62, 31);
  } },

  apple: { label: 'りんご', icon: '🍎', motion: 'spin', make(N) {
    const red = hex(0xff2e3b), hi = hex(0xff7a6a);
    return fromParts([
      ...revolve(0, -13, 0, 26, (u) => 14.5 * Math.pow(Math.sin(Math.PI * u), 0.7) * (0.85 + 0.15 * u) + 0.5,
        (x, y, z) => (x < -5 && y > 0 ? hi : red)),
      ...cylinder(0.5, 15, 0, 0.8, 6, 'y', hex(0xc98b4a), { weight: 4 }),
      ...ellipsoid(4.5, 15.5, 0, 5, 1.1, 2.4, hex(0x5cff6a), 2, 0.4),
    ], N, 50, 41);
  } },

  strawberry: { label: 'いちご', icon: '🍓', motion: 'spin', make(N) {
    const red = hex(0xff2a4a), seed = hex(0xffe45a), green = hex(0x3cdc5a);
    const leaves = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      leaves.push(...ellipsoid(Math.cos(a) * 5, 30.5, Math.sin(a) * 5, 4.5, 0.8, 1.8, green, 1.2, 0)
        .map((p) => ({ ...p, sample(r) { const s = p.sample(r); const lx = s[0] - Math.cos(a) * 5, lz = s[2] - Math.sin(a) * 5;
          const c = Math.cos(a), si = Math.sin(a); return [Math.cos(a) * 5 + lx * c - lz * si, s[1], Math.sin(a) * 5 + lx * si + lz * c, ...green]; } })));
    }
    return fromParts([
      ...revolve(0, 0, 0, 30, (u) => 13 * Math.pow(Math.sin(Math.PI * 0.55 * u), 0.8) * (1 - 0.25 * Math.pow(u, 6)) + 0.3,
        (x, y, z, u, r) => (r() < 0.1 ? seed : red)),
      ...leaves,
      ...cylinder(0, 33, 0, 0.8, 4, 'y', green, { weight: 3 }),
    ], N, 50, 51);
  } },

  heart: { label: 'ハート', icon: '❤️', motion: 'beat', make(N) {
    const [c, g] = canvas2d(320, 300);
    const grd = g.createLinearGradient(0, 20, 0, 290);
    grd.addColorStop(0, '#ff8cc0'); grd.addColorStop(1, '#ff1f4e');
    g.fillStyle = grd; g.beginPath();
    for (let i = 0; i <= 200; i++) {
      const t = (i / 200) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3), y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      g[i ? 'lineTo' : 'moveTo'](160 + x * 9, 140 - y * 9);
    }
    g.fill();
    return puffCanvas(c, N, 60, 56, 7, 0.12);
  } },

  star: { label: 'ほし', icon: '⭐', motion: 'spin', make(N) {
    const [c, g] = canvas2d(300, 300);
    const grd = g.createRadialGradient(150, 150, 10, 150, 150, 140);
    grd.addColorStop(0, '#fff7b0'); grd.addColorStop(1, '#ffbf1a');
    g.fillStyle = grd; g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 58 : 140;
      g[i ? 'lineTo' : 'moveTo'](150 + Math.cos(a) * r, 160 + Math.sin(a) * r);
    }
    g.fill();
    return puffCanvas(c, N, 62, 62, 9, 0.12);
  } },

  fish: { label: 'さかな', icon: '🐟', motion: 'swim', make(N) {
    const top = hex(0x2f8fff), belly = hex(0xa8ecff), fin = hex(0xffa53a);
    return fromParts([
      ...ellipsoid(0, 0, 0, 15, 8, 4.8, (x, y) => mix(belly, top, Math.min(1, Math.max(0, (y + 6) / 12)))),
      ...tri([-13, 0, 0.4], [-23, 9, 0.4], [-23, -9, 0.4], fin), ...tri([-13, 0, -0.4], [-23, 9, -0.4], [-23, -9, -0.4], fin),
      ...tri([-4, 7, 0], [5, 7.2, 0], [-7, 12.5, 0], fin, 0.8),
      ...tri([-2, -7, 0], [4, -7, 0], [-4, -11, 0], fin, 0.8),
      ...sphere(9.5, 2, 3.6, 1.3, hex(0xffffff), 7), ...sphere(9.5, 2, -3.6, 1.3, hex(0xffffff), 7),
    ], N, 56, 61);
  } },

  rocket: { label: 'ロケット', icon: '🚀', motion: 'spin', make(N) {
    const white = hex(0xf2f5ff), red = hex(0xff4040);
    const fins = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      fins.push(...tri([c * 5, -13, s * 5], [c * 5, -4, s * 5], [c * 11, -16, s * 11], red));
    }
    return fromParts([
      ...cylinder(0, 0, 0, 5, 26, 'y', (x, y) => (Math.abs(y + 8) < 1.2 ? red : white)),
      ...cone(0, 13, 0, 5, 10, red),
      ...sphere(0, 5, 4.6, 2.1, hex(0x7fe3ff), 3),
      ...fins,
      ...cone(0, -13, 0, 3.6, 10, (x, y, z, u) => mix(hex(0xffe066), hex(0xff6a1a), u), -1, 1.4),
    ], N, 62, 71);
  } },

  flower: { label: 'はな', icon: '🌸', motion: 'swing', make(N) {
    const pink = hex(0xff6fb5), green = hex(0x4fe06a);
    const petals = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      petals.push(...ellipsoid(Math.cos(a) * 7.5, 22 + Math.sin(a) * 7.5, 0, 5.5, 3.4, 1.5, pink, 1, a));
    }
    return fromParts([
      ...ellipsoid(0, 22, 0, 4, 4, 2.4, hex(0xffd23a), 1.6),
      ...petals,
      ...cylinder(0, 7, 0, 0.9, 22, 'y', green, { weight: 1.6 }),
      ...ellipsoid(4, 6, 0, 4.2, 1.7, 1, green, 1, 0.5), ...ellipsoid(-4, 10, 0, 4.2, 1.7, 1, green, 1, -0.5),
    ], N, 56, 81);
  } },

  smile: { label: 'にこにこ', icon: '😊', motion: 'swing', make(N) {
    const [c, g] = canvas2d(300, 300);
    const grd = g.createRadialGradient(120, 110, 20, 150, 150, 140);
    grd.addColorStop(0, '#fff3a0'); grd.addColorStop(1, '#ffc81a');
    g.fillStyle = grd; g.beginPath(); g.arc(150, 150, 140, 0, Math.PI * 2); g.fill();
    // 目と口は「ドローンがいない所」でえがく
    g.globalCompositeOperation = 'destination-out';
    for (const x of [100, 200]) { g.beginPath(); g.ellipse(x, 110, 20, 32, 0, 0, Math.PI * 2); g.fill(); }
    g.lineWidth = 26; g.lineCap = 'round';
    g.beginPath(); g.arc(150, 145, 82, 0.18 * Math.PI, 0.82 * Math.PI); g.stroke();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#ff7aa8';
    for (const x of [68, 232]) { g.beginPath(); g.arc(x, 180, 20, 0, Math.PI * 2); g.fill(); }
    return puffCanvas(c, N, 50, 50, 15, 0.12);
  } },

  house: { label: 'いえ', icon: '🏠', motion: 'swing', make(N) {
    const wall = hex(0xffd98a), roof = hex(0xff4b4b), glass = hex(0x7fe3ff), door = hex(0xff9a3a);
    const wallFn = (x, y, z, f) => {
      if (f === '+z') {
        if (Math.abs(x) < 3.2 && y < 10) return door;
        if (Math.abs(Math.abs(x) - 7.5) < 2.8 && Math.abs(y - 8.5) < 2.8) return glass;
      }
      return wall;
    };
    return fromParts([
      ...box(0, 7, 0, 22, 14, 16, wallFn, ['-y', '+y']),
      ...quad([-12.5, 14, 9.5], [12.5, 14, 9.5], [-12.5, 22, 0], roof),
      ...quad([-12.5, 14, -9.5], [12.5, 14, -9.5], [-12.5, 22, 0], roof),
      ...tri([11, 14, 8], [11, 14, -8], [11, 22, 0], wall), ...tri([-11, 14, 8], [-11, 14, -8], [-11, 22, 0], wall),
      ...box(6, 21, -3, 3, 6, 3, hex(0xd86a4a), ['-y']),
    ], N, 50, 101);
  } },
};

export const STAMPS = Object.entries(STAMP_DEFS).map(([id, s]) => ({ id, label: s.label, icon: s.icon, motion: s.motion }));

// ---------- 文字 ----------
function makeText(text, N) {
  const fs = 150;
  const font = `700 ${fs}px "BIZ UDPGothic", "Hiragino Kaku Gothic ProN", sans-serif`;
  const [m, mg] = canvas2d(10, 10); mg.font = font;
  const w = Math.min(2000, Math.ceil(mg.measureText(text).width) + 40), h = Math.ceil(fs * 1.3);
  const [c, g] = canvas2d(w, h);
  const grd = g.createLinearGradient(20, 0, w - 20, 0);
  const n = Math.max(2, [...text].length);
  for (let i = 0; i < 7; i++) grd.addColorStop(i / 6, `hsl(${(i / 6) * (n > 2 ? 300 : 120)}, 95%, 62%)`);
  g.font = font; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = grd;
  g.fillText(text, w / 2, h / 2);
  return puffCanvas(c, N, 112, 44, 3, 0.05);
}

// ---------- おえかき ----------
// strokes: [{ color:'#ff0000', w:0.04, pts:[[x,y],...] }]  x,yは0〜1
export function renderStrokes(g, strokes, size, glow = false) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of strokes) {
    g.strokeStyle = s.color; g.fillStyle = s.color; g.lineWidth = s.w * size;
    if (glow) { g.shadowColor = s.color; g.shadowBlur = 12; }
    if (s.pts.length === 1) {
      g.beginPath(); g.arc(s.pts[0][0] * size, s.pts[0][1] * size, (s.w * size) / 2, 0, Math.PI * 2); g.fill();
    } else {
      g.beginPath();
      s.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * size, p[1] * size));
      g.stroke();
    }
  }
  g.shadowBlur = 0;
}
function makeDrawing(strokes, N) {
  const [c, g] = canvas2d(320, 320);
  renderStrokes(g, strokes, 320);
  return puffCanvas(c, N, 100, 72, 13, 0.06);
}

const cache = new Map();
// ---------- 部品の組み合わせで作る形（「文章でお願い」版で、Claude が組み立てる） ----------
// { kind:'parts', size:60, turn:[roll,pitch,yaw](度), parts:[
//   { type:'box',  at:[x,y,z], size:[w,h,d], color:'#ff0000', still:false, w:1 },   w=点の密度(0.1〜5)
//   { type:'ball', at:[x,y,z], size:[rx,ry,rz] },          … 球・だ円体
//   { type:'cyl',  at:[x,y,z], size:[r,h], axis:'x'|'y'|'z' } … 円柱
//   { type:'cone', at:[x,y,z], size:[r,h], dir:1|-1 }      … とんがり（atは底の中心）
//   { type:'tri',  pts:[[x,y,z],[x,y,z],[x,y,z]] }          … 三角の板
// ]}  still:true の部品は、道すじの動きについて行かない（線路・地面など）
const num = (v, d = 0, lo = -200, hi = 200) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
function parseColor(c) {
  if (typeof c !== 'string') return [1, 1, 1];
  let h = c.trim().replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return [1, 1, 1];
  const v = mix(hex(parseInt(h, 16)), [1, 1, 1], 0.12);      // 暗すぎる色は少し明るく（夜空で見えるように）
  const m = Math.max(...v); return m < 0.35 ? v.map((x) => x + (0.35 - m)) : v;
}
function makeParts(spec, N) {
  const list = Array.isArray(spec.parts) ? spec.parts.slice(0, 60) : [];
  let parts = [];
  for (const q of list) {
    if (!q || typeof q !== 'object') continue;
    const at = Array.isArray(q.at) ? q.at : [0, 0, 0], sz = Array.isArray(q.size) ? q.size : [];
    const x = num(at[0]), y = num(at[1]), z = num(at[2]), col = parseColor(q.color);
    let ps = [];
    if (q.type === 'box') ps = box(x, y, z, num(sz[0], 4, 0.3), num(sz[1], 4, 0.3), num(sz[2], 4, 0.3), col);
    else if (q.type === 'ball') { const r = num(sz[0], 3, 0.3); ps = ellipsoid(x, y, z, r, num(sz[1], r, 0.3), num(sz[2], r, 0.3), col); }
    else if (q.type === 'cyl') ps = cylinder(x, y, z, num(sz[0], 2, 0.2), num(sz[1], 6, 0.3), ['x', 'y', 'z'].includes(q.axis) ? q.axis : 'y', col, { caps: true });
    else if (q.type === 'cone') ps = cone(x, y, z, num(sz[0], 3, 0.3), num(sz[1], 5, 0.3), col, q.dir === -1 ? -1 : 1);
    else if (q.type === 'tri' && Array.isArray(q.pts) && q.pts.length === 3) { const P = q.pts.map((p) => [num(p && p[0]), num(p && p[1]), num(p && p[2])]); ps = tri(P[0], P[1], P[2], col, 1.5); }
    const wt = num(q.w, 1, 0.1, 5);                                       // 点の多さ（広い部品ほど点を取りすぎるので、うすくしたいときは小さく）
    ps.forEach((p) => { p.weight = (p.weight || 1) * wt; if (q.still) p.still = true; });
    parts.push(...ps.filter((p) => p.area > 0));
  }
  if (!parts.length) return null;
  if (Array.isArray(spec.turn)) {
    const d = Math.PI / 180, still = new Set(parts.filter((p) => p.still));
    parts = turn(parts, num(spec.turn[0]) * d, num(spec.turn[1]) * d, num(spec.turn[2]) * d).map((p, i) => (still.has(parts[i]) ? { ...p, still: true } : p));
  }
  return fromParts(parts, N, num(spec.size, 60, 25, 95), 41);
}

export function makeShape(shape, N) {
  const key = JSON.stringify(shape) + N;
  if (cache.has(key)) return cache.get(key);
  let out = null;
  if (shape.kind === 'stamp') out = (STAMP_DEFS[shape.id] || STAMP_DEFS.heart).make(N);
  else if (shape.kind === 'text') out = makeText(shape.text || '？', N);
  else if (shape.kind === 'draw') out = makeDrawing(shape.strokes || [], N);
  else if (shape.kind === 'parts') out = makeParts(shape, N);
  if (!out) out = STAMP_DEFS.heart.make(N);
  cache.set(key, out);
  return out;
}

export function defaultMotion(shape) {
  if (shape.kind === 'stamp') return (STAMP_DEFS[shape.id] || {}).motion || 'spin';
  if (shape.kind === 'text') return 'wave';
  if (shape.kind === 'parts') return 'none';
  return 'swing';
}
