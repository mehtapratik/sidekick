import { randomUUID } from 'node:crypto';

import { afterAll, assert, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { registerEntity } from '../../src/entities/repository/entities';
import { createCreateRelationshipHandler } from '../../src/relationships/api/create-relationship';
import { deleteRelationshipHandler } from '../../src/relationships/api/delete-relationship';
import { createListRelationshipsHandler } from '../../src/relationships/api/list-relationships';
import { createReadRelationshipHandler } from '../../src/relationships/api/read-relationship';
import { createUpdateRelationshipHandler } from '../../src/relationships/api/update-relationship';
import {
   relationshipSchema,
   relationshipsPageSchema,
} from '../../src/relationships/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/shared/linkable-type';
import { signInAs } from '../helpers';

// Proves the list routes end to end: the real guard, handler and database,
// with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
]);

const owner = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route file
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const GET = withApiGuard(createReadRelationshipHandler(LINKABLE_TYPES));
const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
const GET_ENTITY_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE_TYPES),
);

function get(id: string) {
   return GET(new Request(`http://localhost/api/synergy/relationships/${id}`), {
      params: Promise.resolve({ id }),
   });
}

function update(id: string, body: object) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
   );
}

function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

function post(body: object, key?: string) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         headers: key === undefined ? {} : { 'Idempotency-Key': key },
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function newNote(): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider: NOTES,
         type: 'note',
         displayName: 'A note',
         actor: { kind: 'human', id: owner },
      }),
   );
   return id;
}

// The body of a list create: a list of `cites` from `fromId` to each target
function listBody(fromId: string, toIds: string[]) {
   return {
      role: 'list',
      id: randomUUID(),
      fromId,
      type: 'cites',
      members: toIds.map((toId) => ({ id: randomUUID(), toId })),
   };
}

async function createListOf(size: number) {
   const body = listBody(
      await newNote(),
      await Promise.all(Array.from({ length: size }, newNote)),
   );
   const response = await post(body);
   expect(response.status).toBe(201);
   const created = relationshipSchema.parse(await response.json());
   assert(created.role === 'list');
   return { body, created };
}

async function countRows(ids: string[]): Promise<number> {
   const rows = await testAdminDb`
      SELECT id FROM relationships WHERE id IN ${testAdminDb(ids)}
   `;
   return rows.length;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'lists-api-owner@example.com'),
         (${stranger}, 'lists-api-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('POST /api/synergy/relationships with role list', () => {
   it('creates a list and answers 201 with its members in the request order', async () => {
      const { body, created } = await createListOf(3);

      expect(created).toMatchObject({
         id: body.id,
         role: 'list',
         fromId: body.fromId,
         type: 'cites',
      });
      expect(created.members.map((member) => member.id)).toEqual(
         body.members.map((member) => member.id),
      );
      expect(created.members.map((member) => member.toId)).toEqual(
         body.members.map((member) => member.toId),
      );
      for (const member of created.members) {
         expect(member).toMatchObject({
            role: 'member',
            parentId: body.id,
            fromId: body.fromId,
            type: 'cites',
         });
      }
   });

   it('answers 201 again for a repeated create and writes nothing', async () => {
      const { body, created } = await createListOf(2);

      const again = await post(body);

      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(created);
      expect(
         await countRows([body.id, ...body.members.map((member) => member.id)]),
      ).toBe(3);
   });

   it('answers 409 id_in_use for a repeat with its members in another order', async () => {
      const { body } = await createListOf(2);

      const reordered = await post({
         ...body,
         members: [...body.members].reverse(),
      });

      expect(reordered.status).toBe(409);
      expect(await reordered.json()).toEqual({ code: 'id_in_use' });
   });

   it('answers 409 id_in_use for a repeat with another label or fewer members', async () => {
      const { body } = await createListOf(2);

      for (const changed of [
         { ...body, label: 'another label' },
         { ...body, members: body.members.slice(1) },
      ]) {
         const response = await post(changed);
         expect(response.status).toBe(409);
         expect(await response.json()).toEqual({ code: 'id_in_use' });
      }
   });

   it('answers 409 id_in_use for the id of a solo', async () => {
      const [fromId, toId] = [await newNote(), await newNote()];
      const solo = { id: randomUUID(), fromId, toId, type: 'cites' };
      await post(solo);

      const response = await post({ ...listBody(fromId, [toId]), id: solo.id });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
   });

   it('answers 409 id_in_use when a member id belongs to another relationship', async () => {
      const { body: first } = await createListOf(1);
      const target = await newNote();
      const second = {
         ...listBody(await newNote(), []),
         // The first list's member id, with a target of its own
         members: first.members.map((member) => ({
            id: member.id,
            toId: target,
         })),
      };

      const response = await post(second);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await countRows([second.id])).toBe(0);
   });

   it('answers 400 validation_failed for a list with no members', async () => {
      const response = await post(listBody(await newNote(), []));

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
      });
   });

   it('replays the stored 201 for a repeated Idempotency-Key', async () => {
      const body = listBody(await newNote(), [await newNote()]);
      const key = randomUUID();

      const first = await post(body, key);
      const again = await post(body, key);

      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(await first.json());
   });
});

