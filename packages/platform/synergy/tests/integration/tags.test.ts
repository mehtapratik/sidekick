import { randomUUID } from 'node:crypto';

import {
   afterAll,
   beforeAll,
   beforeEach,
   describe,
   expect,
   it,
   vi,
} from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { createChangeEntityStatusHandler } from '../../src/entities/api/change-entity-status';
import { createReadEntityHandler } from '../../src/entities/api/read-entity';
import { entityReadSchema } from '../../src/entities/contracts/entity';
import { registerEntity } from '../../src/entities/repository/entities';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/shared/linkable-type';
import { createApplyTagHandler } from '../../src/tags/api/apply-tag';
import { listTagsHandler } from '../../src/tags/api/list-tags';
import { createRemoveTagHandler } from '../../src/tags/api/remove-tag';
import { renameTagHandler } from '../../src/tags/api/rename-tag';
import {
   tagSchema,
   tagsPageSchema,
   type Tag,
   type TagsPage,
} from '../../src/tags/contracts/tag';
import { signInAs } from '../helpers';

// The real guard, handlers and database; only the Supabase session is faked
// (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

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
const POST_TAG = withApiGuard(createApplyTagHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const DELETE_TAG = withApiGuard(createRemoveTagHandler(LINKABLE_TYPES), {
   lockUser: true,
});

const GET_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const PATCH_STATUS = withApiGuard(
   createChangeEntityStatusHandler(LINKABLE_TYPES),
   { lockUser: true },
);
const GET_TAGS = withApiGuard(listTagsHandler);
const PATCH_TAG = withApiGuard(renameTagHandler, { lockUser: true });

// A new owner for each test, so no test sees another one's tags
let owner: string;

const urlOf = (entityId: string) =>
   `http://localhost/api/synergy/entities/${entityId}/tags`;

function postTag(entityId: string, name: string): Promise<Response> {
   return POST_TAG(
      new Request(urlOf(entityId), {
         method: 'POST',
         body: JSON.stringify({ name }),
      }),
      { params: Promise.resolve({ id: entityId }) },
   );
}

function deleteTag(entityId: string, tagId: string): Promise<Response> {
   return DELETE_TAG(
      new Request(`${urlOf(entityId)}/${tagId}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: entityId, tagId }) },
   );
}

async function addTag(entityId: string, name: string): Promise<Tag> {
   const response = await postTag(entityId, name);
   expect(response.status).toBe(201);

   return tagSchema.parse(await response.json());
}

function getEntity(id: string, etag?: string): Promise<Response> {
   return GET_ENTITY(
      new Request(`http://localhost/api/synergy/entities/${id}`, {
         headers: etag === undefined ? {} : { 'If-None-Match': etag },
      }),
      { params: Promise.resolve({ id }) },
   );
}

function getTags(cursor?: string): Promise<Response> {
   const query =
      cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`;
   return GET_TAGS(new Request(`http://localhost/api/synergy/tags${query}`), {
      params: Promise.resolve({}),
   });
}

function patchTag(id: string, name: string): Promise<Response> {
   return PATCH_TAG(
      new Request(`http://localhost/api/synergy/tags/${id}`, {
         method: 'PATCH',
         body: JSON.stringify({ name }),
      }),
      { params: Promise.resolve({ id }) },
   );
}

async function readTagsPage(cursor?: string): Promise<TagsPage> {
   const response = await getTags(cursor);
   expect(response.status).toBe(200);

   return tagsPageSchema.parse(await response.json());
}

async function createEntity(
   user: string,
   provider: string,
   type: string,
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'Tagged entity',
         actor: { kind: 'human', id: user },
      }),
   );

   return id;
}

const createNote = (user = owner) => createEntity(user, NOTES, 'note');
const createTask = (user = owner) => createEntity(user, TASKS, 'task');

async function createUser(id: string): Promise<void> {
   await testAuthDb`
      INSERT INTO auth.users (id, email) VALUES (${id}, ${`${id}@example.com`})
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${id}, ${NOTES}), (${id}, ${TASKS})
   `;
}

