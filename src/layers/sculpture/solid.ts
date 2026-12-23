// Distance field → mesh (surface nets on the cells the surface crosses, every vertex then pulled
// exactly onto the surface, normals and ambient occlusion read from the field itself), so the
// result is as smooth as the formula, not as the grid. No three.js: runs in a worker.
import { MODELS, type Model, type ModelId } from './models';

export interface Solid {
  /** centred; in its resting pose it reaches ±0.5 across or up */
  position: Float32Array;
  normal: Float32Array;
  /** ambient occlusion 0..1, paint (models.ts; scaled with the object) */
  extra: Float32Array;
  index: Uint32Array;
  pose: readonly [number, number, number];
}

const BLOCK = 4;

export function meshModel(m: Model, cells?: number): Solid {
  const n = cells ?? m.n ?? 104;
  const { f, b } = m;
  const h = (2 * Math.max(...b)) / n;
  const dim = b.map((v) => Math.ceil((2 * v) / h / BLOCK) * BLOCK + 1);
  const [nx, ny, nz] = dim;
  const org = b.map((_, i) => -((dim[i] - 1) * h) / 2);
  const val = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // whole blocks far from the surface are filled with their sign
  const reach = BLOCK * h * Math.sqrt(3) * 0.5 * 1.9;
  const done = new Uint8Array(val.length);
  for (let k = 0; k < nz - 1; k += BLOCK) for (let j = 0; j < ny - 1; j += BLOCK) for (let i = 0; i < nx - 1; i += BLOCK) {
    const c = f(org[0] + (i + BLOCK / 2) * h, org[1] + (j + BLOCK / 2) * h, org[2] + (k + BLOCK / 2) * h);
    const near = Math.abs(c) < reach;
    for (let c2 = 0; c2 <= BLOCK; c2++) for (let b2 = 0; b2 <= BLOCK; b2++) for (let a = 0; a <= BLOCK; a++) {
      const q = at(i + a, j + b2, k + c2);
      if (done[q] === 2) continue;
      if (near) { val[q] = f(org[0] + (i + a) * h, org[1] + (j + b2) * h, org[2] + (k + c2) * h); done[q] = 2; } else if (!done[q]) { val[q] = c; done[q] = 1; }
    }
  }
  const id = new Int32Array(val.length).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) if (val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, m2 = 0;
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, o = e & 3;
      const p0 = ax === 0 ? [0, o & 1, o >> 1] : ax === 1 ? [o & 1, 0, o >> 1] : [o & 1, o >> 1, 0];
      const p1 = [p0[0] + (ax === 0 ? 1 : 0), p0[1] + (ax === 1 ? 1 : 0), p0[2] + (ax === 2 ? 1 : 0)];
      const v0 = val[at(i + p0[0], j + p0[1], k + p0[2])], v1 = val[at(i + p1[0], j + p1[1], k + p1[2])];
      if (v0 < 0 === v1 < 0) continue;
      const t = v0 / (v0 - v1);
      x += p0[0] + (p1[0] - p0[0]) * t; y += p0[1] + (p1[1] - p0[1]) * t; z += p0[2] + (p1[2] - p0[2]) * t;
      m2++;
    }
    id[at(i, j, k)] = pos.length / 3;
    pos.push(org[0] + (i + x / m2) * h, org[1] + (j + y / m2) * h, org[2] + (k + z / m2) * h);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = val[at(i, j, k)] < 0;
    for (let ax = 0; ax < 3; ax++) {
      const w = val[at(i + (ax === 0 ? 1 : 0), j + (ax === 1 ? 1 : 0), k + (ax === 2 ? 1 : 0))] < 0;
      if (v === w) continue;
      const u = ax === 0 ? [0, 1, 0] : ax === 1 ? [0, 0, 1] : [1, 0, 0], t = ax === 0 ? [0, 0, 1] : ax === 1 ? [1, 0, 0] : [0, 1, 0];
      const a = id[at(i, j, k)], b1 = id[at(i - u[0], j - u[1], k - u[2])], c = id[at(i - u[0] - t[0], j - u[1] - t[1], k - u[2] - t[2])], d = id[at(i - t[0], j - t[1], k - t[2])];
      if (a < 0 || b1 < 0 || c < 0 || d < 0) continue;
      if (v) idx.push(a, b1, c, a, c, d); else idx.push(a, c, b1, a, d, c);
    }
  }
  const nv = pos.length / 3;
  const position = new Float32Array(pos), normal = new Float32Array(nv * 3), extra = new Float32Array(nv * 2);
  const e = h * 0.35;
  const g = [0, 0, 0];
  const grad = (x: number, y: number, z: number) => { g[0] = f(x + e, y, z) - f(x - e, y, z); g[1] = f(x, y + e, z) - f(x, y - e, z); g[2] = f(x, y, z + e) - f(x, y, z - e); return Math.hypot(g[0], g[1], g[2]) || 1e-9; };
  for (let i = 0; i < nv; i++) {
    let x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2];
    for (let it = 0; it < 2; it++) {
      const l = grad(x, y, z), s = Math.max(-0.6 * h, Math.min(0.6 * h, (f(x, y, z) * 2 * e) / l));
      x -= (g[0] / l) * s; y -= (g[1] / l) * s; z -= (g[2] / l) * s;
    }
    const l = grad(x, y, z), a = g[0] / l, b1 = g[1] / l, c = g[2] / l;
    let occ = 0, wt = 1;
    for (let s = 1; s <= 4; s++) { const q = 0.045 * s * s * 0.55; occ += (wt * Math.max(0, q - f(x + a * q, y + b1 * q, z + c * q))) / q; wt *= 0.7; }
    position[i * 3] = x; position[i * 3 + 1] = y; position[i * 3 + 2] = z;
    normal[i * 3] = a; normal[i * 3 + 1] = b1; normal[i * 3 + 2] = c;
    extra[i * 2] = Math.max(0, 1 - 0.55 * occ);
    extra[i * 2 + 1] = m.paint ? m.paint(x, y, z) : -1;
  }
  return fit({ position, normal, extra, index: new Uint32Array(idx), pose: m.pose ?? [0, 0, 0] });
}

