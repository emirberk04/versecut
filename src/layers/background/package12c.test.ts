// Package 12C: the world turns with the camera and comes home; upright scenes after a world-turn;
// the chrome object's place; motif homes; balance.
import { describe, expect, it } from 'vitest';
import { SCENE_SKETCHES } from '../../ui/customizeArt';
import { NO_TURN, TURN_LAP, uprightTurn, worldTurn, type WorldTurn } from './gpu/view';
import { SCENE_IDS } from './scenes';
import { relicPlace } from './scenes/chromeRelic';
import { MOTIF_SCENES, MOTIF_SECOND, SCENE_TRIM, motifBonuses, motifOverride } from './selectScene';

const t = (): WorldTurn => ({ ...NO_TURN });
const A = 16 / 9;

describe('worldTurn (carousel / overhead)', () => {
  it('is exactly home at rest', () => {
    const w = worldTurn(0, 0, A, t());
    expect([w.pan, w.mix, w.amount, w.keystone, w.spin, w.sink, w.scale].map((x) => x + 0)).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });

  it('a full lap ends on the picture it started from, dissolving half way', () => {
    for (const dir of [1, -1]) {
      const early = worldTurn(dir * 0.3 * Math.PI * 2, 0, A, t());
      expect(early.mix).toBe(0);
      const late = worldTurn(dir * 0.999 * Math.PI * 2, 0, A, t());
      // the picture shown at the end of the lap is the second pass, and it is nearly home
      const shown = late.mix > 0.5 ? late.panB : late.pan;
      expect(Math.abs(shown)).toBeLessThan(0.02 * TURN_LAP * A);
    }
    let prev = worldTurn(0, 0, A, t()).pan;
    for (let i = 1; i <= 40; i++) {
      const w = worldTurn((i / 40) * 0.35 * Math.PI * 2, 0, A, t());
      expect(Math.abs(w.pan - prev)).toBeLessThan(0.1 * TURN_LAP * A); // glides, never jumps
      prev = w.pan;
    }
  });

  it('looking down tips the plane', () => {
    const w = worldTurn(0, 1.2, A, t());
    expect(Math.abs(w.keystone)).toBeGreaterThan(0.1);
    expect(w.scale).toBeGreaterThan(1);
  });
});

describe('uprightTurn (after a world-turn)', () => {
  it('ordinary camera rolls never reach it', () => {
    for (const deg of [-29, -12, 0, 8, 22, 30]) {
      const w = uprightTurn((deg * Math.PI) / 180, t());
      const shown = w.mix >= 1 || w.up === w.upB ? w.up : w.mix > 0.5 ? w.upB : w.up;
      const eff = w.mix === 1 ? w.upB : shown;
      expect(Math.abs(eff) < 1e-9 || Math.abs(w.mix - 1) < 1e-9, String(deg)).toBe(true);
    }
  });

  it('stands up for every quarter turn, dissolving once on the way', () => {
    for (const k of [-2, -1, 1, 2, 3]) {
      const w = uprightTurn((k * Math.PI) / 2, t());
      expect(w.mix).toBe(0);
      expect(w.up).toBeCloseTo((k * Math.PI) / 2, 6);
    }
    // a carousel lap closing with the second pass keeps the room upright too
    const lap = uprightTurn(0.02, worldTurn(0.8 * Math.PI * 2, 0, A, t()));
    expect(lap.mix).toBe(1);
    expect([lap.up, lap.upB]).toEqual([0, 0]);
    const mid = uprightTurn(Math.PI / 4, t());
    expect(mid.mix).toBeCloseTo(0.5, 5);
    expect([mid.up, mid.upB]).toEqual([0, Math.PI / 2]);
  });
});

describe('chrome object placement', () => {
  it('stands beside a narrow lyric, clear of it, and mostly in the picture for a wide one', () => {
    const [x, , s] = relicPlace([0, 0, 0.35, 0.2], A, 0.9);
    expect(Math.abs(x) - 0.86 * s * 0.6).toBeGreaterThan(0.35);
    for (const r of [0.1, 0.9]) for (const cy of [-0.2, 0, 0.2]) {
      const [wx, wy, ws] = relicPlace([0, cy, 0.85, 0.2], A, r);
      expect(Math.abs(wx)).toBeLessThan(A / 2);
      expect(Math.abs(wy) + ws * 0.4).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });
});

describe('scene table, package 12C', () => {
  it('the home scene of a concept gets the full bonus, its further scenes a part', () => {
    const b = motifBonuses({ water: 8 }, 0.3);
    expect(b.caustics!.bonus).toBeCloseTo(b['rain-glass']!.bonus * MOTIF_SECOND, 6);
    expect(motifOverride({ water: 4 })!.id).toBe('rain-glass');
    for (const list of Object.values(MOTIF_SCENES)) for (const id of list) expect(SCENE_IDS).toContain(id);
  });

  it('trims stay small', () => {
    for (const v of Object.values(SCENE_TRIM)) expect(Math.abs(v)).toBeLessThanOrEqual(0.8);
  });

  it('every sketch belongs to a scene', () => {
    for (const id of Object.keys(SCENE_SKETCHES)) expect(SCENE_IDS).toContain(id);
  });
});
