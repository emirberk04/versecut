import { describe, expect, it } from 'vitest';
import type { LineFocus, WordFocus } from '../shared/focus';
import { SCENES } from './scenes';
import { SILHOUETTE_HALF_W } from './scenes/doubleExposure';
import {
  DEFAULT_TEXT_BOX, SectionBoxLatch, TEXT_BOX_PAD, TextBoxTracker, lineScreenBox, placeBeside, projectToScreen, sideAwayFrom,
  type ScreenBox,
} from './textBox';
import type { SceneDrive, SceneVariation } from './scenes/types';

// a simple camera: looking down −z from z = D, vertical fov such that the plane z = 0 shows
// exactly 1000 units of height (the stage); column-major like three's Matrix4.elements
const D = 1000;
const ASPECT = 16 / 9;
function viewProj(camX = 0, camY = 0): number[] {
  const f = (2 * D) / 1000; // 1 / tan(fov/2) with tan(fov/2) = 500 / D
  const n = 1, far = 10000;
  const A = -(far + n) / (far - n), B = (-2 * far * n) / (far - n);
  // projection · view (view = translate(−camX, −camY, −D))
  const P = [f / ASPECT, 0, 0, 0, 0, f, 0, 0, 0, 0, A, -1, 0, 0, B, 0];
  const tx = -camX, ty = -camY, tz = -D;
  const m = [...P];
  m[12] = P[0] * tx + P[4] * ty + P[8] * tz + P[12];
  m[13] = P[1] * tx + P[5] * ty + P[9] * tz + P[13];
  m[14] = P[2] * tx + P[6] * ty + P[10] * tz + P[14];
  m[15] = P[3] * tx + P[7] * ty + P[11] * tz + P[15];
  return m;
}

const word = (x: number, y: number, width: number, height: number, z = 0, over: Partial<WordFocus> = {}): WordFocus => ({
  x, y, z, width, height, rotX: 0, rotY: 0, rotZ: 0, lineIndex: 0, wordIndex: 0, text: 'w', isHero: false, visible: true, letters: [], ...over,
});
const line = (words: WordFocus[], onScreen = true): LineFocus => ({ lineIndex: 0, time: 0, onScreen, words });
const close = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], -Math.log10(eps) - 1));

describe('lyric box projection', () => {
  it('maps the stage plane to screen heights', () => {
    const m = viewProj();
    close(projectToScreen(m, 0, 0, 0, ASPECT)!, [0, 0]);
    close(projectToScreen(m, 0, 500, 0, ASPECT)!, [0, 0.5]);
    close(projectToScreen(m, 400, -250, 0, ASPECT)!, [0.4, -0.25]);
    expect(projectToScreen(m, 0, 0, 2000, ASPECT)).toBeNull(); // behind the camera
  });

  it('unions the words of the lines on screen and follows the camera', () => {
    const lines = [line([word(-200, 100, 300, 100), word(250, -50, 200, 80)]), line([word(900, 400, 100, 100)], false)];
    close(lineScreenBox(lines, viewProj(), ASPECT)!, [0, 0.03, 0.35, 0.12]);
    // camera moved right by 100 → box moves left by 0.1
    close(lineScreenBox(lines, viewProj(100, 0), ASPECT)!, [-0.1, 0.03, 0.35, 0.12]);
    expect(lineScreenBox([], viewProj(), ASPECT)).toBeNull();
    expect(lineScreenBox([line([word(0, 0, 100, 100)], false)], viewProj(), ASPECT)).toBeNull();
  });

  it('skips words behind the camera and clips to the screen', () => {
    const b = lineScreenBox([line([word(0, 0, 200, 100), word(0, 0, 100, 100, 3000), word(5000, 0, 100, 100)])], viewProj(), ASPECT)!;
    expect(b[0] + b[2]).toBeCloseTo(0.1, 6); // the word far off screen does not count
    expect(b[0] - b[2]).toBeCloseTo(-0.1, 6);
  });
});

describe('lyric box smoothing', () => {
  it('starts at the default, snaps to the first box, holds while empty', () => {
    const t = new TextBoxTracker();
    close(t.box, DEFAULT_TEXT_BOX);
    t.update([0.3, 0.1, 0.2, 0.1], 1 / 60);
    close(t.box, [0.3, 0.1, 0.2, 0.1]);
    for (let i = 0; i < 300; i++) t.update(null, 1 / 60);
    close(t.box, [0.3, 0.1, 0.2, 0.1]);
  });

  it('grows fast, shrinks / moves slowly, never jumps', () => {
    const t = new TextBoxTracker();
    t.update([0, 0, 0.2, 0.1], 0);
    const big: ScreenBox = [0, 0, 0.6, 0.2];
    t.update(big, 0.1);
    const grown = t.box[2];
    expect(grown).toBeGreaterThan(0.2 + 0.4 * 0.5); // ≥ 50 % of the way in 0.1 s
    const t2 = new TextBoxTracker();
    t2.update(big, 0);
    t2.update([0, 0, 0.2, 0.1], 0.1);
    expect(t2.box[2]).toBeGreaterThan(0.6 - 0.4 * 0.3); // < 30 % of the shrink in 0.1 s
    // per frame the box never moves further than the frame's share of the way
    const t3 = new TextBoxTracker();
    t3.update([-0.5, 0, 0.2, 0.1], 0);
    let prev = t3.box[0];
    for (let i = 0; i < 120; i++) {
      t3.update([0.5, 0, 0.2, 0.1], 1 / 60);
      expect(Math.abs(t3.box[0] - prev)).toBeLessThan(0.1);
      prev = t3.box[0];
    }
    expect(t3.box[0]).toBeGreaterThan(0.3);
  });

  it('snaps on a seek', () => {
    const t = new TextBoxTracker();
    t.update([0, 0, 0.2, 0.1], 0);
    t.update([0.5, 0.2, 0.1, 0.1], 1 / 60, true);
    close(t.box, [0.5, 0.2, 0.1, 0.1]);
  });

  it('the section latch only changes at section cuts (and once at the first real box)', () => {
    const t = new TextBoxTracker();
    const l = new SectionBoxLatch();
    l.update(0, t);
    close(l.box, DEFAULT_TEXT_BOX);
    t.update([0.4, 0, 0.2, 0.1], 0);
    l.update(0, t);
    close(l.box, [0.4, 0, 0.2, 0.1]);
    t.update([-0.4, 0, 0.2, 0.1], 0, true);
    l.update(0, t);
    close(l.box, [0.4, 0, 0.2, 0.1]); // same section: held
    l.update(1, t);
    close(l.box, [-0.4, 0, 0.2, 0.1]);
  });
});

