// OpenMoji line icons → src/data/icons.openmoji.json (package 12B). Offline: reads the SVGs already in
// public/emoji/openmoji (CC BY-SA 4.0) and turns the ones the concept dictionary uses (drawing: "om-…")
// plus the manicule into plain path data on the 24-unit icon box of the Rough.js pipeline.
//   node scripts/build-openmoji-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// path-data-parser is a dependency of roughjs (nothing new is installed)
const { parsePath, absolutize, normalize } = createRequire(createRequire(join(root, 'package.json')).resolve('roughjs'))('path-data-parser');

const dict = JSON.parse(readFileSync(join(root, 'src/data/concepts.en.json'), 'utf8')).concepts;
/** doodles drawn from an OpenMoji outline (src/layers/decor/doodles.ts) */
const DOODLES = ['1F449'];
const codes = [...new Set([...dict.map((c) => c.drawing).filter((d) => d?.startsWith('om-')).map((d) => d.slice(3).toUpperCase()), ...DOODLES])].sort();

const attr = (tag, name, d = 0) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? (name === 'd' || name === 'points' || name === 'transform' ? m[1] : Number(m[1])) : d; };
function toPath(tag) {
  const kind = tag.match(/^<(\w+)/)[1];
  const a = (n, d) => attr(tag, n, d);
  if (kind === 'path') return a('d', '');
  if (kind === 'line') return `M${a('x1')} ${a('y1')}L${a('x2')} ${a('y2')}`;
  if (kind === 'circle' || kind === 'ellipse') {
    const rx = kind === 'circle' ? a('r') : a('rx'), ry = kind === 'circle' ? a('r') : a('ry');
    const cx = a('cx'), cy = a('cy');
    return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
  }
  if (kind === 'rect') { const x = a('x'), y = a('y'), w = a('width'), h = a('height'); return `M${x} ${y}H${x + w}V${y + h}H${x}Z`; }
  if (kind === 'polygon' || kind === 'polyline') {
    const p = a('points', '').trim().split(/[\s,]+/).map(Number);
    return p.reduce((s, v, i) => s + (i % 2 ? ` ${v}` : `${i ? 'L' : 'M'}${v}`), '') + (kind === 'polygon' ? 'Z' : '');
  }
  return '';
}
function one(name, v) {
  if (name === 'matrix') return (x, y) => [v[0] * x + v[2] * y + v[4], v[1] * x + v[3] * y + v[5]];
  if (name === 'rotate') {
    const r = (v[0] * Math.PI) / 180, cx = v[1] ?? 0, cy = v[2] ?? 0, c = Math.cos(r), s = Math.sin(r);
    return (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  }
  if (name === 'translate') return (x, y) => [x + v[0], y + (v[1] ?? 0)];
  throw new Error(`transform ${name}`);
}
/** a transform list applies right to left */
function matrix(t) {
  const list = [...(t || '').matchAll(/(\w+)\(([^)]*)\)/g)].map((m) => one(m[1], m[2].trim().split(/[\s,]+/).map(Number)));
  return (x, y) => list.reduceRight((p, f) => f(p[0], p[1]), [x, y]);
}

const icons = {};
for (const code of codes) {
  const svg = readFileSync(join(root, 'public/emoji/openmoji', `${code}.svg`), 'utf8');
  const segs = [];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const tag of svg.match(/<(path|line|circle|ellipse|rect|polygon|polyline)\b[^>]*>/g) ?? []) {
    const f = matrix(attr(tag, 'transform', ''));
    const path = normalize(absolutize(parsePath(toPath(tag)))).map(({ key, data }) => {
      const out = [];
      for (let i = 0; i + 1 < data.length; i += 2) {
        const [x, y] = f(data[i], data[i + 1]);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
        out.push(x, y);
      }
      return { key, data: out };
    });
    segs.push(path);
  }
  // the art fills 21 of the 24 units (like the Tabler set), centred
  const k = 21 / Math.max(box[2] - box[0], box[3] - box[1]);
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  const n = (v) => String(Math.round(v * 100) / 100);
  icons[`om-${code.toLowerCase()}`] = segs.map((p) => p.map(({ key, data }) => key + data.map((v, i) => n((v - (i % 2 ? cy : cx)) * k + 12)).join(' ')).join(''));
}
writeFileSync(join(root, 'src/data/icons.openmoji.json'), JSON.stringify({
  source: 'OpenMoji (CC BY-SA 4.0) — https://openmoji.org — line icons converted to path data on a 24×24 box by scripts/build-openmoji-icons.mjs; this file is shared under the same license',
  icons,
}, null, 1) + '\n');
console.log(`${codes.length} icons, ${(JSON.stringify(icons).length / 1024).toFixed(0)} KB`);
