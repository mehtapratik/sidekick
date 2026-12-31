import { describe, expect, it } from 'vitest';

import { buildLinkableTypeKey } from '@sidekick/synergy/server';

import { ALL_FEATURES } from './index';
import { LINKABLE_TYPE_REGISTRATIONS } from './server';

describe('LINKABLE_TYPE_REGISTRATIONS', () => {
   it('has one entry per sandbox type', () => {
      expect(
         LINKABLE_TYPE_REGISTRATIONS.map(({ provider, type }) =>
            buildLinkableTypeKey(provider, type),
         ).sort(),
      ).toEqual(
         [
            buildLinkableTypeKey('sandbox-notes', 'note'),
            buildLinkableTypeKey('sandbox-tasks', 'task'),
         ].sort(),
      );
   });

   it('gates each type by a feature that exists', () => {
      const featureKeys = ALL_FEATURES.map((feature) => feature.key);
      for (const registration of LINKABLE_TYPE_REGISTRATIONS) {
         expect(featureKeys).toContain(registration.entitlement);
      }
   });
});
