import { describe, expect, it } from 'vitest';

import {
   decideRelationshipStaleness,
   decideRollUp,
   type RelationshipStalenessInput,
} from './relationship-staleness';

// A reference whose snapshot matches its live, active target
const fresh: RelationshipStalenessInput = {
   kind: 'reference',
   targetAvailability: 'live',
   snapshot: { version: 2, revision: 3 },
   isAnchorRemoved: false,
   target: { version: 2, revision: 3, status: 'active' },
};

type Overrides = Omit<Partial<RelationshipStalenessInput>, 'target'> & {
   target?: Partial<RelationshipStalenessInput['target']>;
};

const decide = (overrides: Overrides = {}) =>
   decideRelationshipStaleness({
      ...fresh,
      ...overrides,
      target: { ...fresh.target, ...overrides.target },
   });

describe('decideRelationshipStaleness', () => {
   it('has no mark and no attention when the snapshot matches the target', () => {
      expect(decide()).toEqual({});
   });

   it('is edited and standard when only the revision is ahead', () => {
      expect(decide({ target: { revision: 4 } })).toEqual({
         mark: 'edited',
         attention: 'standard',
      });
   });

   it('is changed and urgent when the version is ahead', () => {
      expect(decide({ target: { version: 3 } })).toEqual({
         mark: 'changed',
         attention: 'urgent',
      });
   });

   it('is changed when the version is ahead and the revision stayed', () => {
      // A version save keeps `revision`: the counters are independent
      expect(decide({ target: { version: 3, revision: 3 } }).mark).toBe(
         'changed',
      );
   });

   it('is changed, not edited, when both are ahead', () => {
      expect(decide({ target: { version: 3, revision: 4 } }).mark).toBe(
         'changed',
      );
   });

   it('is anchor_removed and urgent whatever the counters say', () => {
      const expected = { mark: 'anchor_removed', attention: 'urgent' };

      expect(decide({ isAnchorRemoved: true })).toEqual(expected);
      expect(
         decide({
            isAnchorRemoved: true,
            target: { version: 3, revision: 4 },
         }),
      ).toEqual(expected);
   });

   it('gives an association no mark for a removed anchor', () => {
      expect(decide({ kind: 'association', isAnchorRemoved: true })).toEqual(
         {},
      );
   });

   it.each(['deprecated', 'superseded'] as const)(
      'is urgent for a %s target with nothing moved',
      (status) => {
         expect(decide({ target: { status } })).toEqual({
            attention: 'urgent',
         });
      },
   );

   it('is urgent for a deleted target, keeping the mark of the counters', () => {
      expect(decide({ targetAvailability: 'deleted' })).toEqual({
         attention: 'urgent',
      });
   });

   it('keeps the mark and goes urgent for an edited, deprecated target', () => {
      expect(decide({ target: { revision: 4, status: 'deprecated' } })).toEqual(
         { mark: 'edited', attention: 'urgent' },
      );
   });

   it('gives an association no mark and no attention, whatever moved', () => {
      expect(
         decide({
            kind: 'association',
            target: { version: 9, revision: 9, status: 'deprecated' },
         }),
      ).toEqual({});
   });

   it.each(['locked', 'unknown'] as const)(
      'gives a %s target no mark and no attention, whatever moved',
      (targetAvailability) => {
         expect(
            decide({
               targetAvailability,
               target: { version: 9, revision: 9, status: 'deprecated' },
            }),
         ).toEqual({});
      },
   );
});

describe('decideRollUp', () => {
   const idA = '0198a5a0-0000-7000-8000-00000000000a';
   const idB = '0198a5a0-0000-7000-8000-00000000000b';
   const idC = '0198a5a0-0000-7000-8000-00000000000c';
   const idD = '0198a5a0-0000-7000-8000-00000000000d';

   it('needs no attention when there are no references', () => {
      expect(decideRollUp([])).toEqual({ relationshipIds: [] });
   });

   it('needs no attention when no reference has any', () => {
      expect(decideRollUp([{ id: idA }, { id: idB }])).toEqual({
         relationshipIds: [],
      });
   });

   it('is standard when the strongest attention is standard', () => {
      expect(
         decideRollUp([{ id: idA }, { id: idB, attention: 'standard' }]),
      ).toEqual({ attention: 'standard', relationshipIds: [idB] });
   });

   it('is urgent when any reference is urgent, and lists only the urgent ones in order', () => {
      expect(
         decideRollUp([
            { id: idA, attention: 'standard' },
            { id: idB },
            { id: idC, attention: 'urgent' },
            { id: idD, attention: 'urgent' },
         ]),
      ).toEqual({
         attention: 'urgent',
         relationshipIds: [idC, idD],
      });
   });
});
