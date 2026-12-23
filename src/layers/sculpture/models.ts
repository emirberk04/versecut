// The song's objects, modelled by hand as distance fields (user, 22 Dec 2026: the inflated emoji
// looked cheap, cut and broken). Every one is a single, whole, smooth solid. +y up, +z to the
// camera; any size (the mesher centres and scales). `paint` > 0 marks the second colour, > 1 (or < -1) the
// dark one; its edge is drawn per pixel. No three.js here: it runs in a worker.
import { box3, capsule, clamp, cushion, ellipsoid, len2, len3, plate, polygon, sector, smax, smin, tube, type Sdf } from './sdf';

export interface Model {
  f: Sdf;
  /** half size of the box to search, x y z */
  b: readonly [number, number, number];
  paint?: Sdf;
  /** resting pose: yaw, pitch, roll */
  pose?: readonly [number, number, number];
  /** cells along the longest side */
  n?: number;
}

const rot = (a: number) => [Math.cos(a), Math.sin(a)] as const;
const star2 = (n: number, R: number, r: number) => polygon(Array.from({ length: n * 2 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / n, q = i & 1 ? r : R; return [q * Math.cos(a), q * Math.sin(a)] as [number, number]; }));

function heart(): Model {
  // Taubin's heart with the cube root taken, so the field has a slope everywhere on the surface
  const g = (x: number, y: number, z: number) => x * x + 2.25 * z * z + y * y - 1 - y * Math.cbrt(x * x + 0.1125 * z * z + 0.0004);
  return {
    b: [1.3, 1.3, 0.8],
    f: (x, y, z) => {
      const v = g(x, y, z), e = 1e-3;
      const m = len3(g(x + e, y, z) - v, g(x, y + e, z) - v, g(x, y, z + e) - v) / e;
      return clamp(v / Math.max(m, 0.4), -0.5, 0.5);
    },
    pose: [0.28, 0, 0.1],
  };
}
function flame(): Model {
  const a = tube([[0, -0.36, 0, 0.2], [0.02, -0.18, 0, 0.27], [-0.05, 0.06, 0, 0.2], [0.0, 0.3, 0, 0.115], [0.1, 0.5, 0, 0.045], [0.12, 0.62, 0, 0.004]], 6, 0.06);
  const b = tube([[0.1, -0.3, 0.05, 0.17], [0.24, -0.12, 0.07, 0.14], [0.27, 0.06, 0.05, 0.085], [0.22, 0.22, 0.02, 0.035], [0.24, 0.3, 0, 0.004]], 5, 0.05);
  const c = tube([[-0.1, -0.3, 0.04, 0.17], [-0.26, -0.14, 0.05, 0.12], [-0.31, 0.02, 0.02, 0.06], [-0.27, 0.15, 0, 0.004]], 5, 0.05);
  const core = tube([[0.0, -0.33, 0.2, 0.12], [0.03, -0.2, 0.25, 0.115], [-0.02, -0.04, 0.23, 0.07], [0.03, 0.12, 0.17, 0.004]], 5, 0.04);
  return { b: [0.55, 0.75, 0.42], f: (x, y, z) => smin(smin(smin(a(x, y, z), b(x, y, z), 0.05), c(x, y, z), 0.05), core(x, y, z), 0.025), paint: (x, y, z) => 0.012 - core(x, y, z) };
}
function sun(): Model {
  return {
    b: [0.66, 0.66, 0.36],
    f: (x, y, z) => {
      const d = len3(x, y, z) - 0.31;
      const [u, v] = sector(x, y, 12);
      const t = clamp((u - 0.38) / 0.2, 0, 1);
      return Math.min(d, len3(u - 0.38 - 0.2 * t, v, z) - (0.052 - 0.03 * t));
    },
    paint: (x, y, z) => len3(x, y, z) - 0.335,
  };
}
function drop(): Model {
  const t = tube([[0, -0.2, 0, 0.3], [0, 0.02, 0, 0.225], [0, 0.22, 0, 0.12], [0, 0.4, 0, 0.045], [0, 0.55, 0, 0.004]], 8, 0.06);
  return { b: [0.36, 0.6, 0.36], f: t };
}
function moon(): Model {
  return { b: [0.55, 0.55, 0.3], f: (x, y, z) => smax(ellipsoid(x, y, z, 0.5, 0.5, 0.24), 0.41 - len2(x - 0.24, y - 0.09), 0.05), pose: [0.35, 0, 0.15] };
}
function star(): Model {
  const d = star2(5, 0.5, 0.235);
  return { b: [0.6, 0.6, 0.24], f: (x, y, z) => cushion(d(x, y) - 0.05, z, 0.19, 0.17) };
}
function sparkle(): Model {
  // a four-pointed star with drawn-in sides
  const d = polygon(Array.from({ length: 64 }, (_, i) => { const a = (i * Math.PI) / 32, c = Math.cos(a), s = Math.sin(a); return [0.5 * Math.sign(c) * Math.abs(c) ** 2.7, 0.5 * Math.sign(s) * Math.abs(s) ** 2.7] as [number, number]; }));
  return { b: [0.58, 0.58, 0.2], n: 128, f: (x, y, z) => cushion(d(x, y) - 0.035, z, 0.15, 0.14), pose: [0.3, 0, 0] };
}
function bolt(): Model {
  const d = polygon([[0.1, 0.56], [-0.27, -0.06], [-0.035, -0.06], [-0.13, -0.56], [0.27, 0.13], [0.03, 0.13], [0.23, 0.56]]);
  return { b: [0.36, 0.64, 0.2], f: (x, y, z) => plate(d(x, y) - 0.025, z, 0.1, 0.05), pose: [0.35, 0, 0] };
}
function crown(): Model {
  const N = 7, R = 0.4;
  return {
    b: [0.6, 0.42, 0.6],
    f: (x, y, z) => {
      const [u, v] = sector(x, z, N, Math.PI / 2);
      const flare = R + 0.16 * (y + 0.2);
      const rad = u - flare;
      // spike: a triangle on the wall
      const h = clamp((y + 0.1) / 0.36, 0, 1);
      const wall = plate(Math.max(Math.abs(v) - 0.165 * (1 - h) ** 1.15 - 0.006, y - 0.26, -0.16 - y) * 0.85, rad, 0.026, 0.02);
      const band = plate(Math.abs(y + 0.16) - 0.085, len2(x, z) - (R + 0.006), 0.034, 0.028);
      const lip = Math.min(len2(len2(x, z) - (R - 0.005), y + 0.245), len2(len2(x, z) - (R + 0.02), y + 0.075)) - 0.03;
      const ball = len3(u - flare - 0.002, v, y - 0.29) - 0.05;
      const gem = ellipsoid(u - (R + 0.035), v, y + 0.16, 0.035, 0.05, 0.05);
      return Math.min(smin(smin(wall, band, 0.014), lip, 0.012), smin(ball, wall, 0.02), gem);
    },
    paint: (x, y, z) => { const [u, v] = sector(x, z, N, Math.PI / 2); return Math.max(0.006 - ellipsoid(u - (R + 0.035), v, y + 0.16, 0.035, 0.05, 0.05), 0.055 - len3(u - (R + 0.16 * (y + 0.2)), v, y - 0.29)); },
    pose: [0, 0.22, 0], n: 132,
  };
}
function flower(): Model {
  const petal = (n: number, off: number, r: number, a: number, b: number, lift: number, z0: number) => (x: number, y: number, z: number) => {
    const [u, v] = sector(x, y, n, off);
    const s = u - r, zz = z - z0 - lift * u * u;
    // a little spoon: thin, cupped across
    return ellipsoid(s, v, zz - 1.1 * v * v, a, b, 0.032);
  };
  const p1 = petal(8, 0, 0.31, 0.215, 0.128, 0.35, -0.03), p2 = petal(8, Math.PI / 8, 0.215, 0.165, 0.1, 0.75, 0.025);
  return {
    b: [0.58, 0.58, 0.3], n: 132,
    f: (x, y, z) => {
      const c = ellipsoid(x, y, z - 0.055, 0.115, 0.115, 0.075);
      return smin(smin(p1(x, y, z), p2(x, y, z), 0.012), c, 0.012);
    },
    paint: (x, y, z) => 0.003 - ellipsoid(x, y, z - 0.055, 0.115, 0.115, 0.075), pose: [0.35, 0.3, 0],
  };
}
function butterfly(): Model {
  const [c, s] = rot(0.42);
  const up = tube([[0.05, 0.03, 0, 0.05], [0.2, 0.17, 0, 0.13], [0.37, 0.29, 0, 0.145], [0.48, 0.38, 0, 0.085]], 5, 0.08);
  const lo = tube([[0.05, -0.02, 0, 0.05], [0.19, -0.13, 0, 0.12], [0.28, -0.24, 0, 0.125], [0.27, -0.37, 0, 0.035]], 5, 0.08);
  const body = tube([[0, 0.17, 0, 0.034], [0, 0.1, 0, 0.044], [0, -0.04, 0, 0.036], [0, -0.26, 0, 0.014]], 4, 0.02);
  const ant = tube([[0.012, 0.19, 0, 0.009], [0.05, 0.3, 0.02, 0.008], [0.12, 0.38, 0.03, 0.008], [0.15, 0.395, 0.03, 0.019]], 5, 0.006);
  const wing = (x: number, y: number, z: number) => { const a = Math.abs(x), u = c * a + s * z, w = -s * a + c * z; return [smin(up(u, y, 0), lo(u, y, 0), 0.012), w, u] as const; };
  return {
    b: [0.62, 0.52, 0.34], n: 150,
    f: (x, y, z) => { const [d, w] = wing(x, y, z); return Math.min(smin(plate(d, w, 0.02, 0.018), body(x, y, z), 0.02), ant(Math.abs(x), y, z)); },
    paint: (x, y, z) => {
      const [d, w, u] = wing(x, y, z);
      if (Math.abs(w) > 0.05 || body(x, y, z) < 0.012) return -0.02;
      // panels between veins that fan out from the shoulder
      const a = Math.atan2(y - 0.01, u + 0.02);
      let vein = 9;
      for (const q of [0.98, 0.7, 0.42, -0.25, -0.62, -1.0]) vein = Math.min(vein, Math.abs(Math.sin(a - q)) * len2(y - 0.01, u + 0.02));
      return smin(-d - 0.034, Math.min(vein - 0.009, len2(u, y) - 0.1), 0.03);
    },
    pose: [0.2, 0.12, -0.12],
  };
}
function knot(): Model {
  const K = 0.145, Z = 0.13, N = 90;
  const px = (t: number) => (Math.sin(t) + 2 * Math.sin(2 * t)) * K, py = (t: number) => (Math.cos(t) - 2 * Math.cos(2 * t)) * K, pz = (t: number) => -Math.sin(3 * t) * Z;
  const P = Array.from({ length: N }, (_, i) => { const t = (i * 2 * Math.PI) / N; return [px(t), py(t), pz(t), t]; });
  return {
    b: [0.62, 0.62, 0.28], n: 112, pose: [0.25, 0.2, 0],
    f: (x, y, z) => {
      let d = 9, t = 0;
      for (const p of P) { const e = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2; if (e < d) { d = e; t = p[3]; } }
      // onto the true curve
      for (let i = 0; i < 3; i++) {
        const dx = (Math.cos(t) + 4 * Math.cos(2 * t)) * K, dy = (-Math.sin(t) + 4 * Math.sin(2 * t)) * K, dz = -3 * Math.cos(3 * t) * Z;
        t += ((x - px(t)) * dx + (y - py(t)) * dy + (z - pz(t)) * dz) / (dx * dx + dy * dy + dz * dz);
      }
      return len3(x - px(t), y - py(t), z - pz(t)) - 0.098;
    },
  };
}
function rings(): Model {
  const R = 0.25, r = 0.052;
  const t = (x: number, y: number, z: number) => len2(len2(x, y) - R, z) - r;
  const [c, s] = rot(1.15);
  return {
    b: [0.52, 0.36, 0.36],
    f: (x, y, z) => Math.min(t(x + 0.14, y, z), t(c * (x - 0.14) + s * z, y, -s * (x - 0.14) + c * z)),
    paint: (x, y, z) => t(x + 0.14, y, z) - 0.01, pose: [0.3, 0.2, 0.2],
  };
}
function planet(): Model {
  const [c, s] = rot(0.36);
  return {
    b: [0.7, 0.42, 0.7], n: 140,
    f: (x, y, z) => Math.min(len3(x, y, z) - 0.31, plate(Math.abs(len2(c * x + s * y, z) - 0.51) - 0.095, -s * x + c * y, 0.017 + 0.006 * Math.cos((len2(c * x + s * y, z) - 0.51) * 66), 0.012)),
    paint: (x, y, z) => len3(x, y, z) - 0.34, pose: [0, 0.3, 0],
  };
}
function cloud(): Model {
  const b = [[-0.27, -0.06, 0, 0.17], [-0.08, 0.09, 0, 0.24], [0.17, 0.03, 0.02, 0.2], [0.35, -0.09, 0, 0.13], [0.03, -0.07, 0.12, 0.19]];
  return { b: [0.6, 0.42, 0.4], f: (x, y, z) => { let d = 9; for (const [a, e, g, r] of b) d = smin(d, len3(x - a, y - e, z - g) - r, 0.055); return smax(d, -0.2 - y, 0.09); } };
}
function snow(): Model {
  return {
    b: [0.6, 0.6, 0.1], n: 150,
    f: (x, y, z) => {
      const [u, v0] = sector(x, y, 6, Math.PI / 6);
      const v = Math.abs(v0);
      const d = Math.min(capsule(u, v, z, 0, 0, 0, 0.5, 0, 0, 0.034), capsule(u, v, z, 0.2, 0, 0, 0.3, 0.1, 0, 0.027), capsule(u, v, z, 0.34, 0, 0, 0.45, 0.11, 0, 0.025));
      return smin(d, len3(u - 0.5, v, z) - 0.045, 0.03);
    },
    pose: [0.4, 0.15, 0],
  };
}
function note(): Model {
  const [c, s] = rot(0.35);
  const beam = polygon([[-0.215, 0.31], [0.31, 0.44], [0.31, 0.31], [-0.215, 0.18]]);
  return {
    b: [0.46, 0.54, 0.16],
    f: (x, y, z) => {
      const head = (hx: number, hy: number) => { const a = x - hx, e = y - hy; return ellipsoid(c * a + s * e, -s * a + c * e, z, 0.135, 0.098, 0.09); };
      return smin(smin(Math.min(head(-0.29, -0.33), head(0.235, -0.2)), Math.min(capsule(x, y, z, -0.19, -0.3, 0, -0.19, 0.27, 0, 0.027), capsule(x, y, z, 0.335 - 0.05, -0.17, 0, 0.285, 0.39, 0, 0.027)), 0.02), plate(beam(x, y) - 0.012, z, 0.04, 0.03), 0.02);
    },
    pose: [0.3, 0, 0],
  };
}
function cherry(): Model {
  const st = [tube([[-0.2, -0.13, 0, 0.015], [-0.13, 0.12, 0, 0.012], [0.08, 0.42, 0, 0.014]], 7, 0.005), tube([[0.2, -0.2, 0.04, 0.015], [0.19, 0.08, 0.02, 0.012], [0.08, 0.42, 0, 0.018]], 7, 0.005)];
  const [c, s] = rot(0.4);
  const leaf = (x: number, y: number, z: number) => { const a = x - 0.25, b = y - 0.42, u = c * a + s * b, v = -s * a + c * b; const w = 0.085 * (1 - (u / 0.19) ** 2); return Math.max(Math.abs(v) - w, Math.abs(z - 0.9 * v * v - 0.25 * u * u) - 0.012) * 0.6 - 0.004; };
  const fruit = (x: number, y: number, z: number, a: number, b: number, g: number) => { const q = len2(x - a, z - g); return ellipsoid(x - a, y - b, z - g, 0.2, 0.19, 0.2) + 0.06 * Math.exp(-q * q * 90) * (y > b ? 1 : 0.25); };
  const green = (x: number, y: number, z: number) => Math.min(st[0](x, y, z), st[1](x, y, z), leaf(x, y, z));
  return { b: [0.5, 0.56, 0.3], n: 128, f: (x, y, z) => Math.min(fruit(x, y, z, -0.2, -0.27, 0), fruit(x, y, z, 0.21, -0.34, 0.04), green(x, y, z)), paint: (x, y, z) => 0.01 - green(x, y, z) };
}
function key(): Model {
  return {
    b: [0.24, 0.6, 0.14], n: 150,
    f: (x, y, z) => {
      let bow = 9;
      for (const a of [Math.PI / 2, Math.PI / 2 + 2.094, Math.PI / 2 - 2.094]) bow = smin(bow, len2(len2(x - 0.095 * Math.cos(a), y - 0.36 - 0.095 * Math.sin(a)) - 0.082, z) - 0.03, 0.012);
      const shaft = capsule(x, y, z, 0, 0.2, 0, 0, -0.5, 0, 0.034);
      const collar = Math.min(ellipsoid(x, y - 0.17, z, 0.066, 0.028, 0.066), ellipsoid(x, y - 0.1, z, 0.052, 0.022, 0.052));
      const teeth = Math.min(box3(x - 0.09, y + 0.44, z, 0.085, 0.036, 0.024, 0.012), box3(x - 0.075, y + 0.32, z, 0.07, 0.03, 0.024, 0.012));
      return Math.min(smin(smin(shaft, bow, 0.02), collar, 0.015), smin(teeth, shaft, 0.015));
    },
    pose: [0.4, 0, -0.7],
  };
}
function pill(): Model {
  const g = (y: number) => 0.007 * Math.exp(-((y / 0.012) ** 2));
  return { b: [0.24, 0.56, 0.24], f: (x, y, z) => capsule(x, y, z, 0, -0.32, 0, 0, 0.32, 0, 0.2) + g(y) - (y > 0 ? 0.006 : 0), paint: (_x, y) => y, pose: [0.2, 0.25, -0.65] };
}
function ghost(): Model {
  return {
    b: [0.48, 0.56, 0.42], n: 120,
    f: (x, y, z) => {
      const a = Math.atan2(z, x);
      const R = 0.31 + 0.035 * clamp((0.1 - y) / 0.5, 0, 1) + 0.022 * clamp((-0.05 - y) / 0.35, 0, 1) * Math.cos(6 * a);
      const body = y > 0.18 ? len3(x, y - 0.18, z) - 0.31 : (len2(x, z) - R) * 0.92;
      const hem = -0.4 - 0.05 * Math.cos(6 * a) - y;
      const arm = ellipsoid(Math.abs(x) - 0.33, y + 0.02, z - 0.06, 0.1, 0.065, 0.065);
      return smin(smax(body, hem, 0.06), arm, 0.06);
    },
    // < -1 is dark too: eyes and a mouth with no second colour around them
    paint: (x, y, z) => { const m = Math.min(len2((Math.abs(x) - 0.105) / 0.046, (y - 0.2) / 0.07), len2(x / 0.045, (y - 0.05) / 0.055)); return z < 0 ? -0.5 : Math.min(-1 + (m - 1) * 0.3, -0.1); },
    pose: [0.25, 0, 0.06],
  };
}
function bomb(): Model {
  const fuse = tube([[0, 0.3, 0, 0.022], [0.02, 0.43, 0, 0.022], [0.12, 0.5, 0, 0.021], [0.22, 0.45, 0, 0.02], [0.3, 0.5, 0.02, 0.018]], 6, 0.005);
  const spark = (x: number, y: number, z: number) => len3(x - 0.31, y - 0.51, z - 0.02) - 0.052;
  return {
    b: [0.42, 0.64, 0.4], n: 120,
    f: (x, y, z) => Math.min(smin(len3(x, y + 0.13, z) - 0.36, plate(len2(x, z) - 0.105, y - 0.245, 0.05, 0.018), 0.02), smin(fuse(x, y, z), spark(x, y, z), 0.015)),
    paint: (x, y, z) => 0.012 - Math.min(fuse(x, y, z), spark(x, y, z)), pose: [0.2, 0.1, -0.15],
  };
}
function dice(): Model {
  const P: Record<number, [number, number][]> = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]] };
  const H = 0.33, g = 0.165;
  const pips: number[][] = [];
  ([[2, 5], [0, 3], [1, 6]] as const).forEach(([ax, k]) => { for (const [sg, m] of [[1, k], [-1, 7 - k]] as const) for (const [u, v] of P[m]) { const p = [0, 0, 0]; p[ax] = sg * (H + 0.028); p[(ax + 1) % 3] = u * g; p[(ax + 2) % 3] = v * g; pips.push(p); } });
  const pip = (x: number, y: number, z: number) => { let d = 9; for (const p of pips) d = Math.min(d, len3(x - p[0], y - p[1], z - p[2])); return d - 0.066; };
  return { b: [0.36, 0.36, 0.36], n: 120, f: (x, y, z) => smax(smax(box3(x, y, z, H, H, H, 0.075), len3(x, y, z) - 0.5, 0.03), -pip(x, y, z), 0.012), paint: (x, y, z) => 0.006 - pip(x, y, z), pose: [0.6, 0.5, 0.15] };
}
function skull(): Model {
  return {
    b: [0.42, 0.52, 0.5], n: 132,
    f: (x0, y, z) => {
      const x = Math.abs(x0);
      let d = ellipsoid(x, y - 0.12, z + 0.05, 0.345, 0.335, 0.4);
      d = smin(d, box3(x, y + 0.2, z - 0.12, 0.19, 0.15, 0.15, 0.08), 0.12);
      d = smin(d, ellipsoid(x - 0.2, y + 0.075, z - 0.16, 0.075, 0.055, 0.13), 0.09);
      d = smin(d, box3(x, y + 0.36, z - 0.13, 0.155, 0.07, 0.13, 0.05), 0.03);
      d = smax(d, -ellipsoid(x - 0.135, y - 0.03, z - 0.36, 0.09, 0.085, 0.16), 0.035);
      d = smax(d, -Math.max(ellipsoid(x - 0.022, y + 0.115, z - 0.32, 0.034, 0.06, 0.12)), 0.02);
      const tooth = Math.max(Math.abs(x - 0.055 * Math.round(x / 0.055)) - 0.006, Math.abs(y + 0.29) - 0.055);
      const gap = Math.max(Math.abs(y + 0.29) - 0.007, x - 0.16);
      return smax(d, -Math.max(Math.min(tooth, gap), 0.2 - z), 0.012);
    },
    pose: [0.4, 0.05, 0],
  };
}

export const MODELS = { heart, flame, sun, drop, moon, star, sparkle, bolt, crown, flower, butterfly, knot, rings, planet, cloud, snow, note, cherry, key, pill, ghost, bomb, dice, skull } satisfies Record<string, () => Model>;
/** built as facets, not from a field (solid.ts) */
export const FACETED = ['diamond', 'mirrorball'] as const;
export type ModelId = keyof typeof MODELS | (typeof FACETED)[number];
export const MODEL_IDS = [...Object.keys(MODELS), ...FACETED] as ModelId[];
