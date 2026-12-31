import { describe, expect, it } from 'vitest';

import {
   decideEntityAnchorChanges,
   decideEntityAnchorRefusal,
   type LiveAnchoredRelationship,
} from './entity-anchor-plan';

const note = 'note';

const other = 'other';

describe('decideEntityAnchorRefusal', () => {
   const anchored = { id: 'anchored', toId: note, anchoredText: 'May' };

   it('allows no anchors, and an anchor whose link points at words of the entity', () => {
      expect(decideEntityAnchorRefusal(note, [], [])).toBeUndefined();
      expect(
         decideEntityAnchorRefusal(note, ['anchored'], [anchored]),
      ).toBeUndefined();
   });

   it.each([
      ['the caller cannot see', []],
      [
         'that points at words of another entity',
         [{ ...anchored, toId: other }],
      ],
      [
         'that points at the whole entity',
         [{ ...anchored, anchoredText: null }],
      ],
      ['that is a list', [{ ...anchored, toId: null, anchoredText: null }]],
   ])('refuses an anchor on a link %s', (_name, found) => {
      expect(decideEntityAnchorRefusal(note, ['anchored'], found)).toBe(
         'anchor_not_allowed',
      );
   });

   it('refuses when one of several anchors is not allowed', () => {
      expect(
         decideEntityAnchorRefusal(note, ['anchored', 'missing'], [anchored]),
      ).toBe('anchor_not_allowed');
   });
});

describe('decideEntityAnchorChanges', () => {
   const reference: LiveAnchoredRelationship = {
      id: 'reference',
      fromId: other,
      kind: 'reference',
      anchoredText: 'May',
      anchorRemovedInVersion: null,
   };
   const association: LiveAnchoredRelationship = {
      ...reference,
      id: 'association',
      kind: 'association',
   };
   const removed: LiveAnchoredRelationship = {
      ...reference,
      id: 'removed',
      anchorRemovedInVersion: 4,
   };
   const reported = (relationshipId: string, anchoredText = 'May') => ({
      relationshipId,
      anchoredText,
   });
   const nothing = {
      refusedAnchors: [],
      anchorRemovedIds: [],
      anchorRestoredIds: [],
      changedAnchors: [],
      tombstoneIds: [],
   };

   it.each([true, false])(
      'plans nothing when every anchor is there with its words (new version: %s)',
      (isNewVersion) => {
         expect(
            decideEntityAnchorChanges(
               [reference, association],
               [reported('reference'), reported('association')],
               isNewVersion,
            ),
         ).toEqual(nothing);
      },
   );

   it('refuses a revision that drops the anchor of a reference', () => {
      expect(decideEntityAnchorChanges([reference], [], false)).toEqual({
         ...nothing,
         refusedAnchors: [
            { relationshipId: 'reference', fromId: other, anchoredText: 'May' },
         ],
      });
   });

   it('removes the anchor of a reference in a new version', () => {
      expect(decideEntityAnchorChanges([reference], [], true)).toEqual({
         ...nothing,
         anchorRemovedIds: ['reference'],
      });
   });

   it.each([true, false])(
      'tombstones an association whose anchor is gone (new version: %s)',
      (isNewVersion) => {
         expect(
            decideEntityAnchorChanges([association], [], isNewVersion),
         ).toEqual({
            ...nothing,
            tombstoneIds: ['association'],
         });
      },
   );

   it.each([true, false])(
      'leaves a reference that an earlier version removed (new version: %s)',
      (isNewVersion) => {
         expect(decideEntityAnchorChanges([removed], [], isNewVersion)).toEqual(
            nothing,
         );
      },
   );

   it('restores a removed anchor that is back, and takes its new words', () => {
      expect(
         decideEntityAnchorChanges(
            [removed],
            [reported('removed', 'June')],
            false,
         ),
      ).toEqual({
         ...nothing,
         anchorRestoredIds: ['removed'],
         changedAnchors: [reported('removed', 'June')],
      });
   });

   it('takes the new words of an anchor, and ignores an anchor on no live link', () => {
      expect(
         decideEntityAnchorChanges(
            [reference],
            [reported('reference', 'June'), reported('new or tombstone')],
            false,
         ),
      ).toEqual({
         ...nothing,
         changedAnchors: [reported('reference', 'June')],
      });
   });
});
