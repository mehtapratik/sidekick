import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import {
   anchorReferencedBodySchema,
   entityReadSchema,
   relationshipsPageSchema,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
} from '@sidekick/synergy/contracts';
import {
   buildLinkableTypeKey,
   createCreateRelationshipHandler,
   createListRelationshipsHandler,
   createMoveRelationshipSnapshotHandler,
   createReadEntityHandler,
   deleteRelationshipHandler,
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

// A link can point at words of a note: the note's own save carries the anchor
// and declares the link (lesson 10). In these tests A is the source and B the
// target. Every call goes through the real guard, handlers and database; only
// the Supabase session is faked (see signInAs).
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
const POST_RELATIONSHIP = withApiGuard(
   createCreateRelationshipHandler(LINKABLE),
   { lockUser: true },
);
const LIST_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE),
);
const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
const MOVE_SNAPSHOT = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE),
   { lockUser: true },
);
const DELETE_RELATIONSHIP = withApiGuard(deleteRelationshipHandler, {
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

/** Links A to words of B, in a save of B */
async function anchorLink(
   source: SavedNote,
   target: SavedNote,
   text = 'ships in May',
   type = 'cites',
): Promise<string> {
   const id = randomUUID();
   const response = await save(target, bodyOf(anchored(text, id)), {
      newAnchoredRelationships: [{ role: 'solo', id, fromId: source.id, type }],
   });
   expect(response.status).toBe(200);

   return id;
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

/** A's outgoing links, as the API lists them */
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

async function storedCounters(entityId: string) {
   const [row] = await testAdminDb`
      SELECT version, revision, content_seq, updated_at FROM entity_index
      WHERE id = ${entityId}
   `;

   return row;
}

async function relationshipEventKinds(
   relationshipId: string,
): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${relationshipId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

async function errorCode(response: Response): Promise<string> {
   const body: { code: string } = await response.json();
   return body.code;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'anchors-owner@example.com'),
         (${stranger}, 'anchors-stranger@example.com')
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

describe('a note save links another note to its words', () => {
   it('creates an attached link with the text and the new version and revision of the note', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);

      const counters = await storedCounters(b.id);
      expect(await storedRelationship(id)).toMatchObject({
         role: 'solo',
         from_id: a.id,
         to_id: b.id,
         type: 'cites',
         attached: true,
         mentioned: false,
         anchored_text: 'ships in May',
         anchor_removed_in_version: null,
         to_version: counters?.version,
         to_revision: counters?.revision,
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);

      // The save that made the link is not a change since the link was made
      const [item] = await listOutgoing(a.id);
      expect(item).toMatchObject({ id, anchoredText: 'ships in May' });
      expect(item?.mark).toBeUndefined();
   });

   it('adds a member to a list of the other note', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const c = await createNote();
      const listId = randomUUID();
      await postRelationship({
         role: 'list',
         id: listId,
         fromId: a.id,
         type: 'cites',
         members: [{ id: randomUUID(), toId: c.id }],
      });

      const id = randomUUID();
      const options = {
         newAnchoredRelationships: [{ role: 'member', id, parentId: listId }],
      };
      const body = bodyOf(anchored('ships in May', id));

      expect((await save(b, body, options)).status).toBe(200);
      expect((await save(b, body, options)).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         role: 'member',
         parent_id: listId,
         from_id: a.id,
         to_id: b.id,
         type: 'cites',
         anchored_text: 'ships in May',
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('creates the link with the note itself, and a repeat writes nothing', async () => {
      signInAs(owner);
      const a = await createNote();
      const noteId = randomUUID();
      const id = randomUUID();
      const create = () =>
         postNote(noteId, bodyOf(anchored('ships in May', id)), {
            newAnchoredRelationships: [
               { role: 'solo', id, fromId: a.id, type: 'cites' },
            ],
         });

      expect((await create()).status).toBe(201);
      expect((await create()).status).toBe(201);
      expect(await storedRelationship(id)).toMatchObject({ to_id: noteId });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('writes neither the text nor the link on an old baseline, and accepts the save on the new one', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const oldBaseline = b.contentSeq;
      await save(b, bodyOf());

      const id = randomUUID();
      const body = bodyOf(anchored('ships in May', id));
      const newAnchoredRelationships = [
         { role: 'solo', id, fromId: a.id, type: 'cites' },
      ];
      const stale = await save(b, body, {
         newAnchoredRelationships,
         baselineContentSeq: oldBaseline,
      });

      expect(stale.status).toBe(409);
      expect(await errorCode(stale)).toBe('stale_content');
      expect(await storedRelationship(id)).toBeUndefined();

      const fresh = await save(b, body, { newAnchoredRelationships });
      expect(fresh.status).toBe(200);
      expect(await storedRelationship(id)).toBeDefined();
   });

   it('accepts a repeated declaration, and refuses its id for another source', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const other = await createNote();
      const id = await anchorLink(a, b);
      const body = bodyOf(anchored('ships in May', id));
      const declare = (fromId: string) => ({
         newAnchoredRelationships: [
            { role: 'solo', id, fromId, type: 'cites' },
         ],
      });

      expect((await save(b, body, declare(a.id))).status).toBe(200);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);

      const taken = await save(b, body, declare(other.id));
      expect(taken.status).toBe(409);
      expect(await errorCode(taken)).toBe('id_in_use');
   });

   it('lets the source mention the link in its text, and it stays one link', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);

      const response = await save(a, bodyOf(mentioning('the date', id)));

      expect(response.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         attached: true,
         mentioned: true,
         anchored_text: 'ships in May',
      });
      expect(await listOutgoing(a.id)).toHaveLength(1);
   });
});

describe('a note save refuses an anchor it may not have', () => {
   it('refuses anchored text pasted into another note, a link to the whole note, and an unknown id', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const c = await createNote();
      const pasted = await anchorLink(a, b);
      const whole = randomUUID();
      await postRelationship({ id: whole, fromId: a.id, toId: c.id });

      for (const id of [pasted, whole, randomUUID()]) {
         const response = await save(c, bodyOf(anchored('words', id)));
         expect(response.status).toBe(422);
         expect(await errorCode(response)).toBe('anchor_not_allowed');
      }
   });

   it('refuses an anchor on a link of another user', async () => {
      signInAs(stranger);
      const foreign = await anchorLink(await createNote(), await createNote());

      signInAs(owner);
      const response = await save(
         await createNote(),
         bodyOf(anchored('words', foreign)),
      );

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('anchor_not_allowed');
   });

   it('refuses a declared link with no anchor, and keeps nothing of the save', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const before = await storedCounters(b.id);
      const id = randomUUID();

      const response = await save(b, bodyOf(), {
         newAnchoredRelationships: [{ role: 'solo', id, fromId: a.id }],
      });

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('relationship_not_anchored');
      expect(await storedRelationship(id)).toBeUndefined();
      expect(await storedCounters(b.id)).toEqual(before);
   });

   it.each(['cites', 'related-to'])(
      'refuses a link of type %s from the note to its own words',
      async (type) => {
         signInAs(owner);
         const b = await createNote();
         const id = randomUUID();

         const response = await save(b, bodyOf(anchored('words', id)), {
            newAnchoredRelationships: [
               { role: 'solo', id, fromId: b.id, type },
            ],
         });

         expect(response.status).toBe(422);
         expect(await errorCode(response)).toBe('self_relationship');
      },
   );

   it('answers 400 for `superseded-by`, a `toId`, or an anchor whose id is not a uuid', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = randomUUID();
      const declared = { role: 'solo', id, fromId: a.id };
      const body = bodyOf(anchored('words', id));

      for (const link of [
         { ...declared, type: 'superseded-by' },
         { ...declared, toId: b.id },
      ]) {
         const response = await save(b, body, {
            newAnchoredRelationships: [link],
         });
         expect(response.status).toBe(400);
      }

      const badId = await save(b, bodyOf(anchored('words', 'not-a-uuid')));
      expect(badId.status).toBe(400);
   });
});

