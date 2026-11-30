import { describe, expect, it } from 'vitest';

import { buildLinkableTypeKey } from '@sidekick/synergy/server';

import { ALL_FEATURES } from './index';
import { buildLinkableTypes, LINKABLE_TYPES } from './server';

describe('LINKABLE_TYPES', () => {
   it('has one entry per sandbox type', () => {
      expect([...LINKABLE_TYPES.keys()].sort()).toEqual(
         [
            buildLinkableTypeKey('sandbox-notes', 'note'),
            buildLinkableTypeKey('sandbox-tasks', 'task'),
         ].sort(),
      );
   });

   it('gates each type by a feature that exists', () => {
      const featureKeys = ALL_FEATURES.map((feature) => feature.key);
      for (const registration of LINKABLE_TYPES.values()) {
         expect(featureKeys).toContain(registration.entitlement);
      }
   });
});

describe('buildLinkableTypes', () => {
   it('throws on a duplicate provider and type', () => {
      const registration = {
         provider: 'sandbox-notes',
         type: 'note',
         entitlement: 'sandbox-notes',
      };
      expect(() => buildLinkableTypes([registration, registration])).toThrow(
         'Duplicate linkable type: sandbox-notes/note',
      );
   });
});
