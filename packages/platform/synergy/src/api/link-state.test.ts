import { describe, expect, it } from 'vitest';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../registration/linkable-type';
import { decideLinkState, type LinkTarget } from './link-state';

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

const note: LinkTarget = {
   provider: 'sandbox-notes',
   type: 'note',
   deletedAt: null,
};

describe('decideLinkState', () => {
   it('is live for a registered, entitled, live target', () => {
      expect(decideLinkState(note, linkableTypes, ['sandbox-notes'])).toBe(
         'live',
      );
   });

   it('is unknown when no provider registered the target type', () => {
      expect(
         decideLinkState(
            { ...note, provider: 'sandbox-tasks', type: 'task' },
            linkableTypes,
            ['sandbox-notes'],
         ),
      ).toBe('unknown');
   });

   it('is locked when the caller lacks the type entitlement', () => {
      expect(decideLinkState(note, linkableTypes, ['sandbox-tasks'])).toBe(
         'locked',
      );
   });

   it('is deleted for a tombstoned target the caller may see', () => {
      expect(
         decideLinkState({ ...note, deletedAt: new Date() }, linkableTypes, [
            'sandbox-notes',
         ]),
      ).toBe('deleted');
   });

   it('is unknown when the target has no index row', () => {
      expect(decideLinkState(undefined, linkableTypes, ['sandbox-notes'])).toBe(
         'unknown',
      );
   });

   it('puts unknown before locked', () => {
      expect(decideLinkState(undefined, linkableTypes, ['sandbox-tasks'])).toBe(
         'unknown',
      );
   });

   it('puts locked before deleted, so a locked caller never learns of a delete', () => {
      expect(
         decideLinkState({ ...note, deletedAt: new Date() }, linkableTypes, [
            'sandbox-tasks',
         ]),
      ).toBe('locked');
   });
});
