import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import {
   deleteBlockedBodySchema,
   relationshipsPageSchema,
} from '@sidekick/synergy/contracts';
import {
   buildLinkableTypeKey,
   createCreateRelationshipHandler,
   createListRelationshipsHandler,
   createReadEntityHandler,
   deleteRelationshipHandler,
   registerEntity,
   type LinkableTypes,
} from '@sidekick/synergy/server';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { FEATURE_KEY } from '../../src';
import {
   createCreateNoteHandler,
   createSaveNoteHandler,
   deleteNoteHandler,
   LINKABLE_TYPES,
} from '../../src/server';
import { signInAs } from '../helpers';

// A delete is refused while a live reference points at the note, and takes the
// note's own links with it (lesson 11). Every call goes through the real guard,
// handlers and database; only the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const stranger = randomUUID();

// What the features registry builds for the app, from this package's own
// types: the notes package may not import the registry
const LINKABLE: LinkableTypes = new Map(
   LINKABLE_TYPES.map((linkable) => [
      buildLinkableTypeKey(linkable.provider, linkable.type),
      linkable,
   ]),
);

// The same guard options as apps/app's route files
const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
   feature: FEATURE_KEY,
   lockUser: true,
});
const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
   feature: FEATURE_KEY,
   lockUser: true,
});
const DELETE_NOTE = withApiGuard(deleteNoteHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
const LIST_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE),
);
const POST_RELATIONSHIP = withApiGuard(
   createCreateRelationshipHandler(LINKABLE),
   { lockUser: true },
);
const DELETE_RELATIONSHIP = withApiGuard(deleteRelationshipHandler, {
   lockUser: true,
});

const EMPTY_BODY = { type: 'doc', content: [{ type: 'paragraph' }] };

const contextOf = (id: string) => ({ params: Promise.resolve({ id }) });

