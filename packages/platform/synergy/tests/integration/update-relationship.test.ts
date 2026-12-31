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
import { createUpdateRelationshipHandler } from '../../src/relationship/update-relationship';
import { signInAs } from '../helpers';

// Proves PATCH /api/synergy/relationships/:id end to end: the real guard, handler and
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
const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});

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

function update(id: string, body: unknown) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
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
         (${owner}, 'update-owner@example.com'),
         (${revoked}, 'update-revoked@example.com'),
         (${stranger}, 'update-stranger@example.com')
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

describe('PATCH /api/synergy/relationships/:id', () => {
   it('retypes an association to a reference, keeping the id and moving the snapshot', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'violates',
      });
      // The task moves on after the relationship was made
      await testAdminDb`UPDATE entity_index SET version = 3, revision = 2 WHERE id = ${task}`;

      const first = await update(id, { type: 'exception-to' });
      const repeat = await update(id, { type: 'exception-to' });

      expect(first.status).toBe(200);
      expect(relationshipSchema.parse(await first.json())).toMatchObject({
         id,
         type: 'exception-to',
         toVersion: 3,
         toRevision: 2,
      });
      expect(repeat.status).toBe(200);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.updated',
      ]);
   });

   it('keeps the snapshot when only the label changes', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'exception-to',
      });
      await testAdminDb`UPDATE entity_index SET version = 4 WHERE id = ${task}`;

      const response = await update(id, { label: 'Still an exception' });

      expect(relationshipSchema.parse(await response.json())).toMatchObject({
         label: 'Still an exception',
         toVersion: 1,
      });
   });

   it('refuses a retype that would close a reference loop', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      await createRelationshipThroughApi({
         fromId: task,
         toId: note,
         type: 'explained-by',
      });
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'violates',
      });

      const response = await update(id, { type: 'exception-to' });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'cycle' });
      expect((await relationshipRow(id)).type).toBe('violates');
   });

   it('refuses a deprecated new type', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      // postgres bypasses RLS and the grants: the only way to change vocabulary
      await testAdminDb`UPDATE relationship_types SET status = 'deprecated' WHERE source_key = 'defined-by'`;

      try {
         const response = await update(id, { type: 'defined-by' });

         expect(response.status).toBe(422);
         expect(await response.json()).toEqual({
            code: 'deprecated_vocabulary',
         });
      } finally {
         await testAdminDb`UPDATE relationship_types SET status = 'active' WHERE source_key = 'defined-by'`;
      }
   });

   it('sets and clears a label, and a repeat writes nothing', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      await update(id, { label: 'Why it matters' });
      const cleared = await update(id, { label: null });
      const before = await relationshipRow(id);
      const repeat = await update(id, { label: null });

      expect(
         relationshipSchema.parse(await cleared.json()).label,
      ).toBeUndefined();
      expect(repeat.status).toBe(200);
      expect((await relationshipRow(id)).updated_at).toEqual(before.updated_at);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.updated',
         'relationship.updated',
      ]);
   });

   it('tombstones a relationship that only an attachment held, and a repeat is not_found', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      const first = await update(id, { attached: false });
      const repeat = await update(id, { attached: false });

      expect(first.status).toBe(200);
      const row = await relationshipRow(id);
      expect(row.deleted_at).not.toBeNull();
      expect(row.deletion_batch_id).not.toBeNull();
      expect(repeat.status).toBe(404);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.detached',
         'relationship.deleted',
      ]);
   });

   it('keeps a mentioned relationship alive when it is detached, and attaches it again', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      // Nothing writes `mentioned` before lesson 9
      await testAdminDb`UPDATE relationships SET mentioned = true WHERE id = ${id}`;

      await update(id, { attached: false });
      const reattached = await update(id, { attached: true });

      expect((await relationshipRow(id)).deleted_at).toBeNull();
      expect(relationshipSchema.parse(await reattached.json()).attached).toBe(
         true,
      );
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.detached',
         'relationship.attached',
      ]);
   });

   it('lets a removal through a locked end, and refuses any other change', async () => {
      signInAs(revoked);
      const note = await newEntity(revoked);
      const task = await newEntity(revoked, TASKS, 'task');
      const labelled = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      const detached = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const change = await update(labelled, { label: 'New label' });
      const removal = await update(detached, { attached: false });

      expect(change.status).toBe(403);
      expect(await change.json()).toEqual({ code: 'locked' });
      expect(removal.status).toBe(200);
   });

   it('answers not_found for another user’s relationship and an id that is not a uuid', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      signInAs(stranger);
      const foreign = await update(id, { label: 'Not mine' });
      const malformed = await update('not-a-uuid', { label: 'x' });

      expect(foreign.status).toBe(404);
      expect(malformed.status).toBe(404);
   });

   it('answers 400 for an empty body', async () => {
      signInAs(owner);

      const response = await update(randomUUID(), {});

      expect(response.status).toBe(400);
   });
});
