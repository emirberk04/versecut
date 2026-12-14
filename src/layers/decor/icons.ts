// Icon outlines for the hand-drawn pipeline (Stage 5): Tabler Icons (MIT), 24×24 stroke paths,
// bundled as data (src/data/icons.tabler.json, fetched once by scripts/fetch-decor-assets.mjs).
// Package 12B: ids starting "om-" are OpenMoji line icons (CC BY-SA 4.0), converted to the same
// 24-unit box by scripts/build-openmoji-icons.mjs, for things the Tabler set has no good picture of.
import data from '../../data/icons.tabler.json';
import openmoji from '../../data/icons.openmoji.json';

/**
 * Package 12D — star sigils: the star polygons {n/k} drawn in one line through all n points. Every
 * song gets one of these shapes; {6/2} (two triangles, a religious sign) is left out on purpose, {9/2}
 * because it reads as a ring at emblem size.
 */
const SIGILS: readonly [number, number][] = [[5, 2], [7, 2], [7, 3], [8, 3], [9, 4]];

function sigilPath(n: number, k: number): string {
  const pt = (i: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i * k) / n;
    return `${(12 + 10.5 * Math.cos(a)).toFixed(3)} ${(12 + 10.5 * Math.sin(a)).toFixed(3)}`;
  };
  return `M${pt(0)}${Array.from({ length: n - 1 }, (_, i) => `L${pt(i + 1)}`).join('')}Z`;
}

/** Sigil icon id for u in 0..1. */
export function sigilId(u: number): string {
  const [n, k] = SIGILS[Math.min(SIGILS.length - 1, Math.floor(u * SIGILS.length))];
  return `sigil-${n}-${k}`;
}

const ICONS: Record<string, string[]> = {
  ...Object.fromEntries(SIGILS.map(([n, k]) => [`sigil-${n}-${k}`, [sigilPath(n, k)]])),
  ...(data as unknown as { icons: Record<string, string[]> }).icons,
  ...(openmoji as unknown as { icons: Record<string, string[]> }).icons,
};

/** native icon box (Tabler) */
export const ICON_BOX = 24;

export function hasIcon(id: string): boolean {
  return !!ICONS[id]?.length;
}

/** SVG path data of an icon (24×24, y down), or [] */
export function iconPaths(id: string): readonly string[] {
  return ICONS[id] ?? [];
}

export function iconIds(): string[] {
  return Object.keys(ICONS);
}
