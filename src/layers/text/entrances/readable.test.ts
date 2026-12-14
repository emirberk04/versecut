// The readability tables (entrances / transitions) against the measurement: when an entrance or
// a transition changes, the table has to be measured again (the Director times entrances with it).
import { describe, expect, it } from 'vitest';
import { getEntrance, getEntranceMeta, listEntrances } from './index';
import { READABLE_AT, measureReadableAt, readableAt } from './readable';
import { getTransition, getTransitionMeta, listTransitions } from '../transitions';
import { TRANSITION_READABLE_AT, TRANSITION_READABLE_EXTRA, measureTransitionReadableAt, transitionReadableAt } from '../transitions/readable';

describe('readable-at tables', () => {
  it('every entrance has a measured row; the table is never earlier than the word reads, nor much later', () => {
    for (const { id } of listEntrances()) {
      expect(READABLE_AT[id], id).toBeDefined();
      const e = getEntrance(id)!;
      const meta = getEntranceMeta(id);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const m = measureReadableAt(e, meta, k, 0.01);
        const r = readableAt(id, k);
        expect(r, `${id} @${k}: table ${r} < measured ${m}`).toBeGreaterThanOrEqual(m - 0.011);
        expect(r, `${id} @${k}: table ${r} ≫ measured ${m}`).toBeLessThanOrEqual(m + 0.2);
      }
    }
  });

  it('every transition has a measured value (first word of the in-line)', () => {
    for (const { id } of listTransitions()) {
      expect(TRANSITION_READABLE_AT[id], id).toBeDefined();
      const m = measureTransitionReadableAt(getTransition(id)!, getTransitionMeta(id), 0.01);
      const r = transitionReadableAt(id);
      expect(r, `${id}: table ${r} < measured ${m}`).toBeGreaterThanOrEqual(m - 0.011);
      if (!TRANSITION_READABLE_EXTRA[id]) expect(r, `${id}: table ${r} ≫ measured ${m}`).toBeLessThanOrEqual(m + 0.05);
    }
  });
});