function fit(s: Solid): Solid {
  const lo = [9, 9, 9], hi = [-9, -9, -9], p = s.position;
  for (let i = 0; i < p.length; i++) { const a = i % 3; if (p[i] < lo[a]) lo[a] = p[i]; if (p[i] > hi[a]) hi[a] = p[i]; }
  // measured as it stands: rotated into its resting pose (XYZ order, as three.js does)
  const [yaw, pitch, roll] = s.pose;
  const ca = Math.cos(pitch), sa = Math.sin(pitch), cb = Math.cos(yaw), sb = Math.sin(yaw), cc = Math.cos(roll), sc = Math.sin(roll);
  let half = 1e-6;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - (lo[0] + hi[0]) / 2, y = p[i + 1] - (lo[1] + hi[1]) / 2, z = p[i + 2] - (lo[2] + hi[2]) / 2;
    const rx = cb * cc * x - cb * sc * y + sb * z;
    const ry = (ca * sc + sa * sb * cc) * x + (ca * cc - sa * sb * sc) * y - sa * cb * z;
    half = Math.max(half, Math.abs(rx), Math.abs(ry));
  }
  const k = 0.5 / half;
  for (let i = 0; i < p.length; i++) p[i] = (p[i] - (lo[i % 3] + hi[i % 3]) / 2) * k;
  return s;
}

/** flat faces; each polygon gets its own vertices */
function facets(polys: number[][][], ao: (n: number[], c: number[]) => number, paint: (k: number) => number, tilt?: (k: number) => number[]): Solid {
  const pos: number[] = [], nor: number[] = [], ex: number[] = [], idx: number[] = [];
  polys.forEach((v, k) => {
    const [a, b, c] = v;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const mid = v.reduce((s, q) => [s[0] + q[0] / v.length, s[1] + q[1] / v.length, s[2] + q[2] / v.length], [0, 0, 0]);
    const flip = n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0;
    if (flip) n = n.map((q) => -q);
    if (tilt) { const l0 = Math.hypot(...n), q = tilt(k); n = n.map((x, i) => x / l0 + q[i]); }
    const l = Math.hypot(...n);
    n = n.map((q) => q / l);
    const base = pos.length / 3;
    for (const q of v) { pos.push(...q); nor.push(...n); ex.push(ao(n, mid), paint(k)); }
    for (let i = 1; i + 1 < v.length; i++) idx.push(base, base + (flip ? i + 1 : i), base + (flip ? i : i + 1));
  });
  return { position: new Float32Array(pos), normal: new Float32Array(nor), extra: new Float32Array(ex), index: new Uint32Array(idx), pose: [0, 0, 0] };
}

