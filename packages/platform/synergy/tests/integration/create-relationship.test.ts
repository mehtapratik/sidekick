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
import { relationshipSchema } from '../../src/relationship/commons/contracts/relationship';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { signInAs } from '../helpers';

// Proves POST /api/synergy/relationships end to end: the real guard, handler and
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
const noTasks = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route file
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});

interface RelationshipBody {
   id?: string;
   fromId: string;
   toId: string;
   type?: string;
   label?: string;
}

function create(body: RelationshipBody, key?: string) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         headers: key === undefined ? {} : { 'Idempotency-Key': key },
         body: JSON.stringify({ id: randomUUID(), ...body }),
      }),
      NO_ROUTE_CONTEXT,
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
async function relationshipRows(id: string) {
   return testAdminDb`SELECT * FROM relationships WHERE id = ${id}`;
}

async function relationshipEvents(id: string) {
   return testAdminDb`SELECT kind, payload FROM outbox WHERE subject_id = ${id}`;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${noTasks}, 'no-tasks@example.com'),
         (${stranger}, 'stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${noTasks}, ${NOTES}),
         (${noTasks}, ${TASKS}),
         (${stranger}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('POST /api/synergy/relationships', () => {
   it('links a note to a task with a label and a type, snapshotting the target', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = randomUUID();

      const response = await create({
         id,
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
      });

      expect(response.status).toBe(201);
      const relationship = relationshipSchema.parse(await response.json());
      expect(relationship).toMatchObject({
         id,
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
         toVersion: 1,
         toRevision: 0,
         attached: true,
         mentioned: false,
      });
      expect(await relationshipEvents(id)).toEqual([
         {
            kind: 'relationship.created',
            payload: { fromId: note, toId: task, type: 'violates' },
         },
      ]);
   });

   it('makes an untyped relationship when the request names no type', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');

      const response = await create({ fromId: note, toId: task });

      expect(response.status).toBe(201);
      expect(relationshipSchema.parse(await response.json())).toMatchObject({
         type: 'untyped',
      });
   });

   it('replays the stored relationship when a key is retried, writing one row and one event', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      const key = randomUUID();

      const first = await create(body, key);
      const retry = await create(body, key);

      expect(first.status).toBe(201);
      expect(retry.status).toBe(201);
      expect(await retry.json()).toEqual(await first.json());
      expect(await relationshipRows(body.id)).toHaveLength(1);
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('refuses a key reused with another body, and writes nothing for it', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const key = randomUUID();
      await create({ fromId: note, toId: task }, key);
      const other = randomUUID();

      const response = await create(
         { id: other, fromId: note, toId: task, label: 'Different' },
         key,
      );

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
         code: 'idempotency_key_reused',
      });
      expect(await relationshipRows(other)).toHaveLength(0);
   });

   it('refuses an empty or oversized key', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');

      const empty = await create({ fromId: note, toId: task }, '');
      const oversized = await create(
         { fromId: note, toId: task },
         'k'.repeat(256),
      );

      expect(empty.status).toBe(400);
      expect(oversized.status).toBe(400);
   });

   it('refuses a reference that would close a loop, whatever the two types', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      expect(
         (await create({ fromId: note, toId: task, type: 'explained-by' }))
            .status,
      ).toBe(201);

      const back = await create({
         fromId: task,
         toId: note,
         type: 'exception-to',
      });

      expect(back.status).toBe(409);
      expect(await back.json()).toEqual({ code: 'cycle' });
   });

   it('allows an association back along a reference, and a loop of associations', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      await create({ fromId: note, toId: task, type: 'explained-by' });

      const back = await create({
         fromId: task,
         toId: note,
         type: 'related-to',
      });
      const again = await create({
         fromId: note,
         toId: task,
         type: 'related-to',
      });

      expect(back.status).toBe(201);
      expect(again.status).toBe(201);
   });

   it.each(['cites', 'related-to'])(
      'refuses a link of type %s from an entity to itself',
      async (type) => {
         signInAs(owner);
         const note = await newEntity(owner);

         const response = await create({ fromId: note, toId: note, type });

         expect(response.status).toBe(422);
         expect(await response.json()).toEqual({ code: 'self_relationship' });
      },
   );

   it('refuses a deprecated type', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      // postgres bypasses RLS and the grants: the only way to change vocabulary
      await testAdminDb`UPDATE relationship_types SET status = 'deprecated' WHERE source_key = 'inspired-by'`;

      try {
         const response = await create({
            fromId: note,
            toId: task,
            type: 'inspired-by',
         });

         expect(response.status).toBe(422);
         expect(await response.json()).toEqual({
            code: 'deprecated_vocabulary',
         });
      } finally {
         await testAdminDb`UPDATE relationship_types SET status = 'active' WHERE source_key = 'inspired-by'`;
      }
   });

   it('answers not_found for a type that does not exist', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');

      const response = await create({
         fromId: note,
         toId: task,
         type: 'no-such-type',
      });

      expect(response.status).toBe(404);
   });

   it('answers locked when the caller lacks the target type’s entitlement', async () => {
      signInAs(noTasks);
      const note = await newEntity(noTasks);
      const task = await newEntity(noTasks, TASKS, 'task');
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${noTasks} AND feature_key = ${TASKS}`;

      const toLocked = await create({ fromId: note, toId: task });
      const fromLocked = await create({ fromId: task, toId: note });

      expect(toLocked.status).toBe(403);
      expect(await toLocked.json()).toEqual({ code: 'locked' });
      expect(fromLocked.status).toBe(403);
   });

   it('answers not_found for another user’s entity, a missing one and a deleted one', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const foreign = await newEntity(stranger);
      const deleted = await newEntity(owner);
      await testAdminDb`
         UPDATE entity_index SET deleted_at = now() WHERE id = ${deleted}
      `;

      const responses = await Promise.all([
         create({ fromId: note, toId: foreign }),
         create({ fromId: foreign, toId: note }),
         create({ fromId: note, toId: randomUUID() }),
         create({ fromId: note, toId: deleted }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([
         404, 404, 404, 404,
      ]);
   });

   it('answers 400 for a body that is not valid', async () => {
      signInAs(owner);

      const response = await create({
         fromId: 'not-a-uuid',
         toId: randomUUID(),
      });

      expect(response.status).toBe(400);
   });

   it('answers a repeated id with the same relationship and writes nothing more', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = {
         id: randomUUID(),
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
      };

      const first = await create(body);
      const again = await create(body);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await relationshipRows(body.id)).toHaveLength(1);
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('replays a repeat that left the type and label out', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };

      const first = await create(body);
      const again = await create(body);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('refuses a repeated id with other content with 409 and changes nothing', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const otherTask = await newEntity(owner, TASKS, 'task');
      const body = {
         id: randomUUID(),
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
      };
      await create(body);

      const otherLabel = await create({ ...body, label: 'Other label' });
      const otherType = await create({ ...body, type: 'exception-to' });
      const otherTarget = await create({ ...body, toId: otherTask });

      expect(
         [otherLabel, otherType, otherTarget].map(
            (response) => response.status,
         ),
      ).toEqual([409, 409, 409]);
      expect(await otherLabel.json()).toEqual({ code: 'id_in_use' });
      expect(await relationshipRows(body.id)).toMatchObject([
         { to_id: task, type: 'violates', label: 'Breaks the rule' },
      ]);
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('refuses a repeat once the relationship is no longer attached', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      await create(body);
      await testAdminDb`
         UPDATE relationships SET attached = false, mentioned = true WHERE id = ${body.id}
      `;

      const again = await create(body);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });

   it("answers 409 for another user's id, with the same body as other content", async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      await create(body);

      signInAs(stranger);
      const strangerNote = await newEntity(stranger);
      const strangerOtherNote = await newEntity(stranger);
      const response = await create({
         id: body.id,
         fromId: strangerNote,
         toId: strangerOtherNote,
      });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await relationshipRows(body.id)).toMatchObject([
         { user_id: owner },
      ]);
   });

   it('answers 409 for the id of a deleted relationship', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      await create(body);
      await testAdminDb`UPDATE relationships SET deleted_at = now() WHERE id = ${body.id}`;

      const again = await create(body);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });
});
