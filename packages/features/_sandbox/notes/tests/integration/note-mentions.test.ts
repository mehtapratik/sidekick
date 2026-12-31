import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { TIPTAP_MARK_TYPE_FOR_RELATIONSHIP } from '@sidekick/synergy/contracts';
import {
   createRelationshipEndpoint,
   updateRelationshipEndpoint,
} from '@sidekick/synergy/server';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { FEATURE_KEY } from '../../src';
import { noteSchema } from '../../src/contracts';
import { createNoteEndpoint, saveNoteEndpoint } from '../../src/server';
import { signInAs, withSynergyContext } from '../helpers';

// A note's save reports its marks, and Synergy keeps `mentioned` equal to the
// source's marks (lesson 9). Every call goes through the real guard,
// handlers and database; only the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const POST_NOTE = withApiGuard(withSynergyContext(createNoteEndpoint), {
   feature: FEATURE_KEY,
});
const PUT_NOTE = withApiGuard(withSynergyContext(saveNoteEndpoint), {
   feature: FEATURE_KEY,
});
const POST_RELATIONSHIP = withApiGuard(
   withSynergyContext(createRelationshipEndpoint),
);
const PATCH_RELATIONSHIP = withApiGuard(
   withSynergyContext(updateRelationshipEndpoint),
);

/** A note body with one marked word for each relationship id */
function markedBody(...relationshipIds: string[]) {
   return {
      type: 'doc',
      content: [
         {
            type: 'paragraph',
            content: [
               { type: 'text', text: 'Plain text. ' },
               ...relationshipIds.map((relationshipId) => ({
                  type: 'text',
                  text: 'linked',
                  marks: [
                     {
                        type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
                        attrs: { relationshipId },
                     },
                  ],
               })),
            ],
         },
      ],
   };
}

/** A note the test saves again and again: its id and its last contentSeq */
interface SavedNote {
   id: string;
   contentSeq: number;
}