describe('a note save protects the words a reference relies on', () => {
   it('refuses a revision that drops them, names the link, and writes nothing', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);
      const before = await storedCounters(b.id);

      const response = await save(b, bodyOf());

      expect(response.status).toBe(409);
      expect(anchorReferencedBodySchema.parse(await response.json())).toEqual({
         code: 'anchor_referenced',
         anchors: [
            { relationshipId: id, fromId: a.id, anchoredText: 'ships in May' },
         ],
      });
      expect(await storedCounters(b.id)).toEqual(before);
   });

   it('follows the anchor when its words change, or when it moves to other words', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(await createNote(), b);

      for (const text of ['ships in June', 'release date: May 12']) {
         const response = await save(b, bodyOf(anchored(text, id)));
         expect(response.status).toBe(200);
         expect(await storedRelationship(id)).toMatchObject({
            anchored_text: text,
            anchor_removed_in_version: null,
         });
      }
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('lets a new version remove them once, and restores the link when they come back', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(await createNote(), b);

      expect((await save(b, bodyOf(), { bump: 'version' })).status).toBe(200);
      const removedIn = (await storedCounters(b.id))?.version;
      expect(await storedRelationship(id)).toMatchObject({
         deleted: false,
         anchored_text: 'ships in May',
         anchor_removed_in_version: removedIn,
      });

      // Later saves of either kind are not refused and don't move the version
      expect((await save(b, bodyOf())).status).toBe(200);
      expect((await save(b, bodyOf(), { bump: 'version' })).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         anchor_removed_in_version: removedIn,
      });

      const back = bodyOf(anchored('ships in June', id));
      expect((await save(b, back)).status).toBe(200);
      expect((await save(b, back)).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         anchored_text: 'ships in June',
         anchor_removed_in_version: null,
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.anchor_removed',
         'relationship.anchor_restored',
      ]);
   });

   it('lets a revision drop them after the source unlinks', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(await createNote(), b);

      const deleted = await DELETE_RELATIONSHIP(
         new Request(`http://localhost/api/synergy/relationships/${id}`, {
            method: 'DELETE',
         }),
         { params: Promise.resolve({ id }) },
      );
      expect(deleted.status).toBe(200);

      expect((await save(b, bodyOf())).status).toBe(200);
   });
});