/** a round brilliant: table, stars, kites, upper girdle, girdle, lower girdle, pavilion mains */
export function diamond(): Solid {
  const R = 0.5, T = 0.29, yT = 0.19, yG = 0.015, yB = -0.43;
  const P = (r: number, a: number, y: number) => [r * Math.cos(a), y, r * Math.sin(a)];
  const S = Math.PI / 8;
  const polys: number[][][] = [Array.from({ length: 8 }, (_, i) => P(T, i * 2 * S, yT))];
  for (let i = 0; i < 8; i++) {
    const a = i * 2 * S;
    const t0 = P(T, a, yT), t1 = P(T, a + 2 * S, yT), k = P(0.405, a + S, 0.107), k0 = P(0.405, a - S, 0.107);
    const g0 = P(R, a, yG), g1 = P(R, a + S, yG), g2 = P(R, a + 2 * S, yG);
    polys.push([t0, t1, k]); // star
    polys.push([t0, k0, g0, k]); // kite
    polys.push([k, g0, g1], [k, g1, g2]);
    const d = (q: number[]) => [q[0], -0.015, q[2]];
    polys.push([g0, g1, d(g1), d(g0)], [g1, g2, d(g2), d(g1)]);
    const m = P(0.13, a + S, -0.33), m0 = P(0.13, a - S, -0.33), c = [0, yB, 0];
    polys.push([d(g0), d(g1), m], [d(g0), m, c], [d(g0), c, m0], [d(g1), d(g2), m]);
  }
  const s = facets(polys, () => 1, () => -1);
  return fit({ ...s, pose: [0.2, 0.2, 0.14] });
}

/** a mirror ball: rows of square mirrors, each a hair off true, on a dark core with its cap */
export function mirrorball(): Solid {
  const polys: number[][][] = [], kind: number[] = [];
  const rows = 22;
  const P = (r: number, th: number, ph: number) => [r * Math.sin(th) * Math.cos(ph), r * Math.cos(th), r * Math.sin(th) * Math.sin(ph)];
  const h = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x) - 0.5; };
  for (let i = 0; i < rows; i++) {
    const a = (i * Math.PI) / rows, b = ((i + 1) * Math.PI) / rows, mid = (a + b) / 2;
    const n = Math.max(5, Math.round(2 * rows * Math.sin(mid)));
    for (let j = 0; j < n; j++) {
      const p = ((j + (i & 1) * 0.5) * 2 * Math.PI) / n, q = p + (2 * Math.PI) / n, g = 0.06;
      const u = (q - p) * g, v = (b - a) * g;
      polys.push([P(0.5, a + v, p + u), P(0.5, a + v, q - u), P(0.5, b - v, q - u), P(0.5, b - v, p + u)]);
      kind.push(-1);
      polys.push([P(0.49, a, p), P(0.49, a, q), P(0.49, b, q), P(0.49, b, p)]);
      kind.push(1.5);
    }
  }
  const s = facets(polys, () => 1, (k) => kind[k], (k) => (kind[k] < 0 ? [0.09 * h(k), 0.09 * h(k + 0.37), 0.09 * h(k + 0.71)] : [0, 0, 0]));
  return fit(s);
}

export function buildSolid(id: ModelId): Solid {
  if (id === 'diamond') return diamond();
  if (id === 'mirrorball') return mirrorball();
  return meshModel(MODELS[id]());
}

/** the outline of the resting object seen from the front, as inside(x, y) with x, y in 0..1 (y up) */
export function outline(s: Solid, n = 192): (x: number, y: number) => boolean {
  const m = new Uint8Array(n * n), p = s.position;
  const X = (i: number) => (p[i * 3] * 0.98 + 0.5) * n, Y = (i: number) => (p[i * 3 + 1] * 0.98 + 0.5) * n;
  for (let t = 0; t < s.index.length; t += 3) {
    const [a, b, c] = [s.index[t], s.index[t + 1], s.index[t + 2]];
    const x0 = X(a), y0 = Y(a), x1 = X(b), y1 = Y(b), x2 = X(c), y2 = Y(c);
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(y0, y1, y2))); y <= Math.min(n - 1, Math.ceil(Math.max(y0, y1, y2))); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1, x2))); x <= Math.min(n - 1, Math.ceil(Math.max(x0, x1, x2))); x++) {
      const px = x + 0.5, py = y + 0.5;
      const u = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area, v = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
      if (u >= -0.01 && v >= -0.01 && u + v <= 1.01) m[y * n + x] = 1;
    }
  }
  return (x, y) => x > 0 && x < 1 && y > 0 && y < 1 && m[Math.floor(y * n) * n + Math.floor(x * n)] === 1;
}
