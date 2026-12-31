import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { ENTITY_TYPE, FEATURE_KEY } from '../../src';
import { taskSchema } from '../../src/contracts';
import {
   createTaskEndpoint,
   deleteTaskEndpoint,
   saveTaskEndpoint,
} from '../../src/server';
import { signInAs, withSynergyContext } from '../helpers';

// Proves the tasks routes end to end: the real guard, handlers, Synergy and
// database, with only the Supabase session faked (see signInAs). Runs inside
// pnpm test:integration, on a database built from every package's migrations.
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const otherEntitled = randomUUID();
const notEntitled = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(withSynergyContext(createTaskEndpoint), {
   feature: FEATURE_KEY,
});
const PUT = withApiGuard(withSynergyContext(saveTaskEndpoint), {
   feature: FEATURE_KEY,
});

const DELETE = withApiGuard(withSynergyContext(deleteTaskEndpoint), {
   feature: FEATURE_KEY,
});

function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/sandbox/tasks/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

function create(id: string, title = 'First task', done = false) {
   return POST(
      new Request('http://localhost/api/sandbox/tasks', {
         method: 'POST',
         body: JSON.stringify({ id, title, done }),
      }),
      NO_ROUTE_CONTEXT,
   );
}

function save(
   id: string,
   title: string,
   done: boolean,
   baselineContentSeq: number,
) {
   return PUT(
      new Request(`http://localhost/api/sandbox/tasks/${id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title,
            done,
            baselineContentSeq,
         }),
      }),
      { params: Promise.resolve({ id }) },
   );
}

// Reads as postgres too: the kinds of the entity's events, in the order they were written
async function eventKinds(taskId: string): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${taskId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedTask(id: string) {
   const [row] = await testAdminDb`
      SELECT 
         tasks.title,
         tasks.done, 
         entity.provider, 
         entity.type, 
         entity.content_seq,
         entity.display_name,
         entity.title AS entity_title,
         entity.actor_kind,
         entity.actor_id
      FROM 
         sandbox_tasks tasks JOIN entity_index entity 
      ON
         tasks.id = entity.id
      WHERE
         tasks.id = ${id}
   `;

   return row;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO
         auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${otherEntitled}, 'entitled@example.com'),
         (${notEntitled}, 'not_entitled@example.com')
   `;

   await testAdminDb`
      INSERT INTO
         user_feature_entitlements
         (user_id, feature_key)
      VALUES
         (${owner}, ${FEATURE_KEY}),
         (${otherEntitled}, ${FEATURE_KEY})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('tasks routes', () => {
   it('creates a task and registers it with Synergy as a sandbox task', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await create(id);

      expect(response.status).toBe(201);
      const task = taskSchema.parse(await response.json());
      expect(task).toMatchObject({
         id,
         title: 'First task',
         done: false,
         contentSeq: 0,
      });
      expect(await storedTask(id)).toEqual({
         title: 'First task',
         done: false,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.TASK,
         content_seq: 0,
         // Synergy shows the provider's title, and records who created it
         display_name: 'First task',
         entity_title: 'First task',
         actor_kind: 'human',
         actor_id: owner,
      });
   });

   it('answers a repeated create with the same task and writes nothing more', async () => {
      signInAs(owner);
      const id = randomUUID();

      const first = await create(id);
      const again = await create(id);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });

   it('refuses a repeated id with other content with 409 and changes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      const otherTitle = await create(id, 'Other title');
      const otherDone = await create(id, 'First task', true);

      expect([otherTitle.status, otherDone.status]).toEqual([409, 409]);
      expect(await otherTitle.json()).toEqual({ code: 'id_in_use' });
      expect(await storedTask(id)).toMatchObject({
         title: 'First task',
         done: false,
      });
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });

   it('refuses a repeat of the first create once the task was edited', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await save(id, 'First task', true, 0);

      const again = await create(id);

      expect(again.status).toBe(409);
      expect(await storedTask(id)).toMatchObject({ done: true });
   });

   it("answers 409 for another user's id, with the same body as other content", async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);
      const response = await create(id);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await storedTask(id)).toMatchObject({ actor_id: owner });
   });

   it('answers 409 for the id of a deleted task', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await testAdminDb`UPDATE sandbox_tasks SET deleted_at = now() WHERE id = ${id}`;
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      const again = await create(id);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });

   it('saves from the current baseline and moves content_seq', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      const response = await save(id, 'Edited', true, 0);

      expect(response.status).toBe(200);
      expect(taskSchema.parse(await response.json()).contentSeq).toBe(1);
      expect(await storedTask(id)).toMatchObject({
         title: 'Edited',
         display_name: 'Edited',
         done: true,
         content_seq: 1,
      });
   });

   it('refuses a stale save with 409 and writes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await save(id, 'First tab', true, 0);

      // The second tab still started from 0
      const response = await save(id, 'Second tab', true, 0);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'stale_content' });
      expect(await storedTask(id)).toMatchObject({
         title: 'First tab',
         content_seq: 1,
      });
   });

   it('refuses a user without the feature with 403 and writes nothing', async () => {
      signInAs(notEntitled);
      const id = randomUUID();

      const response = await create(id);

      expect(response.status).toBe(403);
      expect(await storedTask(id)).toBeUndefined();
   });

   it('answers 404 for another user’s task, the same as a missing one', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);
      const response = await save(id, 'Not mine', true, 0);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
      expect(await storedTask(id)).toMatchObject({ title: 'First task' });
   });

   it('answers 400 for invalid input and writes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await create(id, '   ');

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['title'] }],
      });
      expect(await storedTask(id)).toBeUndefined();
   });

   it('deletes a task and its entity, and a repeat writes nothing more', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      expect((await remove(id)).status).toBe(200);
      expect((await remove(id)).status).toBe(200);

      const [row] = await testAdminDb`
         SELECT
            task.deleted_at IS NOT NULL AS task,
            entity.deleted_at IS NOT NULL AS entity
         FROM sandbox_tasks task JOIN entity_index entity ON entity.id = task.id
         WHERE task.id = ${id}
      `;
      expect(row).toEqual({ task: true, entity: true });
      expect(await eventKinds(id)).toEqual([
         'entity.created',
         'entity.deleted',
      ]);
      expect((await save(id, 'Back', false, 0)).status).toBe(404);
   });

   it('answers 404 when another user deletes the task', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);

      expect((await remove(id)).status).toBe(404);
   });

   it('answers 403 to a save and a delete once the module is off', async () => {
      const revoked = randomUUID();
      await testAuthDb`
         INSERT INTO auth.users (id, email)
         VALUES (${revoked}, 'task-revoked@example.com')
      `;
      await testAdminDb`
         INSERT INTO user_feature_entitlements (user_id, feature_key)
         VALUES (${revoked}, ${FEATURE_KEY})
      `;
      signInAs(revoked);
      const id = randomUUID();
      await create(id);
      await testAdminDb`
         DELETE FROM user_feature_entitlements WHERE user_id = ${revoked}
      `;

      expect((await save(id, 'Off', true, 0)).status).toBe(403);
      expect((await remove(id)).status).toBe(403);

      expect(await storedTask(id)).toMatchObject({ title: 'First task' });
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });
});
