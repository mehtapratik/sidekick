import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import {
   entityReadSchema,
   relationshipsPageSchema,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
} from '@sidekick/synergy/contracts';
import {
   buildLinkableTypeKey,
   createListRelationshipsHandler,
   createReadEntityHandler,
   createUpdateRelationshipHandler,
   type LinkableTypes,
} from '@sidekick/synergy/server';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { FEATURE_KEY } from '../../src';
import { noteSchema } from '../../src/contracts';
import {
   createCreateNoteHandler,
   createSaveNoteHandler,
   LINKABLE_TYPES,
} from '../../src/server';
import { signInAs } from '../helpers';

// A link without a type is an association (D325): "@Fix sink" names the task,
// it does not depend on it. Every call goes through the real guard, handlers
// and database; only the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();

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
const LIST_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE),
);
const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
const PATCH_RELATIONSHIP = withApiGuard(
   createUpdateRelationshipHandler(LINKABLE),
   { lockUser: true },
);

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

/** An entity's outgoing links, as the API lists them */
async function listOutgoing(entityId: string) {
   const response = await LIST_RELATIONSHIPS(
      new Request(
         `http://localhost/api/synergy/entities/${entityId}/relationships?direction=out`,
      ),
      { params: Promise.resolve({ id: entityId }) },
   );
   expect(response.status).toBe(200);

   return relationshipsPageSchema.parse(await response.json()).relationships;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedRelationship(id: string) {
   const [row] = await testAdminDb`
      SELECT
         role, from_id, to_id, parent_id, type, attached, mentioned,
         anchored_text, anchor_removed_in_version, to_version, to_revision,
         deleted_at IS NOT NULL AS deleted, deletion_batch_id,
         actor_kind, reason
      FROM relationships
      WHERE id = ${id}
   `;

   return row;
}

/** Links the source to the target with a mention that names no type */
async function mention(source: SavedNote, target: SavedNote): Promise<string> {
   const id = randomUUID();
   const response = await save(source, bodyOf(mentioning('@it', id)), {
      newMentionedRelationships: [{ id, toId: target.id }],
   });
   expect(response.status).toBe(200);

   return id;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'untyped-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${FEATURE_KEY})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a link without a type is an association', () => {
   it('lets two notes mention each other', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();

      const forward = await mention(a, b);
      const back = await mention(b, a);

      expect(await storedRelationship(forward)).toMatchObject({
         type: 'untyped',
         deleted: false,
      });
      expect(await storedRelationship(back)).toMatchObject({
         type: 'untyped',
         deleted: false,
      });
   });

   it('accepts a revision that drops the words it points at, and removes the link', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = randomUUID();
      const linked = await save(b, bodyOf(anchored('ships in May', id)), {
         newAnchoredRelationships: [{ role: 'solo', id, fromId: a.id }],
      });
      expect(linked.status).toBe(200);

      const response = await save(b, bodyOf(), { bump: 'revision' });

      expect(response.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         type: 'untyped',
         deleted: true,
         reason: 'anchor_removed',
      });
   });

   it('gets no mark and no attention from a new version of its target', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await mention(a, b);

      await save(b, bodyOf(), { bump: 'version' });

      const [item] = await listOutgoing(a.id);
      expect(item?.id).toBe(id);
      expect(item).not.toHaveProperty('mark');
      expect(item).not.toHaveProperty('attention');
      const response = await READ_ENTITY(
         new Request(`http://localhost/api/synergy/entities/${a.id}`),
         { params: Promise.resolve({ id: a.id }) },
      );
      expect(entityReadSchema.parse(await response.json()).rollUp).toEqual({
         relationshipIds: [],
      });
   });

   it('takes a fresh snapshot when it becomes a reference', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await mention(a, b);
      await save(b, bodyOf(), { bump: 'version' });
      expect(await storedRelationship(id)).toMatchObject({ to_version: 1 });

      const response = await PATCH_RELATIONSHIP(
         new Request(`http://localhost/api/synergy/relationships/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ type: 'cites' }),
         }),
         { params: Promise.resolve({ id }) },
      );

      expect(response.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         type: 'cites',
         to_version: 2,
      });
      // The version it was linked after is not a change since
      expect((await listOutgoing(a.id))[0]).not.toHaveProperty('mark');
   });
});
