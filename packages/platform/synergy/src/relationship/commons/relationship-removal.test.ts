import { describe, expect, it } from 'vitest';

import { isRelationshipUnheld } from './relationship-removal';

describe('isRelationshipUnheld', () => {
   it.each([
      { attached: true, mentioned: true, unheld: false },
      { attached: true, mentioned: false, unheld: false },
      { attached: false, mentioned: true, unheld: false },
      { attached: false, mentioned: false, unheld: true },
   ])(
      'is $unheld when attached is $attached and mentioned is $mentioned',
      ({ attached, mentioned, unheld }) => {
         expect(isRelationshipUnheld({ attached, mentioned })).toBe(unheld);
      },
   );
});
