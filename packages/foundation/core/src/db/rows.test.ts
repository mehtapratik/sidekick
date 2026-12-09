import { describe, expect, it } from 'vitest';

import { requireRow } from './rows';

describe('requireRow', () => {
   it('returns the first row', () => {
      expect(requireRow([{ id: 'a' }, { id: 'b' }])).toEqual({ id: 'a' });
   });

   it('throws when there are no rows', () => {
      expect(() => requireRow([])).toThrow('returned none');
   });
});
