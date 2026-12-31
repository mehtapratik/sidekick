import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { createChangeEntityStatusHandler } from '../../src/entities/api/change-entity-status';
import { createListEntityVersionsHandler } from '../../src/entities/api/list-versions';
import { createReadEntityHandler } from '../../src/entities/api/read-entity';
import { registerEntity } from '../../src/entities/repository/entities';
import { deleteEntity } from '../../src/entities/repository/entity-deletion';
import { createListRelationshipsHandler } from '../../src/relationships/api/list-relationships';
import { createReadRelationshipHandler } from '../../src/relationships/api/read-relationship';
import { createUpdateRelationshipHandler } from '../../src/relationships/api/update-relationship';
import {
   relationshipSchema,
   relationshipsPageSchema,
} from '../../src/relationships/contracts/relationship';
import { createRelationship } from '../../src/relationships/repository/create-relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/shared/linkable-type';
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

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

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

const READ_RELATIONSHIP = withApiGuard(
   createReadRelationshipHandler(LINKABLE_TYPES),
);
const PATCH_RELATIONSHIP = withApiGuard(
   createUpdateRelationshipHandler(LINKABLE_TYPES),
   { lockUser: true },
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

/** A note of the owner that cites words of one of their tasks */
async function citeTaskWords() {
   const noteId = randomUUID();
   const taskId = await newTask(owner);
   const linkId = randomUUID();
   await withRLS(owner, async (tx) => {
      const actor = { kind: 'human', id: owner } as const;
      await registerEntity(tx, {
         id: noteId,
         provider: NOTES,
         type: 'note',
         displayName: 'My note',
         actor,
      });
      await createRelationship(tx, {
         id: linkId,
         fromId: noteId,
         toId: taskId,
         type: 'cites',
         anchoredText: 'secret words',
         holder: 'attached',
         actor,
         linkableTypes: LINKABLE_TYPES,
         enabledFeatures: [NOTES, TASKS],
      });
   });

   return { noteId, taskId, linkId };
}

async function listLinks(noteId: string) {
   const response = await LIST_RELATIONSHIPS(
      new Request(`${urlOf(noteId)}/relationships`),
      contextOf(noteId),
   );
   expect(response.status).toBe(200);

   return relationshipsPageSchema.parse(await response.json()).relationships;
}

const relationshipUrlOf = (id: string) =>
   `http://localhost/api/synergy/relationships/${id}`;

async function readLink(id: string) {
   const response = await READ_RELATIONSHIP(
      new Request(relationshipUrlOf(id)),
      contextOf(id),
   );
   expect(response.status).toBe(200);

   return relationshipSchema.parse(await response.json());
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
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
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

describe('a link into a module that is off', () => {
   it('shows the name of its target but not its words, until the module is on', async () => {
      signInAs(owner);
      const { noteId, linkId } = await citeTaskWords();
      await turnTasksOff(owner);

      const [locked] = await listLinks(noteId);

      expect(locked).toMatchObject({
         id: linkId,
         relatedEntity: { displayName: 'Secret task', availability: 'locked' },
      });
      expect(locked).not.toHaveProperty('anchoredText');
      expect(await readLink(linkId)).not.toHaveProperty('anchoredText');

      await turnTasksOn(owner);
      expect((await listLinks(noteId))[0]?.anchoredText).toBe('secret words');
      expect(await readLink(linkId)).toMatchObject({
         anchoredText: 'secret words',
      });
   });

   it('can still be unlinked, and the answer leaves the words out', async () => {
      signInAs(owner);
      const { noteId, linkId } = await citeTaskWords();
      await turnTasksOff(owner);

      const response = await PATCH_RELATIONSHIP(
         new Request(relationshipUrlOf(linkId), {
            method: 'PATCH',
            body: JSON.stringify({ attached: false }),
         }),
         contextOf(linkId),
      );

      expect(response.status).toBe(200);
      expect(
         relationshipSchema.parse(await response.json()),
      ).not.toHaveProperty('anchoredText');
      expect(await listLinks(noteId)).toEqual([]);
   });

   it('goes with its note, which can still be deleted', async () => {
      const { noteId, linkId } = await citeTaskWords();
      await turnTasksOff(owner);

      await withRLS(owner, (tx) =>
         deleteEntity(tx, {
            id: noteId,
            provider: NOTES,
            type: 'note',
            actor: { kind: 'human', id: owner },
         }),
      );

      const [link] = await testAdminDb`
         SELECT reason FROM relationships
         WHERE id = ${linkId} AND deleted_at IS NOT NULL
      `;
      expect(link?.reason).toBe('entity_deleted');
   });

   it('keeps the words of a deleted target that the caller may open', async () => {
      signInAs(owner);
      const { taskId, linkId } = await citeTaskWords();
      await turnTasksOn(owner);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${taskId}`;

      expect(await readLink(linkId)).toMatchObject({
         anchoredText: 'secret words',
      });
   });
});

describe('an entity whose type nobody registers any more', () => {
   // The same handlers after a release that no longer registers tasks
   const WITHOUT_TASKS: LinkableTypes = new Map(
      [...LINKABLE_TYPES].filter(([, { provider }]) => provider !== TASKS),
   );

   it('answers 404 when opened, and its links still list as unknown without its words', async () => {
      signInAs(owner);
      const { noteId, taskId, linkId } = await citeTaskWords();
      await turnTasksOn(owner);

      const opened = await withApiGuard(createReadEntityHandler(WITHOUT_TASKS))(
         new Request(urlOf(taskId)),
         contextOf(taskId),
      );
      expect(opened.status).toBe(404);

      const listed = await withApiGuard(
         createListRelationshipsHandler(WITHOUT_TASKS),
      )(new Request(`${urlOf(noteId)}/relationships`), contextOf(noteId));
      expect(listed.status).toBe(200);
      const [item] = relationshipsPageSchema.parse(
         await listed.json(),
      ).relationships;
      expect(item).toMatchObject({
         id: linkId,
         relatedEntity: { availability: 'unknown' },
      });
      expect(item).not.toHaveProperty('anchoredText');
      expect(item).not.toHaveProperty('mark');
      expect(item).not.toHaveProperty('attention');
   });
});
