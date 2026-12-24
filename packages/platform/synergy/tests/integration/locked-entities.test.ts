import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
import { createListRelationshipsHandler } from '../../src/api/list-relationships';
import { createListEntityVersionsHandler } from '../../src/api/list-versions';
import { createReadEntityHandler } from '../../src/api/read-entity';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// A module that is off gives no answer about its own entities (D324). The real
// guard, handlers and database; only the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const stranger = randomUUID();

const TASKS = 'sandbox-tasks';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, type: 'task', entitlement: TASKS },
   ],
]);

// The same guard options as apps/app's route files
const READ = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const PATCH_STATUS = withApiGuard(
   createChangeEntityStatusHandler(LINKABLE_TYPES),
   { lockUser: true },
);
const LIST_VERSIONS = withApiGuard(
   createListEntityVersionsHandler(LINKABLE_TYPES),
);
const LIST_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE_TYPES),
);

const urlOf = (id: string) => `http://localhost/api/synergy/entities/${id}`;
const contextOf = (id: string) => ({ params: Promise.resolve({ id }) });

/** The four routes that answer about one entity, by name */
const ENTITY_ROUTES: ReadonlyArray<
   [name: string, call: (id: string) => Promise<Response>]
> = [
   ['GET entity', (id) => READ(new Request(urlOf(id)), contextOf(id))],
   [
      'PATCH status',
      (id) =>
         PATCH_STATUS(
            new Request(`${urlOf(id)}/status`, {
               method: 'PATCH',
               body: JSON.stringify({ status: 'deprecated' }),
            }),
            contextOf(id),
         ),
   ],
   [
      'GET versions',
      (id) =>
         LIST_VERSIONS(new Request(`${urlOf(id)}/versions`), contextOf(id)),
   ],
   [
      'GET relationships',
      (id) =>
         LIST_RELATIONSHIPS(
            new Request(`${urlOf(id)}/relationships`),
            contextOf(id),
         ),
   ],
];

async function newTask(user: string): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider: TASKS,
         type: 'task',
         displayName: 'Secret task',
         actor: { kind: 'human', id: user },
      }),
   );

   return id;
}

async function turnTasksOn(user: string): Promise<void> {
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${user}, ${TASKS})
      ON CONFLICT DO NOTHING
   `;
}

async function turnTasksOff(user: string): Promise<void> {
   await testAdminDb`
      DELETE FROM user_feature_entitlements
      WHERE user_id = ${user} AND feature_key = ${TASKS}
   `;
}

async function storedStatus(id: string): Promise<string | undefined> {
   const [row] = await testAdminDb`
      SELECT status FROM entity_index WHERE id = ${id}
   `;

   return row?.status;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'locked-owner@example.com'),
         (${stranger}, 'locked-stranger@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe.each(ENTITY_ROUTES)('%s of a module that is off', (_name, call) => {
   it('answers 403 locked, writes nothing, and answers again once the module is on', async () => {
      signInAs(owner);
      const id = await newTask(owner);
      await turnTasksOff(owner);

      const locked = await call(id);

      expect(locked.status).toBe(403);
      expect(await locked.json()).toEqual({ code: 'locked' });
      expect(await storedStatus(id)).toBe('active');

      await turnTasksOn(owner);
      expect((await call(id)).status).toBe(200);
   });

   it('answers locked for a deleted entity too, so a delete does not show', async () => {
      signInAs(owner);
      const id = await newTask(owner);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      await turnTasksOff(owner);
      expect((await call(id)).status).toBe(403);

      await turnTasksOn(owner);
      expect((await call(id)).status).toBe(404);
   });

   it("answers 404 for another user's entity and for a missing one", async () => {
      signInAs(owner);
      const foreign = await newTask(stranger);
      await turnTasksOff(owner);

      for (const id of [foreign, randomUUID()]) {
         const response = await call(id);
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });
});
