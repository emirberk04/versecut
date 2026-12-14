import { PerspectiveCamera, Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import type { FrameLight } from '../../core/types';
import { FocusRegistry, type WordFocus } from '../shared/focus';
import { emptySpot, spotAt } from './spot';

const ASPECT = 16 / 9;
const cam = new PerspectiveCamera(40, ASPECT, 1, 10000);
cam.position.z = 500 / Math.tan((20 * Math.PI) / 180);
cam.updateMatrixWorld();
const vp = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements;
const word = (i: number, x: number): WordFocus => ({
  lineIndex: 3, wordIndex: i, text: 'x', isHero: false, visible: true, letters: [], x, y: 100, z: 0, width: 200, height: 80, rotX: 0, rotY: 0, rotZ: 0,
});
const reg = new FocusRegistry();
reg.publishLine({ lineIndex: 3, time: 0, onScreen: true, words: [word(0, -400), word(1, 400)] });
const light = (over: Partial<FrameLight>): FrameLight => ({
  amount: 1, ambient: 0.05, target: { lineIndex: 3, wordIndex: 1 }, from: { lineIndex: 3, wordIndex: 0 }, since: 10, travelSec: 0.5, blockIndex: 2, ...over,
});

describe('single light pool', () => {
  it('glides from word to word and covers the word it is on', () => {
    const at = (t: number) => spotAt(light({}), t, reg, vp, ASPECT, emptySpot());
    expect(at(10).x).toBeCloseTo(-0.4, 3);
    expect(at(10.25).x).toBeCloseTo(0, 3);
    const s = at(11);
    expect(s.x).toBeCloseTo(0.4, 3);
    expect(s.y).toBeCloseTo(0.1, 3);
    // the box's corners lie inside the ellipse
    expect((0.1 / s.rx) ** 2 + (0.04 / s.ry) ** 2).toBeLessThan(1);
    expect(s.pool).toBe(1);
  });
  it('comes on at a word, goes out between lines, and is nothing outside the section', () => {
    expect(spotAt(light({ from: null }), 10, reg, vp, ASPECT, emptySpot()).pool).toBe(0);
    expect(spotAt(light({ from: null }), 11, reg, vp, ASPECT, emptySpot()).pool).toBe(1);
    expect(spotAt(light({ target: null }), 11, reg, vp, ASPECT, emptySpot()).pool).toBeCloseTo(0, 9);
    expect(spotAt(null, 11, reg, vp, ASPECT, emptySpot())).toMatchObject({ amount: 0, pool: 0 });
  });
});
