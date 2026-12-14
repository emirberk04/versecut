// Focus registry (Stage 3b): the TextLayer publishes, every frame, where each word of the lines
// it holds (on screen + the pre-built upcoming line) sits in WORLD space; the CameraLayer reads
// it to resolve `CameraCueState.focus` (word / letter / line) into a framing target.
//
// Pure data + maths, no three.js: boxes are centre + extents in the word's own plane + the
// word plane's Euler orientation (three's default 'XYZ' order, as Object3D.rotation).
// Boxes describe the word at REST (layout placement), not mid-entrance: the camera frames
// where the word lands, the entrance animates into that frame.
//
// One registry per scene (both layers share LayerContext.scene): `getFocusRegistry(scene)`.

export interface FocusBox {
  /** world centre */
  x: number;
  y: number;
  z: number;
  /** extents in the word's own plane, world units (width along its baseline, height ascender → descender) */
  width: number;
  height: number;
  /**
   * height of the capitals, world units (optional). Framing measures "fills N % of the
   * screen" on it — what the eye reads as the word's size — while never cropping `height`.
   */
  capHeight?: number;
  /** orientation of the word plane, radians (Euler XYZ like Object3D.rotation) */
  rotX: number;
  rotY: number;
  rotZ: number;
}

export interface WordFocus extends FocusBox {
  lineIndex: number;
  wordIndex: number;
  text: string;
  isHero: boolean;
  /** the word is shown this frame (entrance started) */
  visible: boolean;
  /**
   * Letter extents along the word's baseline as fractions of `width` ([from, to] in 0..1),
   * one per character of `text`. Read from troika's caretPositions, so they exist even when
   * the word has no per-glyph meshes.
   */
  letters: [number, number][];
  /**
   * Width of the letters at rest, without the allowance a held / vocal treatment may open
   * (`width` includes it, for the camera and for keep-outs). Decor that hugs the letters
   * (underline, highlighter, circle) uses this. Absent = `width`.
   */
  restWidth?: number;
}

export interface LineFocus {
  lineIndex: number;
  /** song time of the frame it was published in */
  time: number;
  /** the line is on screen this frame (false: pre-built upcoming line) */
  onScreen: boolean;
  words: WordFocus[];
  /**
   * Stage 6D: the world turn the line is set in (radians, around the world z axis through the
   * origin). Published boxes are in the line's own (unturned) frame; the registry's readers turn
   * them: line() / word() / all() give true world boxes, view(ref) boxes relative to a camera
   * that is itself turned by `ref` (the CameraLayer frames in that frame).
   */
  worldRoll?: number;
  /**
   * Stage 6D: extra lyric boxes that are not words of the line (layout repeats: echo-grid
   * copies) — part of the decor / background keep-out, never camera targets.
   */
  extras?: FocusBox[];
  /**
   * Next-line preview (src/layers/text/ghost.ts): the line is shown only as a ghost before its
   * first word (onScreen true, its words count as shown for the keep-outs). The camera may frame
   * it as it would frame the line itself; `mode` = its planned camera mode.
   */
  ghost?: { mode: 'static' | 'track' | 'journey' };
}

/** Read access to the published boxes (the registry itself = world boxes; FocusRegistry.view = a turned camera's frame). */
export interface FocusReader {
  line(lineIndex: number): LineFocus | null;
  word(lineIndex: number, wordIndex: number): WordFocus | null;
  letter(lineIndex: number, wordIndex: number, letterIndex: number): FocusBox | null;
  all(): LineFocus[];
}

/** A box turned by `a` radians around the world z axis (through the origin). */
export function turnBoxZ<T extends FocusBox>(b: T, a: number): T {
  if (!a) return b;
  const c = Math.cos(a), s = Math.sin(a);
  const out = { ...b, x: b.x * c - b.y * s, y: b.x * s + b.y * c };
  if (b.rotX === 0 && b.rotY === 0) { out.rotZ = b.rotZ + a; return out; }
  // R = Rz(a) · Rx·Ry·Rz (three 'XYZ'), back to XYZ Euler
  const m = xyzMatrix(b.rotX, b.rotY, b.rotZ);
  const r = [
    [c * m[0][0] - s * m[1][0], c * m[0][1] - s * m[1][1], c * m[0][2] - s * m[1][2]],
    [s * m[0][0] + c * m[1][0], s * m[0][1] + c * m[1][1], s * m[0][2] + c * m[1][2]],
    m[2],
  ];
  const ry = Math.asin(Math.max(-1, Math.min(1, r[0][2])));
  if (Math.abs(r[0][2]) < 0.9999999) {
    out.rotX = Math.atan2(-r[1][2], r[2][2]);
    out.rotZ = Math.atan2(-r[0][1], r[0][0]);
  } else {
    out.rotX = Math.atan2(r[2][1], r[1][1]);
    out.rotZ = 0;
  }
  out.rotY = ry;
  return out;
}

/** rotation matrix of three's Euler 'XYZ' (Rx·Ry·Rz), rows */
function xyzMatrix(rx: number, ry: number, rz: number): number[][] {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  return [
    [cy * cz, -cy * sz, sy],
    [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy],
    [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy],
  ];
}

function turnLine(l: LineFocus, a: number): LineFocus {
  if (!a) return l;
  return { ...l, words: l.words.map((w) => turnBoxZ(w, a)), extras: l.extras?.map((b) => turnBoxZ(b, a)) };
}

export class FocusRegistry implements FocusReader {
  private lines = new Map<number, LineFocus>();
  private stamp = 0;
  private seen = new Map<number, number>();

  /** Start a frame: lines not published again before endFrame() are dropped. */
  beginFrame(): void {
    this.stamp++;
  }