async function turnTasksOff(): Promise<void> {
   await testAdminDb`
      DELETE FROM user_feature_entitlements
      WHERE user_id = ${owner} AND feature_key = ${TASKS}
   `;
}

async function turnTasksOn(): Promise<void> {
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${TASKS})
   `;
}

/** The owner's tags, tombstones included, by name */
async function storedTags() {
   return testAdminDb<{ id: string; name: string; deleted: boolean }[]>`
      SELECT id, name, deleted_at IS NOT NULL AS deleted
      FROM tags WHERE user_id = ${owner} ORDER BY name
   `;
}

/** Whether each application of the entity's tags is a tombstone, oldest first */
async function storedApplications(entityId: string): Promise<boolean[]> {
   const rows = await testAdminDb<{ deleted: boolean }[]>`
      SELECT deleted_at IS NOT NULL AS deleted
      FROM tag_applications WHERE entity_id = ${entityId} ORDER BY created_at
   `;
   return rows.map(({ deleted }) => deleted);
}

/** The tag events of an entity, in order */
async function tagEvents(entityId: string) {
   const rows = await testAdminDb`
      SELECT kind, payload, actor_kind AS "actorKind", actor_id AS "actorId"
      FROM outbox
      WHERE subject_id = ${entityId} AND kind IN ('entity.tagged', 'entity.untagged')
      ORDER BY id
   `;
   return rows.map((row) => ({ ...row }));
}

/** An entity's times and counters, as stored */
async function storedEntity(id: string) {
   const [row] = await testAdminDb`
      SELECT updated_at::text AS "updatedAt", edited_at::text AS "editedAt",
         version, revision, content_seq AS "contentSeq"
      FROM entity_index WHERE id = ${id}
   `;
   if (!row) {
      throw new Error(`No entity ${id}`);
   }
   const { updatedAt, ...content } = row;
   return { updatedAt, content };
}

beforeAll(async () => {
   await createUser(stranger);
});

beforeEach(async () => {
   owner = randomUUID();
   await createUser(owner);
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('POST /api/synergy/entities/:id/tags', () => {
   it('creates a tag that the user does not have, and puts it on the entity', async () => {
      const noteId = await createNote();

      const tag = await addTag(noteId, 'deep-work');

      expect(tag.name).toBe('deep-work');
      expect(await storedTags()).toEqual([
         { id: tag.id, name: 'deep-work', deleted: false },
      ]);
      expect(await tagEvents(noteId)).toEqual([
         {
            kind: 'entity.tagged',
            payload: { tagId: tag.id },
            actorKind: 'human',
            actorId: owner,
         },
      ]);
   });

   it('uses the same tag for the same name on another entity', async () => {
      const onNote = await addTag(await createNote(), 'deep-work');
      const onTask = await addTag(await createTask(), 'Deep-Work');

      expect(onTask).toEqual(onNote);
      expect(await storedTags()).toHaveLength(1);
   });

   it('permits two values of one key on one entity', async () => {
      const noteId = await createNote();

      await addTag(noteId, 'area:health');
      await addTag(noteId, 'area:money');

      expect(await storedApplications(noteId)).toEqual([false, false]);
   });

   it('gives the same answer for a repeat, and writes nothing', async () => {
      const noteId = await createNote();
      const first = await addTag(noteId, 'ml');
      const before = await storedEntity(noteId);

      expect(await addTag(noteId, 'ml')).toEqual(first);

      expect(await storedApplications(noteId)).toEqual([false]);
      expect(await tagEvents(noteId)).toHaveLength(1);
      expect(await storedEntity(noteId)).toEqual(before);
   });

   it.each([
      'deep work',
      'a:b:c',
      'area:',
      '-draft',
      'deep--work',
      'a'.repeat(65),
   ])('refuses the name %s and writes nothing', async (name) => {
      const noteId = await createNote();

      const response = await postTag(noteId, name);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['name'] }],
      });
      expect(await storedTags()).toEqual([]);
   });

   it('is backed by a CHECK that refuses a bad name from any writer', async () => {
      await expect(
         testAdminDb`
            INSERT INTO tags (user_id, name, actor_kind)
            VALUES (${owner}, 'Deep-Work', 'system')
         `,
      ).rejects.toThrow('tags_name_check');
   });

   it('lets two users have a tag with the same name', async () => {
      const mine = await addTag(await createNote(), 'deep-work');

      signInAs(stranger);
      const theirs = await addTag(await createNote(stranger), 'deep-work');

      expect(theirs.id).not.toBe(mine.id);
   });
});

describe('DELETE /api/synergy/entities/:id/tags/:tagId', () => {
   it('takes the tag off, and answers 200 to a repeat that writes nothing', async () => {
      const noteId = await createNote();
      const tag = await addTag(noteId, 'ml');

      expect((await deleteTag(noteId, tag.id)).status).toBe(200);
      const before = await storedEntity(noteId);
      expect((await deleteTag(noteId, tag.id)).status).toBe(200);

      expect(await storedApplications(noteId)).toEqual([true]);
      expect(await tagEvents(noteId)).toMatchObject([
         { kind: 'entity.tagged' },
         {
            kind: 'entity.untagged',
            payload: { tagId: tag.id },
            actorId: owner,
         },
      ]);
      expect(await storedEntity(noteId)).toEqual(before);
   });

   it('leaves one tombstone and one live row when the tag is added again', async () => {
      const noteId = await createNote();
      const tag = await addTag(noteId, 'ml');
      await deleteTag(noteId, tag.id);

      expect(await addTag(noteId, 'ml')).toEqual(tag);

      expect(await storedApplications(noteId)).toEqual([true, false]);
   });

   it('takes the tag off this entity only', async () => {
      const noteId = await createNote();
      const taskId = await createTask();
      const tag = await addTag(noteId, 'ml');
      await addTag(taskId, 'ml');

      await deleteTag(noteId, tag.id);

      expect(await storedApplications(taskId)).toEqual([false]);
   });

   it("answers 404 for another user's tag, a missing one and a malformed id", async () => {
      const noteId = await createNote();
      signInAs(stranger);
      const foreign = await addTag(await createNote(stranger), 'ml');
      signInAs(owner);

      for (const tagId of [foreign.id, randomUUID(), 'not-an-id']) {
         const response = await deleteTag(noteId, tagId);
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });
});

describe('the tagged entity', () => {
   it('moves updated_at, and never edited_at or a counter', async () => {
      const noteId = await createNote();
      const created = await storedEntity(noteId);

      const tag = await addTag(noteId, 'ml');
      const tagged = await storedEntity(noteId);
      await deleteTag(noteId, tag.id);
      const untagged = await storedEntity(noteId);

      expect(tagged.updatedAt).not.toBe(created.updatedAt);
      expect(untagged.updatedAt).not.toBe(tagged.updatedAt);
      expect(tagged.content).toEqual(created.content);
      expect(untagged.content).toEqual(created.content);
   });

   it("answers 404 when it is another user's, missing or deleted", async () => {
      const deleted = await createNote();
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${deleted}`;

      for (const id of [
         await createNote(stranger),
         randomUUID(),
         'not-an-id',
         deleted,
      ]) {
         expect((await postTag(id, 'ml')).status).toBe(404);
         expect((await deleteTag(id, randomUUID())).status).toBe(404);
      }
      expect(await storedTags()).toEqual([]);
   });

   it('answers 403 locked while its module is off, and writes nothing', async () => {
      const taskId = await createTask();
      const tag = await addTag(taskId, 'ml');
      await turnTasksOff();

      for (const response of [
         await postTag(taskId, 'new-tag'),
         await deleteTag(taskId, tag.id),
      ]) {
         expect(response.status).toBe(403);
         expect(await response.json()).toEqual({ code: 'locked' });
      }
      expect(await storedTags()).toHaveLength(1);
      expect(await storedApplications(taskId)).toEqual([false]);

      await turnTasksOn();
      expect((await postTag(taskId, 'new-tag')).status).toBe(201);
      expect((await deleteTag(taskId, tag.id)).status).toBe(200);
   });
});

