import { describe, expect, it } from 'vitest';

import {
   decideEntityMentionChanges,
   decideEntityMentionRefusal,
} from './entity-mention-plan';

const note = 'note';

const other = 'other';

describe('decideEntityMentionRefusal', () => {
   const solo = {
      id: 'solo',
      fromId: note,
      toId: other,
      role: 'solo' as const,
   };
   const incoming = {
      id: 'in',
      fromId: other,
      toId: note,
      role: 'solo' as const,
   };
   const list = { id: 'list', fromId: note, toId: null, role: 'list' as const };
   const ownMember = {
      id: 'own-member',
      fromId: note,
      toId: other,
      role: 'member' as const,
   };
   const targetMember = {
      id: 'target-member',
      fromId: other,
      toId: note,
      role: 'member' as const,
   };
   const elsewhere = {
      id: 'elsewhere',
      fromId: other,
      toId: 'third',
      role: 'solo' as const,
   };

   it('allows no marks, and marks on links with an end at the entity', () => {
      expect(decideEntityMentionRefusal(note, [], [])).toBeUndefined();
      expect(
         decideEntityMentionRefusal(
            note,
            ['solo', 'in', 'list', 'target-member'],
            [solo, incoming, list, targetMember],
         ),
      ).toBeUndefined();
   });

   it('refuses an id it cannot find and a link with no end at the entity', () => {
      expect(decideEntityMentionRefusal(note, ['missing'], [])).toBe(
         'mention_not_allowed',
      );
      expect(decideEntityMentionRefusal(note, ['elsewhere'], [elsewhere])).toBe(
         'mention_not_allowed',
      );
   });

   it("refuses a source mark on its own list's member (D290)", () => {
      expect(
         decideEntityMentionRefusal(note, ['own-member'], [ownMember]),
      ).toBe('member_not_mentionable');
   });
});

describe('decideEntityMentionChanges', () => {
   it('flips a held link and tombstones one nothing holds any more', () => {
      const own = [
         { id: 'new-mark', attached: true, mentioned: false },
         { id: 'mark-gone-attached', attached: true, mentioned: true },
         { id: 'mark-gone-unheld', attached: false, mentioned: true },
      ];

      expect(decideEntityMentionChanges(own, ['new-mark'])).toEqual({
         flipIds: ['new-mark', 'mark-gone-attached'],
         tombstoneIds: ['mark-gone-unheld'],
      });
   });

   it('plans nothing for links whose flag already matches the marks', () => {
      const own = [
         { id: 'still-marked', attached: false, mentioned: true },
         { id: 'never-marked', attached: true, mentioned: false },
      ];

      expect(decideEntityMentionChanges(own, ['still-marked'])).toEqual({
         flipIds: [],
         tombstoneIds: [],
      });
   });
});
