import { describe, expect, it } from 'vitest';

import { decideEntityAvailability, type LinkableEntity } from './entities';
import { buildLinkableTypeKey, type LinkableTypes } from './linkable-type';

const linkableTypes: LinkableTypes = new Map([
   [
      buildLinkableTypeKey('sandbox-notes', 'note'),
      {
         provider: 'sandbox-notes',
         type: 'note',
         entitlement: 'sandbox-notes',
      },
   ],
]);

const note: LinkableEntity = {
   provider: 'sandbox-notes',
   type: 'note',
   deletedAt: null,
};

describe('decideEntityAvailability', () => {
   it('is live for a registered, entitled, live target', () => {
      expect(
         decideEntityAvailability(note, {
            linkableTypes,
            enabledFeatures: ['sandbox-notes'],
         }),
      ).toBe('live');
   });

   it('is unknown when no provider registered the target type', () => {
      expect(
         decideEntityAvailability(
            { ...note, provider: 'sandbox-tasks', type: 'task' },
            { linkableTypes, enabledFeatures: ['sandbox-notes'] },
         ),
      ).toBe('unknown');
   });

   it('is locked when the caller lacks the type entitlement', () => {
      expect(
         decideEntityAvailability(note, {
            linkableTypes,
            enabledFeatures: ['sandbox-tasks'],
         }),
      ).toBe('locked');
   });

   it('is deleted for a tombstoned target the caller may see', () => {
      expect(
         decideEntityAvailability(
            { ...note, deletedAt: new Date() },
            { linkableTypes, enabledFeatures: ['sandbox-notes'] },
         ),
      ).toBe('deleted');
   });

   it('is unknown when the target has no index row', () => {
      expect(
         decideEntityAvailability(undefined, {
            linkableTypes,
            enabledFeatures: ['sandbox-notes'],
         }),
      ).toBe('unknown');
   });

   it('puts unknown before locked', () => {
      expect(
         decideEntityAvailability(undefined, {
            linkableTypes,
            enabledFeatures: ['sandbox-tasks'],
         }),
      ).toBe('unknown');
   });

   it('puts locked before deleted, so a locked caller never learns of a delete', () => {
      expect(
         decideEntityAvailability(
            { ...note, deletedAt: new Date() },
            { linkableTypes, enabledFeatures: ['sandbox-tasks'] },
         ),
      ).toBe('locked');
   });
});