describe('keep-out placement', () => {
  it('puts a shape on the side away from the text', () => {
    expect(sideAwayFrom([0.3, 0, 0.2, 0.1], 1)).toBe(-1);
    expect(sideAwayFrom([-0.3, 0, 0.2, 0.1], -1)).toBe(1);
    expect(sideAwayFrom([0.02, 0, 0.2, 0.1], -1)).toBe(-1);
  });

  it('a placed shape clears the box + pad, and shrinks to fit', () => {
    for (const box of [[0, 0, 0.3, 0.1], [0.25, 0, 0.35, 0.2], [-0.2, 0.1, 0.5, 0.2]] as ScreenBox[]) {
      const side = sideAwayFrom(box, 1);
      for (const halfW of SILHOUETTE_HALF_W) {
        const { x, scale } = placeBeside(box, side, ASPECT, halfW, 1);
        const innerEdge = side * x - halfW * scale;
        const boxEdge = side * box[0] + box[2] + TEXT_BOX_PAD;
        expect(innerEdge).toBeGreaterThanOrEqual(boxEdge - 1e-9);
        expect(scale).toBeLessThanOrEqual(1);
      }
    }
    // the text fills the screen: squeezed to the minimum (the scene fades it)
    expect(placeBeside([0, 0, 0.85, 0.3], 1, ASPECT, 0.47, 1).scale).toBe(0.3);
  });

  it('double-exposure: side + size from the section box, never the live one', () => {
    const v: SceneVariation = { hue: 0, speed: 1, density: 1, warp: 0.5, r: [0.2, 0.5, 0.5, 0.1] };
    const base = {
      time: 10, travel: 8, energy: 0.5, level: 0.6, warm: 0.3, bass: 0.2, pulse: 0.1, snare: 0, story: { tide: 0.35, age: 0.2, turn: 0, hush: 0 }, spark: 0, treble: 0.2, calm: 0, text: 1, beat: 20, beatLocked: 1, aspect: ASPECT,
    };
    const d = (live: ScreenBox, section: ScreenBox): SceneDrive => ({ ...base, textBox: live, textBoxSection: section });
    const a = SCENES['double-exposure'].params(d([0.3, 0, 0.3, 0.1], [0.3, 0, 0.3, 0.1]), v).a;
    expect(a[1]).toBeLessThan(0); // text on the right → silhouette left
    const b = SCENES['double-exposure'].params(d([-0.5, 0, 0.3, 0.1], [0.3, 0, 0.3, 0.1]), v).a;
    expect(b).toEqual(a);
    const c = SCENES['double-exposure'].params(d([0.3, 0, 0.3, 0.1], [-0.3, 0, 0.3, 0.1]), v).a;
    expect(c[1]).toBeGreaterThan(0);
  });
});

describe('shown vs line box', () => {
  it('the keep-out covers the shown words + the next one; the line box all of them', () => {
    const ws = [word(-600, 0, 200, 100, 0, { visible: true }), word(-300, 0, 200, 100, 0, { visible: false }), word(300, 0, 200, 100, 0, { visible: false })];
    const shown = lineScreenBox([line(ws)], viewProj(), ASPECT, 'shown')!;
    close(shown, [-0.45, 0, 0.25, 0.05]);
    const all = lineScreenBox([line(ws)], viewProj(), ASPECT, 'line')!;
    close(all, [-0.15, 0, 0.55, 0.05]);
  });

  it('the section latch re-takes the box once when the section\'s first new line shows', () => {
    const t = new TextBoxTracker();
    const l = new SectionBoxLatch();
    t.update([0.4, 0, 0.2, 0.1], 0);
    l.update(0, t, 3);
    t.update([-0.4, 0, 0.2, 0.1], 0, true);
    l.update(1, t, 3); // cut while line 3 is still up
    close(l.box, [-0.4, 0, 0.2, 0.1]);
    t.update([0.1, 0, 0.3, 0.1], 0, true);
    l.update(1, t, 4); // the section's first line
    close(l.box, [0.1, 0, 0.3, 0.1]);
    t.update([0.5, 0, 0.3, 0.1], 0, true);
    l.update(1, t, 5); // later lines: held
    close(l.box, [0.1, 0, 0.3, 0.1]);
  });
});
