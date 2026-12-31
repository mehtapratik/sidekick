import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/commons/linkable-type';
import { registerEntity } from '../../src/entity/register-entity';
import { saveEntityContent } from '../../src/entity/save-entity-content';
import { relationshipsPageSchema } from '../../src/relationship/commons/contracts/relationship';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { createListRelationshipsHandler } from '../../src/relationship/list-relationships';
import { signInAs } from '../helpers';

// Proves GET /api/synergy/entities/:id/relationships end to end: the real
// guard, handlers and database, with only the Supabase session faked (see
// signInAs). Relationships are made through POST, as a client makes them.
vi.mock('@sidekick/core/supabase/server', () => {
   return {
      createServerClient: vi.fn(),
   };
});

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, entitlement: NOTES, type: 'note' },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, entitlement: TASKS, type: 'task' },
   ],
]);

const PAGE_SIZE = 20;

const owner = randomUUID();
const revoked = randomUUID();
const stranger = randomUUID();

const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const GET = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));

async function registerNewEntity(
   user: string,
   displayName: string,
   provider: typeof NOTES | typeof TASKS,
   type: 'note' | 'task',
) {
   const id = randomUUID();
   await withRLS(user, (tx) => {
      return registerEntity(tx, {
         id,
         provider,
         type,
         displayName,
         actor: { kind: 'human', id: user },
      });
   });

   return id;
}

async function relateEntities(
   fromId: string,
   toId: string,
   options: { type?: string; label?: string } = {},
) {
   const id = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, fromId, toId, ...options }),
      }),
      NO_ROUTE_CONTEXT,
   );

   expect(response.status).toBe(201);
   return id;
}

async function saveEntity(
   user: string,
   id: string,
   bump: 'revision' | 'version',
   baselineContentSeq: number,
) {
   await withRLS(user, (tx) => {
      return saveEntityContent(tx, {
         id,
         baselineContentSeq,
         bump,
         displayName: 'Saved',
         actor: { kind: 'human', id: user },
      });
   });
}

function listRelationships(id: string, query = '') {
   return GET(
      new Request(
         `http://localhost/api/synergy/entities/${id}/relationships${query}`,
      ),
      { params: Promise.resolve({ id }) },
   );
}

