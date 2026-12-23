import { describe, expect, it } from 'vitest';

import { decideEntityAnchorRefusal } from './entity-anchor-plan';

const note = 'note';
const other = 'other';

describe('decideEntityAnchorRefusal', () => {
   const anchored = { id: 'anchored', toId: note, anchoredText: 'May' };

   it('allows no anchors, and an anchor whose link points at words of the entity', () => {
      expect(decideEntityAnchorRefusal(note, [], [])).toBeUndefined();
      expect(
         decideEntityAnchorRefusal(note, ['anchored'], [anchored]),
      ).toBeUndefined();
   });

   it.each([
      ['the caller cannot see', []],
      [
         'that points at words of another entity',
         [{ ...anchored, toId: other }],
      ],
      [
         'that points at the whole entity',
         [{ ...anchored, anchoredText: null }],
      ],
      ['that is a list', [{ ...anchored, toId: null, anchoredText: null }]],
   ])('refuses an anchor on a link %s', (_name, found) => {
      expect(decideEntityAnchorRefusal(note, ['anchored'], found)).toBe(
         'anchor_not_allowed',
      );
   });

   it('refuses when one of several anchors is not allowed', () => {
      expect(
         decideEntityAnchorRefusal(note, ['anchored', 'missing'], [anchored]),
      ).toBe('anchor_not_allowed');
   });
});
