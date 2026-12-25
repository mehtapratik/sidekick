import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import {
   saveConflictBodySchema,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
} from '@sidekick/synergy/contracts';
import {
   buildLinkableTypeKey,
   createCreateRelationshipHandler,
   registerEntity,
   type LinkableTypes,
} from '@sidekick/synergy/server';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { FEATURE_KEY } from '../../src';
import { noteSchema } from '../../src/contracts';
import {
   createCreateNoteHandler,
   createSaveNoteHandler,
   deleteNoteHandler,
   LINKABLE_TYPES,
} from '../../src/server';
import { signInAs } from '../helpers';

// A save names the links it can't create, because the entity at their other end
// is deleted or locked (D320). Every call goes through the real guard, handlers
// and database; only the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const stranger = randomUUID();

// The registry's map as the app builds it, with a second module that the owner
// does not have
const TASKS_FEATURE_KEY = 'sandbox-tasks';
const LINKABLE: LinkableTypes = new Map(
   [
      ...LINKABLE_TYPES,
      {
         provider: TASKS_FEATURE_KEY,
         type: 'task',
         entitlement: TASKS_FEATURE_KEY,
      },
   ].map((linkable) => [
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
const POST_RELATIONSHIP = withApiGuard(
   createCreateRelationshipHandler(LINKABLE),
   { lockUser: true },
);
const DELETE_NOTE = withApiGuard(deleteNoteHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});

/** Text under the anchor of one or more links */
const anchored = (text: string, ...relationshipIds: string[]) => ({
   type: 'text',
   text,
   marks: relationshipIds.map((relationshipId) => ({
      type: TIPTAP_MARK_TYPE_FOR_ANCHOR,
      attrs: { relationshipId },
   })),
});

/** Text that mentions a link */
const mentioning = (text: string, relationshipId: string) => ({
   type: 'text',
   text,
   marks: [
      { type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP, attrs: { relationshipId } },
   ],
});

/** A note body with one paragraph: some plain text, then the pieces given */
const bodyOf = (...pieces: object[]) => ({
   type: 'doc',
   content: [
      {
         type: 'paragraph',
         content: [{ type: 'text', text: 'Plain text. ' }, ...pieces],
      },
   ],
});

/** A note the test saves again and again: its id and its last contentSeq */
interface SavedNote {
   id: string;
   contentSeq: number;
}

/** What a save sends beside the title and the body */
interface SaveOptions {
   newMentionedRelationships?: object[];
   newAnchoredRelationships?: object[];
   bump?: 'version' | 'revision';
   baselineContentSeq?: number;
}

function postNote(id: string, body: object, options: SaveOptions = {}) {
   return POST_NOTE(
      new Request('http://localhost/api/sandbox/notes', {
         method: 'POST',
         body: JSON.stringify({ id, title: 'A note', body, ...options }),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function createNote(): Promise<SavedNote> {
   const id = randomUUID();
   const response = await postNote(id, bodyOf());
   expect(response.status).toBe(201);

   return {
      id,
      contentSeq: noteSchema.parse(await response.json()).contentSeq,
   };
}

/** Saves a note on its last baseline; on 200 the note moves to the new one */
async function save(
   note: SavedNote,
   body: object,
   options: SaveOptions = {},
): Promise<Response> {
   const response = await PUT_NOTE(
      new Request(`http://localhost/api/sandbox/notes/${note.id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title: 'A note',
            body,
            baselineContentSeq: note.contentSeq,
            ...options,
         }),
      }),
      { params: Promise.resolve({ id: note.id }) },
   );
   if (response.status === 200) {
      note.contentSeq = noteSchema.parse(
         await response.clone().json(),
      ).contentSeq;
   }

   return response;
}

async function postRelationship(body: object): Promise<void> {
   const response = await POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
}

async function errorCode(response: Response): Promise<string> {
   const body: { code: string } = await response.json();
   return body.code;
}

async function deleteNote({ id }: SavedNote): Promise<void> {
   const response = await DELETE_NOTE(
      new Request(`http://localhost/api/sandbox/notes/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

async function expectConflicts(response: Response, conflicts: object[]) {
   expect(response.status).toBe(409);
   expect(saveConflictBodySchema.parse(await response.json())).toEqual({
      code: 'save_conflict',
      conflicts,
   });
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function countStored(...relationshipIds: string[]): Promise<number> {
   const rows = await testAdminDb`
      SELECT id FROM relationships WHERE id = ANY(${relationshipIds}::uuid[])
   `;

   return rows.length;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'conflict-owner@example.com'),
         (${stranger}, 'conflict-stranger@example.com')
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

describe('a save that declares links it cannot create', () => {
   it('names the link to a deleted note only, writes nothing, and works without it', async () => {
      signInAs(owner);
      const note = await createNote();
      const [deleted, live] = [await createNote(), await createNote()];
      await deleteNote(deleted);
      const [bad, good] = [randomUUID(), randomUUID()];

      const response = await save(
         note,
         bodyOf(mentioning('gone', bad), mentioning('here', good)),
         {
            newMentionedRelationships: [
               { id: bad, toId: deleted.id },
               { id: good, toId: live.id },
            ],
         },
      );

      await expectConflicts(response, [
         { relationshipId: bad, reason: 'target_deleted' },
      ]);
      expect(await countStored(bad, good)).toBe(0);

      // What the editor does next: plain text for the bad mark, the same baseline
      const retry = await save(note, bodyOf(mentioning('here', good)), {
         newMentionedRelationships: [{ id: good, toId: live.id }],
      });
      expect(retry.status).toBe(200);
      expect(await countStored(good)).toBe(1);
   });

   it('names a deleted source and a locked target together', async () => {
      signInAs(owner);
      const note = await createNote();
      const source = await createNote();
      await deleteNote(source);
      const task = randomUUID();
      await withRLS(owner, (tx) =>
         registerEntity(tx, {
            id: task,
            provider: TASKS_FEATURE_KEY,
            type: 'task',
            displayName: 'A task',
            actor: { kind: 'human', id: owner },
         }),
      );
      const [toTask, fromSource] = [randomUUID(), randomUUID()];

      const response = await save(
         note,
         bodyOf(mentioning('Fix sink', toTask), anchored('May', fromSource)),
         {
            newMentionedRelationships: [{ id: toTask, toId: task }],
            newAnchoredRelationships: [
               { role: 'solo', id: fromSource, fromId: source.id },
            ],
         },
      );

      await expectConflicts(response, [
         { relationshipId: toTask, reason: 'locked' },
         { relationshipId: fromSource, reason: 'source_deleted' },
      ]);
   });

   it("names a new member whose list's source is deleted", async () => {
      signInAs(owner);
      const note = await createNote();
      const source = await createNote();
      const listId = randomUUID();
      await postRelationship({
         role: 'list',
         id: listId,
         fromId: source.id,
         type: 'cites',
         members: [{ id: randomUUID(), toId: (await createNote()).id }],
      });
      await deleteNote(source);
      const id = randomUUID();

      const response = await save(note, bodyOf(anchored('May', id)), {
         newAnchoredRelationships: [{ role: 'member', id, parentId: listId }],
      });

      await expectConflicts(response, [
         { relationshipId: id, reason: 'source_deleted' },
      ]);
   });

   it('refuses a new note the same way, and creates nothing', async () => {
      signInAs(owner);
      const target = await createNote();
      await deleteNote(target);
      const [noteId, id] = [randomUUID(), randomUUID()];

      const response = await postNote(noteId, bodyOf(mentioning('gone', id)), {
         newMentionedRelationships: [{ id, toId: target.id }],
      });

      await expectConflicts(response, [
         { relationshipId: id, reason: 'target_deleted' },
      ]);
      const stored = await testAdminDb`
         SELECT id FROM entity_index WHERE id = ${noteId}
      `;
      expect(stored).toHaveLength(0);
   });

   it('accepts a repeated save whose link exists and whose target was deleted since', async () => {
      signInAs(owner);
      const note = await createNote();
      const target = await createNote();
      const id = randomUUID();
      const body = bodyOf(mentioning('Fix sink', id));
      const options = {
         newMentionedRelationships: [{ id, toId: target.id }],
      };
      expect((await save(note, body, options)).status).toBe(200);
      await deleteNote(target);

      expect((await save(note, body, options)).status).toBe(200);
   });

   it("answers 404 for a missing id and for another user's note, deleted or not", async () => {
      signInAs(stranger);
      const foreign = await createNote();
      const foreignDeleted = await createNote();
      await deleteNote(foreignDeleted);
      signInAs(owner);
      const note = await createNote();

      for (const toId of [randomUUID(), foreign.id, foreignDeleted.id]) {
         const id = randomUUID();
         const response = await save(note, bodyOf(mentioning('who', id)), {
            newMentionedRelationships: [{ id, toId }],
         });
         expect(response.status).toBe(404);
         expect(await errorCode(response)).toBe('not_found');
      }
   });
});