describe('the tags in GET /api/synergy/entities/:id', () => {
   it('are sorted by name, and empty for an entity with none', async () => {
      const noteId = await createNote();
      expect(await (await getEntity(noteId)).json()).toMatchObject({
         tags: [],
      });

      const zebra = await addTag(noteId, 'zebra');
      const ml = await addTag(noteId, 'ml');
      const area = await addTag(noteId, 'area:health');
      const removed = await addTag(noteId, 'dep-work');
      await deleteTag(noteId, removed.id);

      const entity = entityReadSchema.parse(
         await (await getEntity(noteId)).json(),
      );
      expect(entity.tags).toEqual([area, ml, zebra]);
   });

   it('give a new ETag when one is added or removed', async () => {
      const noteId = await createNote();
      const readETag = async () =>
         (await getEntity(noteId)).headers.get('etag') ?? '';

      const untagged = await readETag();
      const tag = await addTag(noteId, 'ml');
      expect((await getEntity(noteId, untagged)).status).toBe(200);

      const tagged = await readETag();
      expect((await getEntity(noteId, tagged)).status).toBe(304);

      await deleteTag(noteId, tag.id);
      expect((await getEntity(noteId, tagged)).status).toBe(200);
   });

   it('are in the answer to a status change too', async () => {
      const noteId = await createNote();
      const tag = await addTag(noteId, 'ml');

      const response = await PATCH_STATUS(
         new Request(`http://localhost/api/synergy/entities/${noteId}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'deprecated' }),
         }),
         { params: Promise.resolve({ id: noteId }) },
      );

      expect(entityReadSchema.parse(await response.json()).tags).toEqual([tag]);
   });
});

describe('GET /api/synergy/tags', () => {
   it('lists each tag in use once, sorted by name', async () => {
      const noteId = await createNote();
      const zebra = await addTag(noteId, 'zebra');
      const ml = await addTag(noteId, 'ml');
      await addTag(await createTask(), 'ml');

      expect(await readTagsPage()).toEqual({
         tags: [ml, zebra],
         nextCursor: null,
      });
   });

   it('leaves out a tag that is on no entity, or only on a deleted one', async () => {
      const noteId = await createNote();
      const wrong = await addTag(noteId, 'dep-work');
      await deleteTag(noteId, wrong.id);
      await addTag(noteId, 'only-here');
      const kept = await addTag(await createTask(), 'kept');
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${noteId}`;

      expect((await readTagsPage()).tags).toEqual([kept]);
   });

   it("leaves out another user's tags", async () => {
      await addTag(await createNote(), 'mine');

      signInAs(stranger);
      const { tags } = await readTagsPage();

      expect(tags.map(({ name }) => name)).not.toContain('mine');
   });

   it('still lists a tag that is only on an entity of a module that is off', async () => {
      const tag = await addTag(await createTask(), 'area:health');
      await turnTasksOff();

      expect((await readTagsPage()).tags).toEqual([tag]);
   });

   it('gives 100 tags a page, and starts the next page after the last one', async () => {
      const noteId = await createNote();
      await testAdminDb`
         WITH added AS (
            INSERT INTO tags (user_id, name, actor_kind)
            SELECT ${owner}, 'tag-' || lpad(n::text, 3, '0'), 'system'
            FROM generate_series(1, 101) AS n
            RETURNING id
         )
         INSERT INTO tag_applications (user_id, entity_id, tag_id, actor_kind)
         SELECT ${owner}, ${noteId}, id, 'system' FROM added
      `;

      const first = await readTagsPage();
      const second = await readTagsPage(first.nextCursor ?? undefined);

      expect(first.tags).toHaveLength(100);
      expect(first.tags.at(-1)?.name).toBe('tag-100');
      expect(second.tags.map(({ name }) => name)).toEqual(['tag-101']);
      expect(second.nextCursor).toBeNull();
   });

   it('answers 400 for a cursor it did not make', async () => {
      const response = await getTags('not-a-cursor');

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ code: 'invalid_cursor' });
   });
});