describe('a note save drops the words an association points at', () => {
   it.each(['revision', 'version'] as const)(
      'tombstones the association in a new %s, as the system, and changes only the date of its source',
      async (bump) => {
         signInAs(owner);
         const a = await createNote();
         const b = await createNote();
         const id = await anchorLink(a, b, 'ships in May', 'related-to');
         await save(a, bodyOf(mentioning('the date', id)));
         const before = await storedCounters(a.id);

         expect((await save(b, bodyOf(), { bump })).status).toBe(200);

         expect(await storedRelationship(id)).toMatchObject({
            deleted: true,
            attached: true,
            mentioned: true,
            actor_kind: 'system',
            reason: 'anchor_removed',
            anchor_removed_in_version: null,
         });
         expect(await relationshipEventKinds(id)).toEqual([
            'relationship.created',
            'relationship.deleted',
         ]);
         expect(await listOutgoing(a.id)).toEqual([]);

         const after = await storedCounters(a.id);
         expect(after).toEqual({ ...before, updated_at: after?.updated_at });
         expect(after?.updated_at.getTime()).toBeGreaterThan(
            before?.updated_at.getTime(),
         );
      },
   );

   it('does not bring the association back when the anchor comes back', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(
         await createNote(),
         b,
         'ships in May',
         'related-to',
      );
      await save(b, bodyOf());

      const back = await save(b, bodyOf(anchored('ships in May', id)));

      expect(back.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({ deleted: true });
   });

   it('removes nothing when the same save would break a reference', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const association = randomUUID();
      const reference = randomUUID();
      await save(b, bodyOf(anchored('ships in May', association, reference)), {
         newAnchoredRelationships: [
            {
               role: 'solo',
               id: association,
               fromId: a.id,
               type: 'related-to',
            },
            { role: 'solo', id: reference, fromId: a.id, type: 'cites' },
         ],
      });

      expect((await save(b, bodyOf())).status).toBe(409);
      expect(await storedRelationship(association)).toMatchObject({
         deleted: false,
      });
   });

   it('puts everything one save removes in one batch', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const incoming = randomUUID();
      const outgoing = randomUUID();
      await save(
         b,
         bodyOf(
            anchored('ships in May', incoming),
            mentioning('see also', outgoing),
         ),
         {
            newMentionedRelationships: [
               { id: outgoing, toId: a.id, type: 'related-to' },
            ],
            newAnchoredRelationships: [
               { role: 'solo', id: incoming, fromId: a.id, type: 'related-to' },
            ],
         },
      );

      expect((await save(b, bodyOf())).status).toBe(200);

      const rows = await Promise.all(
         [incoming, outgoing].map(storedRelationship),
      );
      expect(rows.map((row) => row?.deleted)).toEqual([true, true]);
      expect(rows[0]?.deletion_batch_id).toBe(rows[1]?.deletion_batch_id);
   });
});

