// Signed distance helpers for the song's objects (models.ts). Plain numbers, no allocation.
export type Sdf = (x: number, y: number, z: number) => number;

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const len2 = (a: number, b: number) => Math.sqrt(a * a + b * b);
export const len3 = (a: number, b: number, c: number) => Math.sqrt(a * a + b * b + c * c);

/** union with a fillet of radius ~k */
export const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k / 6; };
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export const ellipsoid = (x: number, y: number, z: number, a: number, b: number, c: number) => {
  const k0 = len3(x / a, y / b, z / c), k1 = len3(x / (a * a), y / (b * b), z / (c * c));
  return k1 < 1e-9 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
};
export const box3 = (x: number, y: number, z: number, a: number, b: number, c: number, r: number) => {
  const qx = Math.abs(x) - a + r, qy = Math.abs(y) - b + r, qz = Math.abs(z) - c + r;
  return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
/** 2D distance → a plate of half thickness h with edges rounded by r */
export const plate = (d2: number, z: number, h: number, r: number) => {
  const a = d2 + r, b = Math.abs(z) - h + r;
  return Math.min(Math.max(a, b), 0) + len2(Math.max(a, 0), Math.max(b, 0)) - r;
};
/** 2D distance → a cushion: full thickness t from depth r inwards */
export const cushion = (d2: number, z: number, r: number, t: number) => (len2(Math.max(d2 + r, 0) / r, z / t) - 1) * Math.min(r, t);
export const capsule = (x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) => {
  const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return len3(px - dx * h, py - dy * h, pz - dz * h) - r;
};

/** a tube of changing radius through points [x, y, z, r], resampled on a Catmull-Rom curve */
export function tube(pts: readonly (readonly number[])[], steps = 6, k = 0.02): Sdf {
  const c: number[][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      c.push([0, 1, 2, 3].map((j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  c.push([...pts[pts.length - 1]]);
  return (x, y, z) => {
    let d = 1e9;
    for (let i = 0; i < c.length - 1; i++) {
      const a = c[i], b = c[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
      const h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz + 1e-12), 0, 1);
      const e = len3(px - dx * h, py - dy * h, pz - dz * h) - Math.max(0.002, mix(a[3], b[3], h));
      d = k > 0 ? smin(d, e, k) : Math.min(d, e);
    }
    return d;
  };
}

/** exact 2D distance to a polygon */
export function polygon(v: readonly (readonly [number, number])[]): (x: number, y: number) => number {
  return (x, y) => {
    let d = 1e9, s = 1;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
      const ex = v[j][0] - v[i][0], ey = v[j][1] - v[i][1], wx = x - v[i][0], wy = y - v[i][1];
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
      const bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= v[i][1], c2 = y < v[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}
/** fold the plane into one of n equal sectors around the origin; returns the point with its sector along +x */
const F: [number, number] = [0, 0];
export function sector(x: number, y: number, n: number, off = 0): [number, number] {
  const a = (Math.PI * 2) / n;
  let t = Math.atan2(y, x) - off;
  t -= a * Math.round(t / a);
  const r = len2(x, y);
  F[0] = r * Math.cos(t); F[1] = r * Math.sin(t);
  return F;
}
