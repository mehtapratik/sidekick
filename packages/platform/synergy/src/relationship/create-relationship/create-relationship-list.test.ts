import { describe, expect, it } from 'vitest';

import { createRelationshipPositions } from './create-relationship-list';

describe('createRelationshipPositions', () => {
   it('makes increasing keys', () => {
      const keys = createRelationshipPositions(3);
      expect(keys).toEqual(['a0', 'a1', 'a2']);
   });

   it('makes no key for a count of zero', () => {
      expect(createRelationshipPositions(0)).toEqual([]);
   });
});
