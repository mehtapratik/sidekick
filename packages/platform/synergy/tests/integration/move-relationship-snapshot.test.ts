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
import { relationshipSchema } from '../../src/relationship/commons/contracts/relationship';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { createMoveRelationshipSnapshotHandler } from '../../src/relationship/move-relationship-snapshot';
import { signInAs } from '../helpers';

// Proves PATCH /api/synergy/relationships/:id/snapshot end to end: the real guard,
// handler and database, with only the Supabase session faked (see signInAs).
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

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const PATCH = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
   { lockUser: true },
);

/** Creates a relationship through the real route and answers its id */
async function createRelationshipThroughApi(body: {
   fromId: string;
   toId: string;
   type?: string;
}): Promise<string> {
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

function moveSnapshot(id: string, body: unknown) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}/snapshot`, {
         method: 'PATCH',
         body: JSON.stringify(body),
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

async function entityRow(id: string) {
   return requireRow(
      await testAdminDb`SELECT version, revision, content_seq FROM entity_index WHERE id = ${id}`,
   );
}

async function relationshipEvents(id: string) {
   return testAdminDb`
      SELECT kind, payload FROM outbox WHERE subject_id = ${id} ORDER BY xact_id, id
   `;
}

/** A reference from a new note to a new task, as its author confirmed it */
async function createReference(user: string) {
   const note = await newEntity(user);
   const task = await newEntity(user, TASKS, 'task');
   const id = await createRelationshipThroughApi({
      fromId: note,
      toId: task,
      type: 'exception-to',
   });
   return { id, note, task };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'snapshot-owner@example.com'),
         (${revoked}, 'snapshot-revoked@example.com')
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

describe('PATCH /api/synergy/relationships/:id/snapshot', () => {
   it('moves the snapshot, records one event, and a repeat changes nothing', async () => {
      signInAs(owner);
      const { id, task } = await createReference(owner);
      await testAdminDb`UPDATE entity_index SET version = 3, revision = 2 WHERE id = ${task}`;
      const taskBefore = await entityRow(task);

      const first = await moveSnapshot(id, { toVersion: 3, toRevision: 2 });
      const afterFirst = await relationshipRow(id);
      const repeat = await moveSnapshot(id, { toVersion: 3, toRevision: 2 });

      expect(first.status).toBe(200);
      expect(relationshipSchema.parse(await first.json())).toMatchObject({
         id,
         toVersion: 3,
         toRevision: 2,
      });
      expect(repeat.status).toBe(200);
      expect(relationshipSchema.parse(await repeat.json())).toMatchObject({
         toVersion: 3,
         toRevision: 2,
      });
      expect((await relationshipRow(id)).updated_at).toEqual(
         afterFirst.updated_at,
      );
      expect(await relationshipEvents(id)).toMatchObject([
         { kind: 'relationship.created' },
         {
            kind: 'relationship.snapshot_moved',
            payload: {
               from: { version: 1, revision: 0 },
               to: { version: 3, revision: 2 },
            },
         },
      ]);
      // Metadata only: no counter moves on the target
      expect(await entityRow(task)).toEqual(taskBefore);
   });

   it('refuses an association with not_a_reference', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'related-to',
      });

      const response = await moveSnapshot(id, { toVersion: 1, toRevision: 0 });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'not_a_reference' });
      expect(await relationshipEvents(id)).toHaveLength(1);
   });

   it('refuses counters the target has moved past with snapshot_outdated', async () => {
      signInAs(owner);
      const { id, task } = await createReference(owner);
      // The author saw version 1, revision 1; the target then got a new version
      await testAdminDb`UPDATE entity_index SET version = 2, revision = 1 WHERE id = ${task}`;

      const response = await moveSnapshot(id, { toVersion: 1, toRevision: 1 });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'snapshot_outdated' });
      expect(await relationshipRow(id)).toMatchObject({
         to_version: 1,
         to_revision: 0,
      });
      expect(await relationshipEvents(id)).toHaveLength(1);
   });

   it('answers 404 for a deleted target and for an id that does not exist', async () => {
      signInAs(owner);
      const { id, task } = await createReference(owner);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${task}`;

      const deletedTarget = await moveSnapshot(id, {
         toVersion: 1,
         toRevision: 0,
      });
      const missing = await moveSnapshot(randomUUID(), {
         toVersion: 1,
         toRevision: 0,
      });
      const malformed = await moveSnapshot('not-a-uuid', {
         toVersion: 1,
         toRevision: 0,
      });

      expect(deletedTarget.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(malformed.status).toBe(404);
   });

   it('answers 403 when an end is locked', async () => {
      signInAs(revoked);
      const { id } = await createReference(revoked);
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const response = await moveSnapshot(id, { toVersion: 1, toRevision: 0 });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ code: 'locked' });
   });

   it('answers 400 for a body that is not two counters', async () => {
      signInAs(owner);
      const { id } = await createReference(owner);

      const empty = await moveSnapshot(id, {});
      const negative = await moveSnapshot(id, { toVersion: 0, toRevision: -1 });

      expect(empty.status).toBe(400);
      expect(negative.status).toBe(400);
   });
});
