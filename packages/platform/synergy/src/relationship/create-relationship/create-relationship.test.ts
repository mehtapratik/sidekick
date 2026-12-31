import { describe, expect, it } from 'vitest';

import {
   createRelationshipRequestSchema,
   matchesListCreate,
   matchesMemberCreate,
   matchesSoloCreate,
   type StoredList,
} from './create-relationship';

const id = '0198a1f0-0000-7000-8000-000000000001';

const fromId = '0198a1f0-0000-7000-8000-000000000002';

const toId = '0198a1f0-0000-7000-8000-000000000003';

const parentId = '0198a1f0-0000-7000-8000-000000000004';

const memberId = '0198a1f0-0000-7000-8000-000000000005';

const parse = (body: unknown) =>
   createRelationshipRequestSchema.safeParse(body);

describe('createRelationshipRequestSchema', () => {
   it('reads a body without a role as a solo relationship', () => {
      expect(parse({ id, fromId, toId }).data).toEqual({
         role: 'solo',
         id,
         fromId,
         toId,
      });
   });

   it('reads a list with its members in order', () => {
      const body = {
         role: 'list',
         id,
         fromId,
         type: 'cites',
         members: [
            { id: parentId, toId },
            { id: memberId, toId },
         ],
      };
      expect(parse(body).data).toEqual(body);
   });

   it('refuses a list with no members, or with no type', () => {
      const list = { role: 'list', id, fromId, type: 'cites' };
      expect(parse({ ...list, members: [] }).success).toBe(false);
      expect(
         parse({ ...list, members: [{ id: memberId, toId }], type: undefined })
            .success,
      ).toBe(false);
   });

   it('reads a member, with `after` left out, null or a member id', () => {
      const member = { role: 'member', id, parentId, toId };
      expect(parse(member).data).toEqual(member);
      expect(parse({ ...member, after: null }).data).toEqual({
         ...member,
         after: null,
      });
      expect(parse({ ...member, after: memberId }).data).toEqual({
         ...member,
         after: memberId,
      });
      expect(parse({ ...member, after: 'x' }).success).toBe(false);
   });

   it('drops the `fromId` and `type` a member sends: the list decides them', () => {
      const result = parse({
         role: 'member',
         id,
         parentId,
         toId,
         fromId,
         type: 'cites',
      });
      expect(result.data).toEqual({ role: 'member', id, parentId, toId });
   });

   it('refuses an unknown role', () => {
      expect(parse({ role: 'group', id, fromId, toId }).success).toBe(false);
   });
});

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
      deletedAt: null,
      attached: true,
      fromId: 'a',
      type: 'cites',
      label: 'why',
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
      ['another type', { ...stored, type: 'next' }],
      ['a tombstone', { ...stored, deletedAt: new Date() }],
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
