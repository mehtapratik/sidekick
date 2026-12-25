import { describe, expect, it } from 'vitest';

import { decideSaveConflicts } from './save-conflict-plan';

describe('decideSaveConflicts', () => {
   it.each([
      ['target', 'locked', 'locked'],
      ['source', 'locked', 'locked'],
      ['target', 'deleted', 'target_deleted'],
      ['source', 'deleted', 'source_deleted'],
   ] as const)('names a %s that is %s as %s', (otherEnd, state, reason) => {
      expect(
         decideSaveConflicts([
            { relationshipId: 'link', otherEnd, otherEndState: state },
         ]),
      ).toEqual([{ relationshipId: 'link', reason }]);
   });

   it.each(['live', 'unknown'] as const)(
      'leaves out a link whose other end is %s',
      (otherEndState) => {
         expect(
            decideSaveConflicts([
               { relationshipId: 'link', otherEnd: 'target', otherEndState },
            ]),
         ).toEqual([]);
      },
   );

   it('names every bad link, in the order the save declares them', () => {
      expect(
         decideSaveConflicts([
            {
               relationshipId: 'a',
               otherEnd: 'target',
               otherEndState: 'deleted',
            },
            { relationshipId: 'b', otherEnd: 'target', otherEndState: 'live' },
            {
               relationshipId: 'c',
               otherEnd: 'source',
               otherEndState: 'locked',
            },
         ]),
      ).toEqual([
         { relationshipId: 'a', reason: 'target_deleted' },
         { relationshipId: 'c', reason: 'locked' },
      ]);
   });
});