async function createNote(title = 'A note'): Promise<string> {
   const id = randomUUID();
   const response = await POST_NOTE(
      new Request('http://localhost/api/sandbox/notes', {
         method: 'POST',
         body: JSON.stringify({ id, title, body: EMPTY_BODY }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return id;
}

function remove(id: string): Promise<Response> {
   return DELETE_NOTE(
      new Request(`http://localhost/api/sandbox/notes/${id}`, {
         method: 'DELETE',
      }),
      contextOf(id),
   );
}

function postRelationship(body: object): Promise<Response> {
   return POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function link(
   fromId: string,
   toId: string,
   type?: string,
): Promise<string> {
   const id = randomUUID();
   const response = await postRelationship({ id, fromId, toId, type });
   expect(response.status).toBe(201);

   return id;
}

async function expectBlockedBy(id: string, referencedBy: number) {
   const response = await remove(id);
   expect(response.status).toBe(409);
   expect(deleteBlockedBodySchema.parse(await response.json())).toEqual({
      code: 'delete_blocked',
      referencedBy,
   });
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function isDeleted(id: string) {
   const [row] = await testAdminDb`
      SELECT
         entity.deleted_at IS NOT NULL AS entity,
         note.deleted_at IS NOT NULL AS note
      FROM entity_index entity JOIN sandbox_notes note ON note.id = entity.id
      WHERE entity.id = ${id}
   `;

   return row;
}

async function storedRelationships(...ids: string[]) {
   return testAdminDb`
      SELECT id, deleted_at IS NOT NULL AS deleted, deletion_batch_id, reason
      FROM relationships
      WHERE id = ANY(${ids}::uuid[])
   `;
}

async function eventsAbout(...subjectIds: string[]) {
   const rows = await testAdminDb`
      SELECT kind FROM outbox
      WHERE subject_id = ANY(${subjectIds}::uuid[])
      ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'delete-owner@example.com'),
         (${stranger}, 'delete-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${FEATURE_KEY}), (${stranger}, ${FEATURE_KEY})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('DELETE /api/sandbox/notes/:id', () => {
   it('deletes the note and its entity, and then neither can be read, saved or linked', async () => {
      signInAs(owner);
      const id = await createNote();
      const other = await createNote();

      const response = await remove(id);

      expect(response.status).toBe(200);
      expect(await isDeleted(id)).toEqual({ entity: true, note: true });
      expect(await eventsAbout(id)).toEqual([
         'entity.created',
         'entity.deleted',
      ]);

      const read = await READ_ENTITY(
         new Request(`http://localhost/api/synergy/entities/${id}`),
         contextOf(id),
      );
      const saved = await PUT_NOTE(
         new Request(`http://localhost/api/sandbox/notes/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
               title: 'Back',
               body: EMPTY_BODY,
               baselineContentSeq: 0,
            }),
         }),
         contextOf(id),
      );
      const linked = await postRelationship({
         id: randomUUID(),
         fromId: other,
         toId: id,
      });
      expect([read.status, saved.status, linked.status]).toEqual([
         404, 404, 404,
      ]);
   });

   it('answers a repeated delete with 200 and writes nothing more', async () => {
      signInAs(owner);
      const id = await createNote();
      await remove(id);
      const events = await eventsAbout(id);

      expect((await remove(id)).status).toBe(200);

      expect(await eventsAbout(id)).toEqual(events);
   });

   it('is refused while a note cites it, writes nothing, and works once that note is gone', async () => {
      signInAs(owner);
      const cited = await createNote();
      const source = await createNote();
      const linkId = await link(source, cited, 'cites');

      await expectBlockedBy(cited, 1);
      expect(await isDeleted(cited)).toEqual({ entity: false, note: false });
      expect(await eventsAbout(cited, linkId)).toEqual([
         'entity.created',
         'relationship.created',
      ]);

      // The source's own reference does not block the source
      expect((await remove(source)).status).toBe(200);
      expect((await remove(cited)).status).toBe(200);
   });

   it('counts a source with two references once, and works after both are unlinked', async () => {
      signInAs(owner);
      const cited = await createNote();
      const source = await createNote();
      const links = [
         await link(source, cited, 'cites'),
         await link(source, cited, 'derived-from'),
      ];
      await link(await createNote(), cited, 'cites');

      await expectBlockedBy(cited, 2);

      for (const id of links) {
         await DELETE_RELATIONSHIP(
            new Request(`http://localhost/api/synergy/relationships/${id}`, {
               method: 'DELETE',
            }),
            contextOf(id),
         );
      }
      await expectBlockedBy(cited, 1);
   });

   it.each(['untyped', 'related-to', 'violates'])(
      'is not blocked by %s, whose source still shows the name as deleted',
      async (type) => {
         signInAs(owner);
         const target = await createNote('Fix sink');
         const source = await createNote();
         const linkId = await link(source, target, type);

         expect((await remove(target)).status).toBe(200);

         const response = await LIST_RELATIONSHIPS(
            new Request(
               `http://localhost/api/synergy/entities/${source}/relationships`,
            ),
            contextOf(source),
         );
         const { relationships } = relationshipsPageSchema.parse(
            await response.json(),
         );
         expect(relationships).toEqual([
            expect.objectContaining({
               id: linkId,
               relatedEntity: expect.objectContaining({
                  displayName: 'Fix sink',
                  availability: 'deleted',
               }),
            }),
         ]);
      },
   );

   it('is blocked by exception-to', async () => {
      signInAs(owner);
      const rule = await createNote();
      await link(await createNote(), rule, 'exception-to');

      await expectBlockedBy(rule, 1);
   });

   it('takes its links, a list and the members with it, in one batch', async () => {
      signInAs(owner);
      const source = await createNote();
      const target = await createNote();
      const solo = await link(source, target, 'cites');
      const [list, member] = [randomUUID(), randomUUID()];
      const listed = await postRelationship({
         role: 'list',
         id: list,
         fromId: source,
         type: 'cites',
         members: [{ id: member, toId: target }],
      });
      expect(listed.status).toBe(201);
      const incoming = await link(target, source, 'related-to');

      expect((await remove(source)).status).toBe(200);

      const removed = await storedRelationships(solo, list, member);
      expect(removed).toHaveLength(3);
      for (const row of removed) {
         expect(row).toMatchObject({ deleted: true, reason: 'entity_deleted' });
      }
      expect(new Set(removed.map((row) => row.deletion_batch_id))).toEqual(
         new Set([expect.any(String)]),
      );
      expect(
         (await eventsAbout(solo, list, member)).filter(
            (kind) => kind === 'relationship.deleted',
         ),
      ).toHaveLength(3);
      // A link into the deleted note is its source's, and stays
      expect((await storedRelationships(incoming))[0]?.deleted).toBe(false);
   });

   it('keeps the status of a superseded note', async () => {
      signInAs(owner);
      const old = await createNote();
      const created = await postRelationship({
         id: randomUUID(),
         fromId: old,
         toId: await createNote(),
         type: 'superseded-by',
         confirm: true,
      });
      expect(created.status).toBe(201);

      expect((await remove(old)).status).toBe(200);

      const [row] = await testAdminDb`
         SELECT status FROM entity_index WHERE id = ${old}
      `;
      expect(row?.status).toBe('superseded');
   });

   it("answers 404 for a task's id, another user's note, a missing one and an id that is no uuid", async () => {
      signInAs(stranger);
      const foreign = await createNote();
      signInAs(owner);
      const task = randomUUID();
      await withRLS(owner, (tx) =>
         registerEntity(tx, {
            id: task,
            provider: 'sandbox-tasks',
            type: 'task',
            displayName: 'A task',
            actor: { kind: 'human', id: owner },
         }),
      );

      for (const id of [task, foreign, randomUUID(), 'not-a-uuid']) {
         const response = await remove(id);
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }

      const live = await testAdminDb`
         SELECT id FROM entity_index
         WHERE id = ANY(${[task, foreign]}::uuid[]) AND deleted_at IS NULL
      `;
      expect(live).toHaveLength(2);
   });

   it('answers 403 from the guard once the module is off, and so does a save', async () => {
      const revoked = randomUUID();
      await testAuthDb`
         INSERT INTO auth.users (id, email)
         VALUES (${revoked}, 'delete-revoked@example.com')
      `;
      await testAdminDb`
         INSERT INTO user_feature_entitlements (user_id, feature_key)
         VALUES (${revoked}, ${FEATURE_KEY})
      `;
      signInAs(revoked);
      const id = await createNote();
      await testAdminDb`
         DELETE FROM user_feature_entitlements WHERE user_id = ${revoked}
      `;

      const saved = await PUT_NOTE(
         new Request(`http://localhost/api/sandbox/notes/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
               title: 'Off',
               body: EMPTY_BODY,
               baselineContentSeq: 0,
            }),
         }),
         contextOf(id),
      );
      expect(saved.status).toBe(403);
      expect((await remove(id)).status).toBe(403);
      expect(await isDeleted(id)).toEqual({ entity: false, note: false });
   });
});
