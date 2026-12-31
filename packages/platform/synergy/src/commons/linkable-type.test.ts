import { describe, expect, it } from 'vitest';

import { buildLinkableTypeKey, buildLinkableTypes } from './linkable-type';

describe('buildLinkableTypes', () => {
   const registration = {
      provider: 'sandbox-notes',
      type: 'note',
      entitlement: 'sandbox-notes',
   };

   it('keys each registration by its provider and type', () => {
      expect([...buildLinkableTypes([registration]).keys()]).toEqual([
         buildLinkableTypeKey('sandbox-notes', 'note'),
      ]);
   });

   it('throws on a duplicate provider and type', () => {
      expect(() => buildLinkableTypes([registration, registration])).toThrow(
         'Duplicate linkable type: sandbox-notes/note',
      );
   });
});
