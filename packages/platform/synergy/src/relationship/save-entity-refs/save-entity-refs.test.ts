import { describe, expect, it } from 'vitest';

import { matchesAnchoredCreate } from './save-entity-refs';

const solo = {
   role: 'solo' as const,
   deletedAt: null,
   attached: true,
   fromId: 'a',
   toId: 'b',
   parentId: null,
   type: 'cites',
   label: 'why',
   anchoredText: null,
};

describe('matchesAnchoredCreate', () => {
   const target = 'b';
   const soloRequest = {
      role: 'solo' as const,
      id: 'r1',
      fromId: 'a',
      type: 'cites',
      label: 'why',
   };
   const memberRequest = {
      role: 'member' as const,
      id: 'm1',
      parentId: 'list-1',
   };
   const anchoredSolo = { ...solo, anchoredText: 'ships in May' };
   const anchoredMember = {
      ...anchoredSolo,
      role: 'member' as const,
      parentId: 'list-1',
   };

   it('matches the solo and the member that the save created', () => {
      expect(matchesAnchoredCreate(anchoredSolo, target, soloRequest)).toBe(
         true,
      );
      expect(matchesAnchoredCreate(anchoredMember, target, memberRequest)).toBe(
         true,
      );
   });

   it('matches a solo that only a mention holds now', () => {
      expect(
         matchesAnchoredCreate(
            { ...anchoredSolo, attached: false },
            target,
            soloRequest,
         ),
      ).toBe(true);
   });

   it.each([
      ['a link to the whole target', { ...anchoredSolo, anchoredText: null }],
      ['another source', { ...anchoredSolo, fromId: 'c' }],
      ['another target', { ...anchoredSolo, toId: 'c' }],
      ['a tombstone', { ...anchoredSolo, deletedAt: new Date() }],
      ['a member', anchoredMember],
   ])('does not match a solo request to %s', (_name, existing) => {
      expect(matchesAnchoredCreate(existing, target, soloRequest)).toBe(false);
   });

   it.each([
      ['another list', { ...anchoredMember, parentId: 'list-2' }],
      ['the whole target', { ...anchoredMember, anchoredText: null }],
      ['a solo', anchoredSolo],
   ])('does not match a member request to %s', (_name, existing) => {
      expect(matchesAnchoredCreate(existing, target, memberRequest)).toBe(
         false,
      );
   });
});