async function createNoteWith(body: object = markedBody()): Promise<SavedNote> {
   const id = randomUUID();
   const response = await POST_NOTE(
      new Request('http://localhost/api/sandbox/notes', {
         method: 'POST',
         body: JSON.stringify({ id, title: 'A note', body }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return {
      id,
      contentSeq: noteSchema.parse(await response.json()).contentSeq,
   };
}

function putNote(
   note: SavedNote,
   body: object,
   baselineContentSeq: number,
   newMentionedRelationships: object[] = [],
) {
   return PUT_NOTE(
      new Request(`http://localhost/api/sandbox/notes/${note.id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title: 'A note',
            body,
            baselineContentSeq,
            newMentionedRelationships,
         }),
      }),
      { params: Promise.resolve({ id: note.id }) },
   );
}

/** Saves a note on its last baseline; on 200 the note moves to the new one */
async function save(
   note: SavedNote,
   body: object,
   newMentionedRelationships: object[] = [],
): Promise<Response> {
   const response = await putNote(
      note,
      body,
      note.contentSeq,
      newMentionedRelationships,
   );
   if (response.status === 200) {
      note.contentSeq = noteSchema.parse(
         await response.clone().json(),
      ).contentSeq;
   }

   return response;
}

async function link(
   fromId: string,
   toId: string,
   options: { type?: string; confirm?: boolean } = {},
): Promise<string> {
   const id = randomUUID();
   const response = await POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, fromId, toId, ...options }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return id;
}

async function linkList(fromId: string, toId: string) {
   const listId = randomUUID();
   const memberId = randomUUID();
   const response = await POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({
            role: 'list',
            id: listId,
            fromId,
            type: 'related-to',
            members: [{ id: memberId, toId }],
         }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return { listId, memberId };
}

async function setAttached(
   relationshipId: string,
   attached: boolean,
): Promise<void> {
   const response = await PATCH_RELATIONSHIP(
      new Request(
         `http://localhost/api/synergy/relationships/${relationshipId}`,
         { method: 'PATCH', body: JSON.stringify({ attached }) },
      ),
      { params: Promise.resolve({ id: relationshipId }) },
   );
   expect(response.status).toBe(200);
}

const detach = (relationshipId: string) => setAttached(relationshipId, false);
const attach = (relationshipId: string) => setAttached(relationshipId, true);

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedRelationship(id: string) {
   const [row] = await testAdminDb`
      SELECT
         attached,
         mentioned,
         deleted_at IS NOT NULL AS deleted,
         deletion_batch_id,
         updated_at
      FROM relationships
      WHERE id = ${id}
   `;

   return row;
}

async function entityStatus(entityId: string): Promise<string | undefined> {
   const [row] = await testAdminDb`
      SELECT status FROM entity_index WHERE id = ${entityId}
   `;

   return row?.status;
}

/** The note's body as the save stored it, marks included */
async function storedBody(noteId: string): Promise<object | undefined> {
   const [row] = await testAdminDb`
      SELECT body FROM sandbox_notes WHERE id = ${noteId}
   `;

   return row?.body;
}

async function relationshipEventKinds(
   relationshipId: string,
): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${relationshipId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

/** The events recorded about any of these subjects, in the order they were written */
async function eventsAbout(...subjectIds: string[]) {
   const rows = await testAdminDb`
      SELECT kind, subject_id FROM outbox
      WHERE subject_id = ANY(${subjectIds}::uuid[])
      ORDER BY id
   `;

   return rows.map((row) => ({ kind: row.kind, subjectId: row.subject_id }));
}

/** Every relationship between two entities, whichever is the source */
async function relationshipIdsBetween(
   entityId: string,
   otherEntityId: string,
): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT id FROM relationships
      WHERE (from_id = ${entityId} AND to_id = ${otherEntityId})
         OR (from_id = ${otherEntityId} AND to_id = ${entityId})
   `;

   return rows.map((row) => row.id);
}

async function errorCode(response: Response): Promise<string> {
   const body: { code: string } = await response.json();
   return body.code;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'mentions-owner@example.com'),
         (${stranger}, 'mentions-stranger@example.com')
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

describe('a note save reports its marks', () => {
   it('marks an attached link mentioned, and unmarks it when the mark goes', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);

      expect((await save(source, markedBody(linkId))).status).toBe(200);
      expect(await storedRelationship(linkId)).toMatchObject({
         attached: true,
         mentioned: true,
         deleted: false,
      });

      expect((await save(source, markedBody())).status).toBe(200);
      expect(await storedRelationship(linkId)).toMatchObject({
         attached: true,
         mentioned: false,
         deleted: false,
      });
      // A change of `mentioned` on a live link records nothing (decision 7)
      expect(await relationshipEventKinds(linkId)).toEqual([
         'relationship.created',
      ]);
   });

   it('tombstones a link only the mark held, when the mark goes', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);
      await save(source, markedBody(linkId));
      await detach(linkId);

      expect((await save(source, markedBody())).status).toBe(200);

      expect(await storedRelationship(linkId)).toMatchObject({
         attached: false,
         mentioned: false,
         deleted: true,
      });
      expect(await relationshipEventKinds(linkId)).toEqual([
         'relationship.created',
         'relationship.detached',
         'relationship.deleted',
      ]);
   });

   it('refuses a mark on a link it cannot see, an unknown id, or a link with no end at the note', async () => {
      signInAs(stranger);
      const strangersNote = await createNoteWith();
      const strangersLink = await link(
         strangersNote.id,
         (await createNoteWith()).id,
      );

      signInAs(owner);
      const note = await createNoteWith();
      const elsewhere = await link(
         (await createNoteWith()).id,
         (await createNoteWith()).id,
      );

      for (const relationshipId of [strangersLink, randomUUID(), elsewhere]) {
         const response = await save(note, markedBody(relationshipId));
         expect(response.status).toBe(422);
         expect(await errorCode(response)).toBe('mention_not_allowed');
      }
      expect(await storedBody(note.id)).toEqual(markedBody());
   });

   it('refuses a note created with a mark it may not have, and creates nothing', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await POST_NOTE(
         new Request('http://localhost/api/sandbox/notes', {
            method: 'POST',
            body: JSON.stringify({
               id,
               title: 'A note',
               body: markedBody(randomUUID()),
            }),
         }),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('mention_not_allowed');
      const notes =
         await testAdminDb`SELECT id FROM entity_index WHERE id = ${id}`;
      expect(notes).toHaveLength(0);
   });

   it('answers 400 for a mark whose id is not a uuid', async () => {
      signInAs(owner);
      const note = await createNoteWith();

      const response = await save(note, markedBody('not-a-uuid'));

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('validation_failed');
   });

   it('answers 400 for a mark with no id, and changes nothing', async () => {
      signInAs(owner);
      const note = await createNoteWith();

      const response = await save(note, {
         type: 'doc',
         content: [
            {
               type: 'paragraph',
               content: [
                  {
                     type: 'text',
                     text: 'linked',
                     marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP }],
                  },
               ],
            },
         ],
      });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('validation_failed');
      expect(await storedBody(note.id)).toEqual(markedBody());
   });

   it("refuses a source mark on its own list's member (D290)", async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const { memberId } = await linkList(
         source.id,
         (await createNoteWith()).id,
      );

      const response = await save(source, markedBody(memberId));

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('member_not_mentionable');
   });

   it("accepts a target mark on a member and leaves the member's flags alone", async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const { memberId } = await linkList(source.id, target.id);
      const before = await storedRelationship(memberId);

      expect((await save(target, markedBody(memberId))).status).toBe(200);

      expect(await storedBody(target.id)).toEqual(markedBody(memberId));
      // Only the source's marks write `mentioned` (D291)
      expect(await storedRelationship(memberId)).toEqual(before);
      expect(before).toMatchObject({ mentioned: false, deleted: false });
   });

   it("keeps the target's mark on a link its source no longer holds", async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);
      await save(source, markedBody(linkId));
      await detach(linkId);
      await save(target, markedBody(linkId));

      await save(source, markedBody());

      expect(await storedRelationship(linkId)).toMatchObject({ deleted: true });
      // The target still shows the mark, as "No longer linked" (decision 6)
      expect(await storedBody(target.id)).toEqual(markedBody(linkId));
      expect((await save(target, markedBody(linkId))).status).toBe(200);
      expect(await storedBody(target.id)).toEqual(markedBody(linkId));
   });

   it('tombstones everything one save lets go in one batch, a list with its members', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);
      const { listId, memberId } = await linkList(source.id, target.id);
      await save(source, markedBody(linkId, listId));
      await detach(linkId);
      await detach(listId);

      await save(source, markedBody());

      const removed = await Promise.all(
         [linkId, listId, memberId].map(storedRelationship),
      );
      expect(removed.map((row) => row?.deleted)).toEqual([true, true, true]);
      // One batch per save, so a restore brings back exactly what it removed (decision 8)
      const batchIds = new Set(removed.map((row) => row?.deletion_batch_id));
      expect([...batchIds]).toEqual([expect.any(String)]);
      expect(await relationshipEventKinds(memberId)).toEqual([
         'relationship.created',
         'relationship.deleted',
      ]);
   });

   it('marks the source active again when its last `superseded-by` goes with its mark', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const linkId = await link(source.id, (await createNoteWith()).id, {
         type: 'superseded-by',
         confirm: true,
      });
      await save(source, markedBody(linkId));
      await detach(linkId);
      expect(await entityStatus(source.id)).toBe('superseded');

      expect((await save(source, markedBody())).status).toBe(200);

      expect(await storedRelationship(linkId)).toMatchObject({ deleted: true });
      expect(await entityStatus(source.id)).toBe('active');
   });

   it('writes no relationship and no event when the same save comes twice', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const linkId = await link(source.id, (await createNoteWith()).id);
      await save(source, markedBody(linkId));
      const before = await storedRelationship(linkId);
      const eventsBefore = await relationshipEventKinds(linkId);

      expect((await save(source, markedBody(linkId))).status).toBe(200);

      expect(await storedRelationship(linkId)).toEqual(before);
      expect(await relationshipEventKinds(linkId)).toEqual(eventsBefore);
   });

   it('keeps a mark on a tombstone without bringing the link back', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const linkId = await link(source.id, (await createNoteWith()).id);
      await save(source, markedBody(linkId));
      await detach(linkId);
      await save(source, markedBody());
      const tombstone = await storedRelationship(linkId);

      // The author undoes the delete in the editor: the mark comes back
      expect((await save(source, markedBody(linkId))).status).toBe(200);

      expect(await storedRelationship(linkId)).toEqual(tombstone);
      expect(await storedBody(source.id)).toEqual(markedBody(linkId));
   });
});

describe('a note save creates the links it declares', () => {
   it('creates a link held only by its mark, and tombstones it when the mark goes', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const id = randomUUID();

      const created = await save(source, markedBody(id), [
         { id, toId: target.id, type: 'cites', label: 'why' },
      ]);

      expect(created.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         attached: false,
         mentioned: true,
         deleted: false,
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);

      expect((await save(source, markedBody())).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({ deleted: true });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.deleted',
      ]);
   });

   it('keeps one reference when both ends mention it, and closes no cycle', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const id = randomUUID();
      await save(source, markedBody(id), [
         { id, toId: target.id, type: 'cites' },
      ]);
      const before = await storedRelationship(id);

      expect((await save(target, markedBody(id))).status).toBe(200);

      expect(await relationshipIdsBetween(source.id, target.id)).toEqual([id]);
      expect(await storedBody(target.id)).toEqual(markedBody(id));

      // The target's mark is for display: dropping it does not touch the link
      expect((await save(target, markedBody())).status).toBe(200);
      expect(await storedBody(target.id)).toEqual(markedBody());
      expect(await storedRelationship(id)).toEqual(before);
      expect(before).toMatchObject({ mentioned: true, deleted: false });
   });

   it('records the save, the new link, then the removed link, when one save swaps them', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const oldId = randomUUID();
      const newId = randomUUID();
      await save(source, markedBody(oldId), [{ id: oldId, toId: target.id }]);
      const eventsBefore = await eventsAbout(source.id, oldId, newId);

      const response = await save(source, markedBody(newId), [
         { id: newId, toId: target.id },
      ]);

      expect(response.status).toBe(200);
      const events = await eventsAbout(source.id, oldId, newId);
      expect(events.slice(eventsBefore.length)).toEqual([
         { kind: 'entity.content_saved', subjectId: source.id },
         { kind: 'relationship.created', subjectId: newId },
         { kind: 'relationship.deleted', subjectId: oldId },
      ]);
   });

   it('writes no relationship and no event when the same link is declared again', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();
      const newLink = { id, toId: (await createNoteWith()).id };
      await save(source, markedBody(id), [newLink]);
      const before = await storedRelationship(id);

      expect((await save(source, markedBody(id), [newLink])).status).toBe(200);

      expect(await storedRelationship(id)).toEqual(before);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('creates one link when the same declaration is sent twice in one save', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();
      const newLink = { id, toId: (await createNoteWith()).id };

      const response = await save(source, markedBody(id), [newLink, newLink]);

      expect(response.status).toBe(200);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('accepts a repeated declaration of a link attached since', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();
      const newLink = { id, toId: (await createNoteWith()).id };
      await save(source, markedBody(id), [newLink]);
      await attach(id);

      expect((await save(source, markedBody(id), [newLink])).status).toBe(200);

      expect(await storedRelationship(id)).toMatchObject({
         attached: true,
         mentioned: true,
      });
   });

   it('refuses an id that names another link, a tombstone or a link of another user', async () => {
      signInAs(stranger);
      const strangersLink = await link(
         (await createNoteWith()).id,
         (await createNoteWith()).id,
      );

      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const otherTarget = await link(source.id, (await createNoteWith()).id);
      const tombstone = randomUUID();
      await save(source, markedBody(tombstone), [
         { id: tombstone, toId: target.id },
      ]);
      await save(source, markedBody());

      for (const id of [otherTarget, tombstone, strangersLink]) {
         const response = await save(source, markedBody(id), [
            { id, toId: target.id },
         ]);
         expect(response.status).toBe(409);
         expect(await errorCode(response)).toBe('id_in_use');
      }
   });

   it('answers 400 for a new link with a `fromId` or the type `superseded-by`', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const toId = (await createNoteWith()).id;

      for (const extra of [{ fromId: source.id }, { type: 'superseded-by' }]) {
         const id = randomUUID();
         const response = await save(source, markedBody(id), [
            { id, toId, ...extra },
         ]);
         expect(response.status).toBe(400);
         expect(await errorCode(response)).toBe('validation_failed');
      }
   });

   it('refuses a new link that has no mark in the body', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();

      const response = await save(source, markedBody(), [
         { id, toId: (await createNoteWith()).id },
      ]);

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('relationship_not_mentioned');
      expect(await storedRelationship(id)).toBeUndefined();
   });

   it('refuses a new reference that closes a loop', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      await link(target.id, source.id, { type: 'cites' });
      const id = randomUUID();

      const response = await save(source, markedBody(id), [
         { id, toId: target.id, type: 'cites' },
      ]);

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe('cycle');
   });

   it('refuses a target the caller cannot see, and keeps nothing of the save', async () => {
      signInAs(stranger);
      const strangersNote = await createNoteWith();

      signInAs(owner);
      const source = await createNoteWith();
      const allowed = randomUUID();
      const refused = randomUUID();

      const response = await save(source, markedBody(allowed, refused), [
         { id: allowed, toId: (await createNoteWith()).id },
         { id: refused, toId: strangersNote.id },
      ]);

      expect(response.status).toBe(404);
      expect(await errorCode(response)).toBe('not_found');
      expect(await storedRelationship(allowed)).toBeUndefined();
      // The baseline did not move, so the same editor can save again
      expect((await save(source, markedBody())).status).toBe(200);
   });
});

describe('a note is created with the links it declares', () => {
   function postNote(id: string, linkId: string, toId: string) {
      return POST_NOTE(
         new Request('http://localhost/api/sandbox/notes', {
            method: 'POST',
            body: JSON.stringify({
               id,
               title: 'A note',
               body: markedBody(linkId),
               newMentionedRelationships: [{ id: linkId, toId }],
            }),
         }),
         NO_ROUTE_CONTEXT,
      );
   }

   it('creates the note and its link, and a repeat writes nothing', async () => {
      signInAs(owner);
      const target = await createNoteWith();
      const id = randomUUID();
      const linkId = randomUUID();

      const first = await postNote(id, linkId, target.id);
      expect(first.status).toBe(201);
      const stored = await storedRelationship(linkId);
      expect(stored).toMatchObject({ attached: false, mentioned: true });

      const repeat = await postNote(id, linkId, target.id);
      expect(repeat.status).toBe(201);
      expect(await repeat.json()).toEqual(await first.json());
      expect(await storedRelationship(linkId)).toEqual(stored);
      expect(await relationshipEventKinds(linkId)).toEqual([
         'relationship.created',
      ]);
   });

   it('refuses a repeat whose link has another target, though the body is equal', async () => {
      signInAs(owner);
      const id = randomUUID();
      const linkId = randomUUID();
      await postNote(id, linkId, (await createNoteWith()).id);

      const response = await postNote(id, linkId, (await createNoteWith()).id);

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe('id_in_use');
   });
});
