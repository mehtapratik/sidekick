import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { requireRow, withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/commons/linkable-type';
import { registerEntity } from '../../src/entity/register-entity';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { deleteRelationshipHandler } from '../../src/relationship/delete-relationship';
import { signInAs } from '../helpers';

// Proves DELETE /api/synergy/relationships/:id end to end: the real guard, handler and
// database, with only the Supabase session faked (see signInAs).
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
const revoked = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });

interface RelationshipBody {
   fromId: string;
   toId: string;
   type?: string;
   label?: string;
}

/** Creates a relationship through the real route and answers its id */
async function createRelationshipThroughApi(
   body: RelationshipBody,
): Promise<string> {
   const id = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, ...body }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
   return id;
}

function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

async function newEntity(
   user: string,
   provider = NOTES,
   type = 'note',
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function relationshipRow(id: string) {
   return requireRow(
      await testAdminDb`SELECT * FROM relationships WHERE id = ${id}`,
   );
}

async function relationshipEventKinds(id: string) {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${id} ORDER BY xact_id, id
   `;
   return rows.map((row) => row.kind);
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'delete-owner@example.com'),
         (${revoked}, 'delete-revoked@example.com'),
         (${stranger}, 'delete-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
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

describe('DELETE /api/synergy/relationships/:id', () => {
   it('tombstones the relationship and records one event, and a repeat answers 200 with no second event', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      const first = await remove(id);
      const deletedAt = (await relationshipRow(id)).deleted_at;
      const repeat = await remove(id);

      expect(first.status).toBe(200);
      expect(await first.text()).toBe('');
      expect(repeat.status).toBe(200);
      const row = await relationshipRow(id);
      expect(row.deleted_at).toEqual(deletedAt);
      expect(row.deletion_batch_id).not.toBeNull();
      // The flags stay as they were, so a later restore can bring the relationship back
      expect(row.attached).toBe(true);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.deleted',
      ]);
   });

   it('deletes a relationship through a locked end', async () => {
      signInAs(revoked);
      const note = await newEntity(revoked);
      const task = await newEntity(revoked, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const response = await remove(id);

      expect(response.status).toBe(200);
      expect((await relationshipRow(id)).deleted_at).not.toBeNull();
   });

   it('deletes a relationship whose target was deleted', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${task}`;

      const response = await remove(id);

      expect(response.status).toBe(200);
   });

   it('answers not_found for another user’s relationship, a missing id and an id that is not a uuid', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      signInAs(stranger);
      const responses = await Promise.all([
         remove(id),
         remove(randomUUID()),
         remove('not-a-uuid'),
      ]);

      expect(responses.map((response) => response.status)).toEqual([
         404, 404, 404,
      ]);
      expect((await relationshipRow(id)).deleted_at).toBeNull();
   });
});
