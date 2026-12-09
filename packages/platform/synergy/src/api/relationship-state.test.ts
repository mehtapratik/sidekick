import { describe, expect, it } from 'vitest';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../registration/linkable-type';
import {
   decideRelationshipState,
   type RelationshipTarget,
} from './relationship-state';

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

const note: RelationshipTarget = {
   provider: 'sandbox-notes',
   type: 'note',
   deletedAt: null,
};

describe('decideRelationshipState', () => {
   it('is live for a registered, entitled, live target', () => {
      expect(
         decideRelationshipState(note, linkableTypes, ['sandbox-notes']),
      ).toBe('live');
   });

   it('is unknown when no provider registered the target type', () => {
      expect(
         decideRelationshipState(
            { ...note, provider: 'sandbox-tasks', type: 'task' },
            linkableTypes,
            ['sandbox-notes'],
         ),
      ).toBe('unknown');
   });

   it('is locked when the caller lacks the type entitlement', () => {
      expect(
         decideRelationshipState(note, linkableTypes, ['sandbox-tasks']),
      ).toBe('locked');
   });

   it('is deleted for a tombstoned target the caller may see', () => {
      expect(
         decideRelationshipState(
            { ...note, deletedAt: new Date() },
            linkableTypes,
            ['sandbox-notes'],
         ),
      ).toBe('deleted');
   });

   it('is unknown when the target has no index row', () => {
      expect(
         decideRelationshipState(undefined, linkableTypes, ['sandbox-notes']),
      ).toBe('unknown');
   });

   it('puts unknown before locked', () => {
      expect(
         decideRelationshipState(undefined, linkableTypes, ['sandbox-tasks']),
      ).toBe('unknown');
   });

   it('puts locked before deleted, so a locked caller never learns of a delete', () => {
      expect(
         decideRelationshipState(
            { ...note, deletedAt: new Date() },
            linkableTypes,
            ['sandbox-tasks'],
         ),
      ).toBe('locked');
   });
});