  publishLine(line: LineFocus): void {
    this.lines.set(line.lineIndex, line);
    this.seen.set(line.lineIndex, this.stamp);
  }

  endFrame(): void {
    for (const [idx, s] of this.seen) {
      if (s !== this.stamp) { this.seen.delete(idx); this.lines.delete(idx); }
    }
  }

  clear(): void {
    this.lines.clear();
    this.seen.clear();
  }

  line(lineIndex: number): LineFocus | null {
    return this.turned(lineIndex, 0);
  }

  word(lineIndex: number, wordIndex: number): WordFocus | null {
    const l = this.lines.get(lineIndex);
    const w = l?.words[wordIndex];
    return w ? turnBoxZ(w, l!.worldRoll ?? 0) : null;
  }

  /**
   * Boxes as seen by a camera turned by `ref` radians (the camera composes its own frame with
   * Rz(ref)): every line is turned by its worldRoll − ref. With no world turns this is the
   * registry itself.
   */
  view(ref: number): FocusReader {
    const lines = [...this.lines.values()];
    if (lines.every((l) => (l.worldRoll ?? 0) === ref) && ref === 0) return this;
    const reg = this;
    return {
      line: (i) => reg.turned(i, ref),
      word: (i, j) => reg.turned(i, ref)?.words[j] ?? null,
      letter: (i, j, k) => { const w = reg.turned(i, ref)?.words[j]; return w ? letterBox(w, k) : null; },
      all: () => [...reg.lines.keys()].map((i) => reg.turned(i, ref)!),
    };
  }

  private turned(lineIndex: number, ref: number): LineFocus | null {
    const l = this.lines.get(lineIndex);
    return l ? turnLine(l, (l.worldRoll ?? 0) - ref) : null;
  }

  letter(lineIndex: number, wordIndex: number, letterIndex: number): FocusBox | null {
    const w = this.word(lineIndex, wordIndex);
    return w ? letterBox(w, letterIndex) : null;
  }

  /** every published line (world boxes) */
  all(): LineFocus[] {
    return [...this.lines.keys()].map((i) => this.turned(i, 0)!);
  }
}

const registries = new WeakMap<object, FocusRegistry>();

/** The registry shared by every layer of one scene (key: LayerContext.scene). */
export function getFocusRegistry(key: object): FocusRegistry {
  let r = registries.get(key);
  if (!r) { r = new FocusRegistry(); registries.set(key, r); }
  return r;
}

// ---- maths --------------------------------------------------------------------------------

export type Vec3 = [number, number, number];

/** Rotate v by Euler angles in three's 'XYZ' order (matrix Rx·Ry·Rz, i.e. z first). */
export function rotateXYZ(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  let [x, y, z] = v;
  // Rz
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  // Ry
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c + z * s, -x * s + z * c];
  // Rx
  c = Math.cos(rx); s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  return [x, y, z];
}

/** Point of a box given in the box's own plane (dx along its baseline, dy up), in world space. */
export function boxPoint(b: FocusBox, dx: number, dy: number): Vec3 {
  const [x, y, z] = rotateXYZ([dx, dy, 0], b.rotX, b.rotY, b.rotZ);
  return [b.x + x, b.y + y, b.z + z];
}

/** The four corners of a box in world space. */
export function boxCorners(b: FocusBox): Vec3[] {
  const w = b.width / 2;
  const h = b.height / 2;
  return [boxPoint(b, -w, -h), boxPoint(b, w, -h), boxPoint(b, w, h), boxPoint(b, -w, h)];
}

/** Box of one letter of a word (same plane / height; centre moved along the baseline). */
export function letterBox(w: WordFocus, letterIndex: number): FocusBox | null {
  const n = w.letters.length;
  if (n === 0) return null;
  const i = Math.max(0, Math.min(n - 1, Math.round(letterIndex)));
  const [f0, f1] = w.letters[i];
  const mid = ((f0 + f1) / 2 - 0.5) * w.width;
  const [x, y, z] = boxPoint(w, mid, 0);
  return {
    x, y, z, width: Math.max(1e-3, (f1 - f0) * w.width), height: w.height, capHeight: w.capHeight,
    rotX: w.rotX, rotY: w.rotY, rotZ: w.rotZ,
  };
}

/** Evenly spaced letter fractions (fallback when caret positions are not available). */
export function evenLetters(count: number): [number, number][] {
  return Array.from({ length: count }, (_, i) => [i / count, (i + 1) / count] as [number, number]);
}

/**
 * World box of a word from its layout placement (TextLayer slot) and its rest rect in word
 * units (`rect` = [minX, minY, maxX, maxY] relative to the anchor, before `scale`).
 */
export function wordBoxFromPlacement(
  placement: { x: number; y: number; z: number; rotX: number; rotY: number; rotZ: number; scale: number },
  rect: [number, number, number, number],
  widthFactor = 1,
  /** cap height in word units (before scale) */
  capHeight?: number,
): FocusBox {
  const s = placement.scale;
  const cx = ((rect[0] + rect[2]) / 2) * s;
  const cy = ((rect[1] + rect[3]) / 2) * s;
  const [x, y, z] = rotateXYZ([cx, cy, 0], placement.rotX, placement.rotY, placement.rotZ);
  return {
    x: placement.x + x, y: placement.y + y, z: placement.z + z,
    width: (rect[2] - rect[0]) * s * widthFactor, height: (rect[3] - rect[1]) * s,
    ...(capHeight !== undefined ? { capHeight: capHeight * s } : {}),
    rotX: placement.rotX, rotY: placement.rotY, rotZ: placement.rotZ,
  };
}