describe('POST /api/synergy/relationships with role member', () => {
   it('adds a member after the one named in `after` and answers 201 with it', async () => {
      const { body, created } = await createListOf(2);
      const id = randomUUID();

      const response = await post({
         role: 'member',
         id,
         parentId: body.id,
         toId: await newNote(),
         after: created.members[0]?.id,
      });

      expect(response.status).toBe(201);
      const member = relationshipSchema.parse(await response.json());
      assert(member.role === 'member');
      expect(member).toMatchObject({ id, parentId: body.id });
      const [first, second] = created.members;
      expect(
         (first?.position ?? '') < member.position &&
            member.position < (second?.position ?? ''),
      ).toBe(true);
   });

   it('answers 201 again for a repeated create and writes nothing', async () => {
      const { body } = await createListOf(1);
      const request = {
         role: 'member',
         id: randomUUID(),
         parentId: body.id,
         toId: await newNote(),
      };
      const first = await post(request);

      const again = await post(request);

      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(await first.json());
      expect(await countRows([request.id])).toBe(1);
   });

   it('answers 409 id_in_use for a repeat that points at another target', async () => {
      const { body } = await createListOf(1);
      const request = {
         role: 'member',
         id: randomUUID(),
         parentId: body.id,
         toId: await newNote(),
      };
      await post(request);

      const other = await post({ ...request, toId: await newNote() });

      expect(other.status).toBe(409);
      expect(await other.json()).toEqual({ code: 'id_in_use' });
   });

   it('answers 422 not_a_list when the parent is a member', async () => {
      const { created } = await createListOf(1);

      const response = await post({
         role: 'member',
         id: randomUUID(),
         parentId: created.members[0]?.id,
         toId: await newNote(),
      });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'not_a_list' });
   });

   it('answers 422 not_a_member when `after` is not a member of the list', async () => {
      const { body } = await createListOf(1);

      const response = await post({
         role: 'member',
         id: randomUUID(),
         parentId: body.id,
         toId: await newNote(),
         after: randomUUID(),
      });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'not_a_member' });
   });

   it('answers 404 not_found for a list that does not exist', async () => {
      const response = await post({
         role: 'member',
         id: randomUUID(),
         parentId: randomUUID(),
         toId: await newNote(),
      });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
   });
});

describe('PATCH /api/synergy/relationships/:id of a list', () => {
   it('answers the list with its members, the same body as a read', async () => {
      const { body, created } = await createListOf(2);

      const response = await update(body.id, { label: 'Sources' });

      expect(response.status).toBe(200);
      const changed = await response.json();
      expect(changed).toMatchObject({
         label: 'Sources',
         members: created.members,
      });
      expect(changed).toEqual(await (await get(body.id)).json());
   });
});

describe('GET /api/synergy/relationships/:id', () => {
   it('reads a list with its members in position order, after an insert', async () => {
      const { body, created } = await createListOf(3);
      const added = randomUUID();
      await post({
         role: 'member',
         id: added,
         parentId: body.id,
         toId: await newNote(),
         after: created.members[0]?.id,
      });

      const response = await get(body.id);

      expect(response.status).toBe(200);
      const read = relationshipSchema.parse(await response.json());
      assert(read.role === 'list');
      const [first, second, third] = body.members.map((member) => member.id);
      expect(read.members.map((member) => member.id)).toEqual([
         first,
         added,
         second,
         third,
      ]);
   });

   it('reads a solo and a member with no `members`', async () => {
      const { created } = await createListOf(1);
      const soloId = randomUUID();
      await post({
         id: soloId,
         fromId: await newNote(),
         toId: await newNote(),
         type: 'cites',
      });

      for (const id of [soloId, created.members[0]?.id ?? '']) {
         const read = await (await get(id)).json();
         expect(read).toMatchObject({ id });
         expect(read).not.toHaveProperty('members');
      }
   });

   it('answers 404 not_found for a malformed id, a missing id and another user’s id', async () => {
      const { body } = await createListOf(1);

      signInAs(stranger);
      const foreign = await get(body.id);
      signInAs(owner);

      for (const response of [
         foreign,
         await get(randomUUID()),
         await get('not-a-uuid'),
      ]) {
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });

   it('answers 404 not_found for a deleted relationship', async () => {
      const id = randomUUID();
      await post({
         id,
         fromId: await newNote(),
         toId: await newNote(),
         type: 'cites',
      });
      expect((await remove(id)).status).toBe(200);

      expect((await get(id)).status).toBe(404);
   });

   it('lists the members, and not the list row, among the source’s relationships', async () => {
      const { body } = await createListOf(2);

      const response = await GET_ENTITY_RELATIONSHIPS(
         new Request(
            `http://localhost/api/synergy/entities/${body.fromId}/relationships`,
         ),
         { params: Promise.resolve({ id: body.fromId }) },
      );

      expect(response.status).toBe(200);
      const page = relationshipsPageSchema.parse(await response.json());
      expect(page.relationships.map((item) => item.id).sort()).toEqual(
         body.members.map((member) => member.id).sort(),
      );
      expect(page.relationships.every((item) => item.role === 'member')).toBe(
         true,
      );
   });
});
