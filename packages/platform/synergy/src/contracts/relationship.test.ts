import { describe, expect, it } from 'vitest';

import {
   createAnchoredRelationshipSchema,
   createMentionedRelationshipSchema,
   createRelationshipRequestSchema,
   relationshipSchema,
   relationshipWithMembersSchema,
   updateRelationshipRequestSchema,
} from './relationship';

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

describe('createMentionedRelationshipSchema', () => {
   const parseNew = (body: unknown) =>
      createMentionedRelationshipSchema.safeParse(body);

   it('gives a link without a type the type `untyped`', () => {
      expect(parseNew({ id, toId }).data).toEqual({
         id,
         toId,
         type: 'untyped',
      });
   });

   it('refuses a `fromId`: the source is always the saved entity', () => {
      expect(parseNew({ id, fromId, toId }).success).toBe(false);
   });

   it('refuses `superseded-by`: a supersede is never a mark', () => {
      expect(parseNew({ id, toId, type: 'superseded-by' }).success).toBe(false);
   });
});

describe('createAnchoredRelationshipSchema', () => {
   const parseAnchored = (body: unknown) =>
      createAnchoredRelationshipSchema.safeParse(body);
   const solo = { role: 'solo', id, fromId };
   const member = { role: 'member', id, parentId };

   it('gives a solo without a type the type `untyped`', () => {
      expect(parseAnchored(solo).data).toEqual({ ...solo, type: 'untyped' });
   });

   it('reads a member, with `after` left out, null or a member id', () => {
      expect(parseAnchored(member).data).toEqual(member);
      for (const after of [null, memberId]) {
         const body = { ...member, after };
         expect(parseAnchored(body).data).toEqual(body);
      }
   });

   it('refuses a `toId`: the target is always the saved entity', () => {
      expect(parseAnchored({ ...solo, toId }).success).toBe(false);
      expect(parseAnchored({ ...member, toId }).success).toBe(false);
   });

   it('refuses a member that sends the `fromId` or `type` of its list', () => {
      expect(parseAnchored({ ...member, fromId }).success).toBe(false);
      expect(parseAnchored({ ...member, type: 'cites' }).success).toBe(false);
   });

   it('refuses `superseded-by`, a list, and a body without a role', () => {
      expect(parseAnchored({ ...solo, type: 'superseded-by' }).success).toBe(
         false,
      );
      expect(parseAnchored({ ...solo, role: 'list' }).success).toBe(false);
      expect(parseAnchored({ id, fromId }).success).toBe(false);
   });
});

describe('updateRelationshipRequestSchema', () => {
   const parseUpdate = (body: unknown) =>
      updateRelationshipRequestSchema.safeParse(body);

   it('reads `after` as a member id or null', () => {
      expect(parseUpdate({ after: memberId }).data).toEqual({
         after: memberId,
      });
      expect(parseUpdate({ after: null }).data).toEqual({ after: null });
      expect(parseUpdate({ after: 'x' }).success).toBe(false);
   });

   it('still refuses an empty body', () => {
      expect(parseUpdate({}).success).toBe(false);
   });
});

describe('a relationship that the API returns', () => {
   const now = '2026-12-15T00:00:00.000Z';
   const base = {
      fromId,
      type: 'cites',
      attached: true,
      mentioned: false,
      createdAt: now,
      updatedAt: now,
   };
   const list = { ...base, id, role: 'list' };
   const solo = {
      ...base,
      id: memberId,
      role: 'solo',
      toId,
      toVersion: 1,
      toRevision: 0,
   };
   const member = { ...solo, role: 'member', parentId: id, position: 'a0' };

   it.each([
      ['a solo without its target version', { ...solo, toVersion: undefined }],
      ['a member without its list', { ...member, parentId: undefined }],
      ['a member without its place', { ...member, position: undefined }],
   ])('refuses %s', (_name, body) => {
      expect(relationshipSchema.safeParse(body).success).toBe(false);
   });

   it('reads a list, which has no target', () => {
      expect(relationshipSchema.parse(list)).toEqual(list);
   });

   it('reads a list with its members, and refuses one without them', () => {
      const body = { ...list, members: [member] };
      expect(relationshipWithMembersSchema.parse(body)).toEqual(body);
      expect(relationshipWithMembersSchema.safeParse(list).success).toBe(false);
   });
});
