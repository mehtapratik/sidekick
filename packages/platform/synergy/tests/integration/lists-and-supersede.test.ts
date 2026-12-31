import { randomUUID } from 'node:crypto';

import { afterAll, assert, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createReadEntityHandler } from '../../src/entities/api/read-entity';
import { entityReadSchema } from '../../src/entities/contracts/entity';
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

// The lesson's rules from a reader's view: a note keeps an ordered list of
// sources, and a task is replaced by two others. Every call goes through the
// real guard, handlers and database; only the Supabase session is faked (see
// signInAs). The route files hold the edge cases; relationship-lists-schema
// proves that the database refuses a member with another parent, `from` or
// `type`.
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, type: 'task', entitlement: TASKS },
   ],
]);

const owner = randomUUID();

// The same guard options as apps/app's route files
const CREATE = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
const READ_RELATIONSHIP = withApiGuard(
   createReadRelationshipHandler(LINKABLE_TYPES),
);
const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));

async function registerNewEntity(provider: typeof NOTES | typeof TASKS) {
   const id = randomUUID();
   await withRLS(owner, (tx) => {
      return registerEntity(tx, {
         id,
         provider,
         type: provider === NOTES ? 'note' : 'task',
         displayName: 'an entity',
         actor: { kind: 'human', id: owner },
      });
   });
   return id;
}

function post(body: object) {
   return CREATE(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function createList(fromId: string, toIds: string[]) {
   const response = await post({
      role: 'list',
      id: randomUUID(),
      fromId,
      type: 'cites',
      members: toIds.map((toId) => ({ id: randomUUID(), toId })),
   });
   expect(response.status).toBe(201);
   return relationshipSchema.parse(await response.json());
}

async function addMember(parentId: string, toId: string, after?: string) {
   const id = randomUUID();
   const response = await post({
      role: 'member',
      id,
      parentId,
      toId,
      ...(after === undefined ? {} : { after }),
   });
   expect(response.status).toBe(201);
   return id;
}

async function moveMember(id: string, after: string | null) {
   const response = await UPDATE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify({ after }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

/** The ids of a list's members, in the order a reader sees them */
async function readMemberIds(listId: string) {
   const response = await READ_RELATIONSHIP(
      new Request(`http://localhost/api/synergy/relationships/${listId}`),
      { params: Promise.resolve({ id: listId }) },
   );
   expect(response.status).toBe(200);
   const list = relationshipSchema.parse(await response.json());
   assert(list.role === 'list');
   return list.members.map((member) => member.id);
}

function supersede(fromId: string, toId: string, confirm?: true) {
   return post({
      id: randomUUID(),
      fromId,
      toId,
      type: 'superseded-by',
      ...(confirm === undefined ? {} : { confirm }),
   });
}

async function removeRelationship(id: string) {
   const response = await DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

async function readStatus(id: string) {
   const response = await READ_ENTITY(
      new Request(`http://localhost/api/synergy/entities/${id}`),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
   return entityReadSchema.parse(await response.json()).status;
}

/** What the author sees on the note: the title dot and each link's dot */
async function viewNote(noteId: string) {
   const readResponse = await READ_ENTITY(
      new Request(`http://localhost/api/synergy/entities/${noteId}`),
      { params: Promise.resolve({ id: noteId }) },
   );
   const listResponse = await LIST(
      new Request(
         `http://localhost/api/synergy/entities/${noteId}/relationships?direction=out`,
      ),
      { params: Promise.resolve({ id: noteId }) },
   );
   expect(readResponse.status).toBe(200);
   expect(listResponse.status).toBe(200);

   const { rollUp } = entityReadSchema.parse(await readResponse.json());
   const { relationships: links } = relationshipsPageSchema.parse(
      await listResponse.json(),
   );
   return { rollUp, links };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'lists-and-supersede-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES}), (${owner}, ${TASKS})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a note keeps an ordered list of sources', () => {
   it('keeps its order through an insert and two moves', async () => {
      const note = await registerNewEntity(NOTES);
      const [a, b, c] = await Promise.all([
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
      ]);
      const list = await createList(note, [a, b]);
      const [first, second] = await readMemberIds(list.id);
      expect(first).toBeDefined();
      expect(second).toBeDefined();

      // The new source goes between the two
      const inserted = await addMember(list.id, c, first);
      expect(await readMemberIds(list.id)).toEqual([first, inserted, second]);

      // The last one moves to the top, then the first one to the end
      await moveMember(second!, null);
      expect(await readMemberIds(list.id)).toEqual([second, first, inserted]);
      await moveMember(second!, inserted);
      expect(await readMemberIds(list.id)).toEqual([first, inserted, second]);
   });
});

describe('a task is replaced by two others', () => {
   it('asks first, then marks the task and shows the note an urgent dot', async () => {
      const note = await registerNewEntity(NOTES);
      const [oldTask, newTaskA, newTaskB] = await Promise.all([
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
      ]);
      const cite = randomUUID();
      expect(
         (await post({ id: cite, fromId: note, toId: oldTask, type: 'cites' }))
            .status,
      ).toBe(201);
      expect((await viewNote(note)).rollUp).toEqual({ relationshipIds: [] });

      const asked = await supersede(oldTask, newTaskA);
      expect(asked.status).toBe(409);
      expect(await asked.json()).toEqual({
         code: 'confirmation_required',
         referencedBy: 1,
      });
      expect(await readStatus(oldTask)).toBe('active');

      const first = await supersede(oldTask, newTaskA, true);
      expect(first.status).toBe(201);
      const firstLink = relationshipSchema.parse(await first.json());
      expect(await readStatus(oldTask)).toBe('superseded');

      // A second successor needs no confirmation
      const second = await supersede(oldTask, newTaskB);
      expect(second.status).toBe(201);
      const secondLink = relationshipSchema.parse(await second.json());

      const { rollUp, links } = await viewNote(note);
      expect(links).toMatchObject([{ id: cite, attention: 'urgent' }]);
      expect(rollUp).toEqual({ attention: 'urgent', relationshipIds: [cite] });

      // One successor link goes: the task stays superseded. The last goes:
      // the task is active again and the note's link has no dot.
      await removeRelationship(firstLink.id);
      expect(await readStatus(oldTask)).toBe('superseded');
      await removeRelationship(secondLink.id);
      expect(await readStatus(oldTask)).toBe('active');

      const after = await viewNote(note);
      expect(after.links[0]?.attention).toBeUndefined();
      expect(after.rollUp).toEqual({ relationshipIds: [] });
   });

   it('refuses a supersede loop with cycle', async () => {
      const [taskA, taskB] = await Promise.all([
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
      ]);
      expect((await supersede(taskA, taskB, true)).status).toBe(201);

      const loop = await supersede(taskB, taskA, true);

      expect(loop.status).toBe(409);
      expect(await loop.json()).toEqual({ code: 'cycle' });
      expect(await readStatus(taskB)).toBe('active');
   });
});
