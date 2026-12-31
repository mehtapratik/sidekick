import { describe, expect, it } from 'vitest';

import { decideRollUp } from './roll-up';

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
