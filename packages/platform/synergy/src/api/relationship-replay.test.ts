import { describe, expect, it } from 'vitest';

import {
   matchesAnchoredCreate,
   matchesListCreate,
   matchesMemberCreate,
   matchesSoloCreate,
   matchesSoloCreateFromContent,
   type StoredList,
} from './relationship-replay';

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

describe('matchesSoloCreate', () => {
   const request = { fromId: 'a', toId: 'b', type: 'cites', label: 'why' };

   it('matches the solo the request would create', () => {
      expect(matchesSoloCreate(solo, request)).toBe(true);
   });

   it('matches a request with no label to a row with none', () => {
      expect(
         matchesSoloCreate(
            { ...solo, label: null },
            { ...request, label: undefined },
         ),
      ).toBe(true);
   });

   it.each([
      ['another end', { ...solo, toId: 'c' }],
      ['another type', { ...solo, type: 'derived-from' }],
      ['another label', { ...solo, label: null }],
      ['a tombstone', { ...solo, deletedAt: new Date() }],
      ['a detached row', { ...solo, attached: false }],
      ['a link to words of the target', { ...solo, anchoredText: 'May' }],
      ['a member of a list', { ...solo, role: 'member' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesSoloCreate(existing, request)).toBe(false);
   });
});

describe('matchesSoloCreateFromContent', () => {
   const request = { fromId: 'a', toId: 'b', type: 'cites', label: 'why' };
   const mentionedOnly = { ...solo, attached: false };

   it.each([
      ['a link only its mark holds', mentionedOnly],
      ['a link attached since', solo],
   ])('matches %s', (_name, existing) => {
      expect(matchesSoloCreateFromContent(existing, request)).toBe(true);
   });

   it('matches a request with no label to a row with none', () => {
      expect(
         matchesSoloCreateFromContent(
            { ...mentionedOnly, label: null },
            { ...request, label: undefined },
         ),
      ).toBe(true);
   });

   it.each([
      ['another source', { ...mentionedOnly, fromId: 'c' }],
      ['a link to words', { ...mentionedOnly, anchoredText: 'May' }],
      ['another target', { ...mentionedOnly, toId: 'c' }],
      ['another type', { ...mentionedOnly, type: 'derived-from' }],
      ['another label', { ...mentionedOnly, label: null }],
      ['a tombstone', { ...mentionedOnly, deletedAt: new Date() }],
      ['a member of a list', { ...mentionedOnly, role: 'member' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesSoloCreateFromContent(existing, request)).toBe(false);
   });
});

describe('matchesListCreate', () => {
   const request = {
      role: 'list' as const,
      id: 'list-1',
      fromId: 'a',
      type: 'cites',
      label: 'why',
      members: [
         { id: 'm1', toId: 'x' },
         { id: 'm2', toId: 'y' },
      ],
   };
   const stored: StoredList = {
      list: { ...solo, role: 'list', toId: null },
      members: [
         { id: 'm1', toId: 'x' },
         { id: 'm2', toId: 'y' },
      ],
   };

   it('matches the list and members the request would create', () => {
      expect(matchesListCreate(stored, request)).toBe(true);
   });

   it.each([
      [
         'members in another order',
         { ...stored, members: [...stored.members].reverse() },
      ],
      [
         'a member removed since',
         { ...stored, members: stored.members.slice(1) },
      ],
      [
         'a member added since',
         { ...stored, members: [...stored.members, { id: 'm3', toId: 'z' }] },
      ],
      [
         'a member with another target',
         {
            ...stored,
            members: [
               { id: 'm1', toId: 'x' },
               { id: 'm2', toId: 'q' },
            ],
         },
      ],
      ['another type', { ...stored, list: { ...stored.list, type: 'next' } }],
      [
         'a tombstone',
         { ...stored, list: { ...stored.list, deletedAt: new Date() } },
      ],
      [
         'a solo',
         { ...stored, list: { ...stored.list, role: 'solo' as const } },
      ],
   ])('does not match %s', (_name, existing) => {
      expect(matchesListCreate(existing, request)).toBe(false);
   });
});

describe('matchesMemberCreate', () => {
   const request = {
      role: 'member' as const,
      id: 'm1',
      parentId: 'list-1',
      toId: 'x',
   };
   const member = {
      ...solo,
      role: 'member' as const,
      parentId: 'list-1',
      toId: 'x',
   };

   it('matches a live member of the same list with the same target', () => {
      expect(matchesMemberCreate(member, request)).toBe(true);
   });

   it.each([
      ['another list', { ...member, parentId: 'list-2' }],
      ['a member that points at words', { ...member, anchoredText: 'May' }],
      ['another target', { ...member, toId: 'y' }],
      ['a tombstone', { ...member, deletedAt: new Date() }],
      ['a solo', { ...member, role: 'solo' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesMemberCreate(existing, request)).toBe(false);
   });
});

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
