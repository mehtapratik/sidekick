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
import { setEntityStatus } from '../../src/entity/change-entity-status';
import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
import { createEntityETag } from '../../src/entity/commons/entity-response';
import { createReadEntityHandler } from '../../src/entity/read-entity';
import { registerEntity } from '../../src/entity/register-entity';
import { saveEntityContent } from '../../src/entity/save-entity-content';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { signInAs } from '../helpers';

// Proves GET /api/synergy/entities/:id end to end: the real guard, handler
// and database, with only the Supabase session faked (see signInAs).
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
      { provider: NOTES, entitlement: NOTES, type: 'note' },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, entitlement: TASKS, type: 'task' },
   ],
]);

const owner = randomUUID();
const revoked = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});

function read(id: string, ifNoneMatch?: string) {
   return GET(
      new Request(`http://localhost/api/synergy/entities/${id}`, {
         headers: ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {},
      }),
      { params: Promise.resolve({ id }) },
   );
}

// Registers a fresh entity, straight through the repository
async function newEntity(
   user: string = owner,
   provider: typeof NOTES | typeof TASKS = NOTES,
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type: provider === NOTES ? 'note' : 'task',
         displayName: provider === NOTES ? 'A note' : 'A task',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// A note citing a fresh task (a reference), made through POST as a client
// makes it, for the signed-in user
async function citeNewTask(user: string, noteId: string) {
   const taskId = await newEntity(user, TASKS);
   const relationshipId = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({
            id: relationshipId,
            fromId: noteId,
            toId: taskId,
            type: 'cites',
         }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
   return { taskId, relationshipId };
}

// Saves a fresh entity's content once (its content_seq is still 0)
function saveOnce(
   id: string,
   bump: 'revision' | 'version',
   user: string = owner,
) {
   return withRLS(user, (tx) =>
      saveEntityContent(tx, {
         id,
         baselineContentSeq: 0,
         bump,
         displayName: 'Saved',
         actor: { kind: 'human', id: user },
      }),
   );
}

async function readRollUp(id: string) {
   const response = await read(id);
   expect(response.status).toBe(200);
   return entityReadSchema.parse(await response.json()).rollUp;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${revoked}, 'revoked@example.com'),
         (${stranger}, 'stranger@example.com')
   `;

   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('GET /api/synergy/entities/:id', () => {
   it('returns the entity with the hash of its JSON as the ETag', async () => {
      signInAs(owner);
      const id = await newEntity();

      const response = await read(id);
      // The response keeps its own contract
      const entity = entityReadSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(createEntityETag(entity));
      expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
      expect(entity).toMatchObject({
         id,
         provider: 'sandbox-notes',
         type: 'note',
         contentSeq: 0,
         rollUp: { relationshipIds: [] },
      });
   });

   it('answers 304 with no body while the ETag still matches', async () => {
      signInAs(owner);
      const id = await newEntity();
      const etag = (await read(id)).headers.get('ETag') ?? '';

      const response = await read(id, etag);

      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(await response.text()).toBe('');
   });

   it('answers 200 with a new ETag once someone has saved', async () => {
      signInAs(owner);
      const id = await newEntity();
      const etag = (await read(id)).headers.get('ETag') ?? '';
      await withRLS(owner, (tx) =>
         saveEntityContent(tx, {
            id,
            baselineContentSeq: 0,
            bump: 'revision',
            displayName: 'Edited',
            actor: { kind: 'human', id: owner },
         }),
      );

      const response = await read(id, etag);

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).not.toBe(etag);
      expect(await response.json()).toMatchObject({ displayName: 'Edited' });
   });

   it('answers 404 for another user’s entity, the same as a missing one', async () => {
      signInAs(owner);
      const id = await newEntity();

      signInAs(stranger);
      const response = await read(id);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
   });

   it('answers 404 for a deleted entity', async () => {
      signInAs(owner);
      const id = await newEntity();
      // As postgres: only a provider has a route that deletes
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      const response = await read(id);

      expect(response.status).toBe(404);
   });

   it('answers 404, never 500, for an id that isn’t a uuid', async () => {
      signInAs(owner);

      const response = await read('not-a-uuid');

      expect(response.status).toBe(404);
   });
});

describe('GET /api/synergy/entities/:id: the roll-up', () => {
   it('needs no attention while every reference is fresh', async () => {
      signInAs(owner);
      const note = await newEntity();
      await citeNewTask(owner, note);

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({ relationshipIds: [] });
   });

   it('is standard once a cited task gets a revision', async () => {
      signInAs(owner);
      const note = await newEntity();
      const { taskId, relationshipId } = await citeNewTask(owner, note);
      await saveOnce(taskId, 'revision');

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({
         attention: 'standard',
         relationshipIds: [relationshipId],
      });
   });

   it.each([
      ['gets a version', (id: string) => saveOnce(id, 'version')],
      [
         'is deprecated',
         (id: string) =>
            withRLS(owner, (tx) =>
               setEntityStatus(tx, {
                  id,
                  status: 'deprecated',
                  actor: { kind: 'human', id: owner },
               }),
            ),
      ],
      [
         'is deleted',
         // As postgres: only a provider has a route that deletes
         (id: string) =>
            testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`,
      ],
   ])('is urgent once a cited task %s', async (_, moveTask) => {
      signInAs(owner);
      const note = await newEntity();
      const { taskId, relationshipId } = await citeNewTask(owner, note);
      await moveTask(taskId);

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });

   it('takes urgent over standard and lists only the urgent references', async () => {
      signInAs(owner);
      const note = await newEntity();
      const edited = await citeNewTask(owner, note);
      const changed = await citeNewTask(owner, note);
      await saveOnce(edited.taskId, 'revision');
      await saveOnce(changed.taskId, 'version');

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [changed.relationshipId],
      });
   });

   it('says nothing about a target the caller can no longer open', async () => {
      signInAs(revoked);
      const note = await newEntity(revoked);
      const { taskId } = await citeNewTask(revoked, note);
      await saveOnce(taskId, 'version', revoked);
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({ relationshipIds: [] });
   });

   it('gives a new ETag, and a 200 to the old one, when only the roll-up moves', async () => {
      signInAs(owner);
      const note = await newEntity();
      const { taskId } = await citeNewTask(owner, note);
      const etag = (await read(note)).headers.get('ETag') ?? '';
      await saveOnce(taskId, 'version');

      const response = await read(note, etag);
      const entity = entityReadSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).not.toBe(etag);
      // The note itself did not move: only its roll-up did
      expect(entity).toMatchObject({ version: 1, revision: 0, contentSeq: 0 });
      expect(entity.rollUp.attention).toBe('urgent');
   });
});