describe('PATCH /api/synergy/tags/:id', () => {
   async function readTags(entityId: string): Promise<Tag[]> {
      return entityReadSchema.parse(await (await getEntity(entityId)).json())
         .tags;
   }

   async function countRenames(tagId: string): Promise<number> {
      const rows = await testAdminDb`
         SELECT id FROM outbox
         WHERE subject_id = ${tagId} AND kind = 'tag.renamed'
            AND payload = '{}'::jsonb AND actor_id = ${owner}
      `;
      return rows.length;
   }

   it('shows the new name on every entity, with a new ETag, and does not touch them', async () => {
      const noteId = await createNote();
      const taskId = await createTask();
      const tag = await addTag(noteId, 'ml');
      await addTag(taskId, 'ml');
      const before = await storedEntity(noteId);
      const etag = (await getEntity(noteId)).headers.get('etag') ?? '';

      const response = await patchTag(tag.id, 'Machine-Learning');

      const renamed = { id: tag.id, name: 'machine-learning' };
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(renamed);
      expect(await readTags(noteId)).toEqual([renamed]);
      expect(await readTags(taskId)).toEqual([renamed]);
      expect((await getEntity(noteId, etag)).status).toBe(200);
      expect(await storedEntity(noteId)).toEqual(before);
      expect(await countRenames(tag.id)).toBe(1);
   });

   it('answers 200 to the name it already has, and writes nothing', async () => {
      const tag = await addTag(await createNote(), 'ml');
      await patchTag(tag.id, 'ai');

      const repeat = await patchTag(tag.id, 'ai');

      expect(repeat.status).toBe(200);
      expect(await repeat.json()).toEqual({ id: tag.id, name: 'ai' });
      expect(await countRenames(tag.id)).toBe(1);
   });

   it('refuses a name that another tag in use has, and changes nothing', async () => {
      const noteId = await createNote();
      const ml = await addTag(noteId, 'ml');
      const ai = await addTag(await createTask(), 'ai');

      const response = await patchTag(ml.id, 'ai');

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'tag_name_in_use' });
      expect(await storedTags()).toEqual([
         { ...ai, deleted: false },
         { ...ml, deleted: false },
      ]);
      expect(await countRenames(ml.id)).toBe(0);
   });

   it('takes the name of a tag that is on no live entity, which becomes a tombstone', async () => {
      const noteId = await createNote();
      const unused = await addTag(noteId, 'ml');
      await deleteTag(noteId, unused.id);
      const tag = await addTag(noteId, 'machine-learning');

      expect((await patchTag(tag.id, 'ml')).status).toBe(200);

      expect(await readTags(noteId)).toEqual([{ id: tag.id, name: 'ml' }]);
      expect(await storedTags()).toEqual(
         expect.arrayContaining([
            { ...unused, deleted: true },
            { id: tag.id, name: 'ml', deleted: false },
         ]),
      );
      // A repeated remove of the tombstone, and a rename of it
      expect((await deleteTag(noteId, unused.id)).status).toBe(200);
      expect((await patchTag(unused.id, 'other')).status).toBe(404);
   });

   it('takes the name of a tag that is only on a deleted entity', async () => {
      const deleted = await createNote();
      await addTag(deleted, 'ml');
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${deleted}`;
      const tag = await addTag(await createNote(), 'machine-learning');

      expect((await patchTag(tag.id, 'ml')).status).toBe(200);
   });

   it('refuses a malformed name', async () => {
      const tag = await addTag(await createNote(), 'ml');

      const response = await patchTag(tag.id, 'deep work');

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
      });
   });

   it("answers 404 for another user's tag, a missing one and a malformed id", async () => {
      signInAs(stranger);
      const foreign = await addTag(await createNote(stranger), 'foreign');
      signInAs(owner);

      for (const id of [foreign.id, randomUUID(), 'not-an-id']) {
         const response = await patchTag(id, 'mine');
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });
});