async function getRelationshipsListPage(id: string, query = '') {
   const response = await listRelationships(id, query);
   expect(response.status).toBe(200);
   return relationshipsPageSchema.parse(await response.json());
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users 
         (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${revoked}, 'revoked@example.com'),
         (${stranger}, 'stranger@example.com')
   `;

   await testAdminDb`
      INSERT INTO user_feature_entitlements
         (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS}),
         (${stranger}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('GET /api/synergy/entities/:id/relationships', () => {
   it('lists what an entity points to, newest first, each with its related entity', async () => {
      signInAs(owner);
      const noteId = await registerNewEntity(owner, 'The note', NOTES, 'note');
      const taskId = await registerNewEntity(owner, 'The task', TASKS, 'task');
      const otherTaskId = await registerNewEntity(
         owner,
         'The other task',
         TASKS,
         'task',
      );
      const firstLink = await relateEntities(noteId, taskId, {
         label: 'First',
      });
      const secondLink = await relateEntities(noteId, otherTaskId, {
         label: 'Violates',
      });

      const { relationships, nextCursor } =
         await getRelationshipsListPage(noteId);

      expect(nextCursor).toBeNull();
      expect(relationships.map((relationship) => relationship.id)).toEqual([
         secondLink,
         firstLink,
      ]);
      expect(relationships[1]).toMatchObject({
         fromId: noteId,
         toId: taskId,
         label: 'First',
         relatedEntity: {
            id: taskId,
            provider: TASKS,
            type: 'task',
            displayName: 'The task',
            status: 'active',
            availability: 'live',
         },
      });
   });

   it('lists backlinks with direction=in, and the related entity is then the source', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'The source', NOTES, 'note');
      const task = await registerNewEntity(owner, 'The target', TASKS, 'task');
      await relateEntities(note, task);

      const out = await getRelationshipsListPage(task);
      const incoming = await getRelationshipsListPage(task, '?direction=in');

      expect(out.relationships).toEqual([]);
      expect(incoming.relationships).toHaveLength(1);
      expect(incoming.relationships[0]).toMatchObject({
         fromId: note,
         toId: task,
         relatedEntity: {
            id: note,
            displayName: 'The source',
            availability: 'live',
         },
      });
   });

   it('pages backlinks with no gap and no repeat, until nextCursor is null', async () => {
      signInAs(owner);
      const task = await registerNewEntity(owner, 'Popular', TASKS, 'task');
      const note = await registerNewEntity(owner, 'Citing', NOTES, 'note');
      const made: string[] = [];
      // The same pair many times: allowed, since each has its own label
      for (let index = 0; index <= PAGE_SIZE; index++) {
         made.push(
            await relateEntities(note, task, { label: `Label ${index}` }),
         );
      }

      const first = await getRelationshipsListPage(task, '?direction=in');
      const second = await getRelationshipsListPage(
         task,
         `?direction=in&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
      );

      expect(first.relationships).toHaveLength(PAGE_SIZE);
      expect(first.nextCursor).not.toBeNull();
      expect(second.relationships).toHaveLength(1);
      expect(second.nextCursor).toBeNull();
      expect(
         [...first.relationships, ...second.relationships].map(
            (item) => item.id,
         ),
      ).toEqual([...made].reverse());
   });

   it('returns only the relationships of the type asked for', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');
      const task = await registerNewEntity(owner, 'A task', TASKS, 'task');
      const violation = await relateEntities(note, task, { type: 'violates' });
      await relateEntities(note, task, { type: 'exception-to' });
      await relateEntities(note, task);

      const { relationships } = await getRelationshipsListPage(
         note,
         '?type=violates',
      );

      expect(relationships.map((item) => item.id)).toEqual([violation]);
   });

   it('shows a locked relationship by name, type and status only, while the source stays readable', async () => {
      signInAs(revoked);
      const note = await registerNewEntity(revoked, 'My note', NOTES, 'note');
      const task = await registerNewEntity(
         revoked,
         'Secret task',
         TASKS,
         'task',
      );
      await relateEntities(note, task, { label: 'Why' });
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships).toHaveLength(1);
      expect(relationships[0]).toMatchObject({
         label: 'Why',
         relatedEntity: {
            id: task,
            provider: TASKS,
            type: 'task',
            displayName: 'Secret task',
            status: 'active',
            availability: 'locked',
         },
      });
      // Nothing but the index's own fields: no content, version or revision
      expect(Object.keys(relationships[0]?.relatedEntity ?? {}).sort()).toEqual(
         ['availability', 'displayName', 'id', 'provider', 'status', 'type'],
      );
   });

   it('shows a relationship to a deleted entity as deleted', async () => {
      signInAs(owner);
      const note = await registerNewEntity(
         owner,
         'Keeps pointing',
         NOTES,
         'note',
      );
      const task = await registerNewEntity(owner, 'Gone', TASKS, 'task');
      await relateEntities(note, task);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${task}`;

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships).toHaveLength(1);
      expect(relationships[0]).toMatchObject({
         relatedEntity: {
            id: task,
            displayName: 'Gone',
            availability: 'deleted',
         },
      });
   });

   it('leaves out a relationship that was deleted', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');
      const task = await registerNewEntity(owner, 'A task', TASKS, 'task');
      const id = await relateEntities(note, task);
      await testAdminDb`UPDATE relationships SET deleted_at = now() WHERE id = ${id}`;

      expect((await getRelationshipsListPage(note)).relationships).toEqual([]);
   });

   it('answers not_found for another user’s entity, a missing one, a deleted one and an id that is no uuid', async () => {
      signInAs(owner);
      const foreign = await registerNewEntity(
         stranger,
         'Not yours',
         NOTES,
         'note',
      );
      const deleted = await registerNewEntity(owner, 'Deleted', NOTES, 'note');
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${deleted}`;

      for (const id of [foreign, randomUUID(), deleted, 'not-a-uuid']) {
         const response = await listRelationships(id);

         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });

   it('answers 400 for a direction or a type that is not valid', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');

      for (const query of ['?direction=sideways', '?type=']) {
         const response = await listRelationships(note, query);

         expect(response.status).toBe(400);
         expect(await response.json()).toMatchObject({
            code: 'validation_failed',
         });
      }
   });

   it('answers 400 for a cursor it didn’t make', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');
      const versionsCursor = Buffer.from('{"before":3}').toString('base64url');

      for (const cursor of ['not-a-cursor', versionsCursor, '']) {
         const response = await listRelationships(
            note,
            `?cursor=${encodeURIComponent(cursor)}`,
         );

         expect(response.status).toBe(400);
         expect(await response.json()).toEqual({ code: 'invalid_cursor' });
      }
   });
});

describe('GET /api/synergy/entities/:id/relationships: staleness', () => {
   it('marks a reference edited, standard, once its target gets a revision', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Cites', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Cited', TASKS, 'task');
      await relateEntities(note, task, { type: 'cites' });

      const before = await getRelationshipsListPage(note);
      await saveEntity(owner, task, 'revision', 0);
      const after = await getRelationshipsListPage(note);

      expect(before.relationships[0]).not.toHaveProperty('mark');
      expect(before.relationships[0]).not.toHaveProperty('attention');
      expect(after.relationships[0]).toMatchObject({
         mark: 'edited',
         attention: 'standard',
      });
   });

   it('marks a reference changed, urgent, once its target gets a version', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Cites', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Cited', TASKS, 'task');
      await relateEntities(note, task, { type: 'cites' });
      await saveEntity(owner, task, 'version', 0);

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships[0]).toMatchObject({
         mark: 'changed',
         attention: 'urgent',
      });
   });

   it('never marks an association, whatever its target did', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Relates', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Moves on', TASKS, 'task');
      await relateEntities(note, task, { type: 'related-to' });
      await saveEntity(owner, task, 'version', 0);

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships[0]).not.toHaveProperty('mark');
      expect(relationships[0]).not.toHaveProperty('attention');
   });

   it('shows the same marks on a backlink, decided against the listed entity', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Cites', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Cited', TASKS, 'task');
      await relateEntities(note, task, { type: 'cites' });
      await saveEntity(owner, task, 'version', 0);

      const out = await getRelationshipsListPage(note);
      const incoming = await getRelationshipsListPage(task, '?direction=in');

      expect(incoming.relationships[0]).toMatchObject({
         relatedEntity: { id: note },
         mark: 'changed',
         attention: 'urgent',
      });
      expect(incoming.relationships[0]?.mark).toBe(out.relationships[0]?.mark);
   });
});