describe('a reader of the source sees that the words are gone', () => {
   async function rollUpOf(entityId: string) {
      const response = await READ_ENTITY(
         new Request(`http://localhost/api/synergy/entities/${entityId}`),
         { params: Promise.resolve({ id: entityId }) },
      );
      expect(response.status).toBe(200);

      return entityReadSchema.parse(await response.json()).rollUp;
   }

   it('marks the reference in the list and the roll-up until the words come back', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);
      const removed = { mark: 'anchor_removed', attention: 'urgent' };

      await save(b, bodyOf(), { bump: 'version' });
      expect(await listOutgoing(a.id)).toMatchObject([{ id, ...removed }]);
      expect(await rollUpOf(a.id)).toEqual({
         attention: 'urgent',
         relationshipIds: [id],
      });

      // "Still holds" accepts B's new version, but the words are still gone
      const counters = await storedCounters(b.id);
      const confirmed = await MOVE_SNAPSHOT(
         new Request(
            `http://localhost/api/synergy/relationships/${id}/snapshot`,
            {
               method: 'PATCH',
               body: JSON.stringify({
                  toVersion: counters?.version,
                  toRevision: counters?.revision,
               }),
            },
         ),
         { params: Promise.resolve({ id }) },
      );
      expect(confirmed.status).toBe(200);
      expect(await listOutgoing(a.id)).toMatchObject([{ id, ...removed }]);

      // The words are back: only the edit that brought them back shows
      await save(b, bodyOf(anchored('ships in May', id)));
      expect(await listOutgoing(a.id)).toMatchObject([
         { id, mark: 'edited', attention: 'standard' },
      ]);
   });

   it('keeps a list and its other members when one association in it goes', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const listId = randomUUID();
      const otherMember = randomUUID();
      await postRelationship({
         role: 'list',
         id: listId,
         fromId: a.id,
         type: 'related-to',
         members: [{ id: otherMember, toId: (await createNote()).id }],
      });
      const id = randomUUID();
      await save(b, bodyOf(anchored('ships in May', id)), {
         newAnchoredRelationships: [{ role: 'member', id, parentId: listId }],
      });

      expect((await save(b, bodyOf())).status).toBe(200);

      const rows = await Promise.all(
         [id, listId, otherMember].map(storedRelationship),
      );
      expect(rows.map((row) => row?.deleted)).toEqual([true, false, false]);
   });
});
