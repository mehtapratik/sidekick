---
publish: true
id: build.phase-3.lesson-11
title: "Synergy Lesson 11 Walkthrough: Delete"
created: 2026-12-25
updated: 2027-01-01
kind: guidance
version: 1.0.3
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - database
   - entitlements
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief]]"
---

# Synergy Lesson 11 Walkthrough — Delete

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief|lesson 11]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Before this lesson nothing could be deleted, a plain mention counted as a dependency, and four Synergy routes answered about modules that the user does not have. After it, a user can delete a note or a task, unless a live reference points at it.

You build: two migrations that clean up the store (`entity_mentions` goes, `untyped` becomes an association); one entitlement check for every route that names an entity; security policies that let the app soft-delete a row; `deleteEntity` and the two `DELETE` routes; and a save that names the links it can't create.

It implements the overview's Write path, "Delete" ([[D308]], [[D309]], [[D310]]), [[D324]] and [[D320]] ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), and [[D314]] and [[D325]] ([[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]]). Restore is not part of it ([[D323]], backlog B36).

It shipped as [sidekick#107](https://github.com/mehtapratik/sidekick/pull/107), one squash-merged PR from the branch `feat/synergy/delete`, built in one session of nine commits. What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/02-notes|the notes]].

Run every command from the Sidekick repo root (`~/Projects/sidekick`) unless a step says otherwise.

> **Post note (2026-12-30):** [sidekick#115](https://github.com/mehtapratik/sidekick/pull/115) made `Relationship` a union on `role` ([[D331]]). `toRelationship` is now one function for each role, and `readRelationshipBody` also maps a list with its members, so `createRelationshipMapper` is gone. `PATCH /relationships/:id` now answers a list with its `members`; the rest of the JSON is the same. The code in this page shows the lesson as it was merged.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

## How to read this page

- **The code is the merged code.** Each file or declaration appears once, in its final form, at the step that first needs it, unless the step says that a later step changes it.
- **`diff` blocks** are the whole change this lesson makes to a file that exists. Remove the `-` lines and add the `+` lines.
- **Imports.** In a file that already exists, add the imports your editor offers and remove the ones the linter calls unused; Prettier sorts them. Check the path of each import that the editor adds (step 5 has an example of a wrong one). A new file is shown with its imports.
- **Paths.** `SYN` below means `packages/platform/synergy`.
- **Names.** Step 6 renames some functions. The code below already has the final names. If you do the steps in order, use the old name until step 6, or do step 6 first. The table in step 6 has every pair.
- **Who typed what.** Pratik typed the production code of steps 1 to 5. The coach wrote the tests, two import corrections in step 5, and all of step 6.

## Where the build differs from the brief

The brief's nine decisions did not change. The session changed these things:

- **An unknown type is refused on a write and tolerated on a read ([[D327]]).** Pratik asked if `unknown` should throw. The rule was in the code already; the lesson wrote it down and added its test.
- **`RelationshipTarget` is now `LinkableEntity`,** and the parameter of `decideRelationshipState` is `entity`. The function also decides the state of a source, and of an entity that somebody opens.
- **A mapper for many rows, a function for one row.** `createRelationshipMapper` reads all targets of a list in one query. `readRelationshipBody` is the short form for one row (Pratik's question).
- **The entity gets no deletion batch id.** Only its links do. The column on `entity_index` belongs to restore (B36).
- **Handler names end in `Handler`:** `deleteNoteHandler` (Pratik's name), and then `createTaskHandler`, `saveTaskHandler` and `deleteTaskHandler`.
- **`listRelationships` is now `getEntityRelationships`,** because "list" is also a role of a relationship (Pratik's review).
- **One extra migration in tasks.** `0003` corrects a policy name that `0002` got wrong.

## Before you start

The branch comes from `main` after [sidekick#105](https://github.com/mehtapratik/sidekick/pull/105). The dev database is migrated through Synergy `0021`.

```bash
git switch main && git pull && pnpm install && git switch -c feat/synergy/delete
pnpm test:integration --output-logs=errors-only
```

Expected: green. To see the counts:

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

At this point: **core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11**. The Synergy unit tests (`pnpm turbo test --filter=@sidekick/synergy --force --output-logs=full`) count **190**.

Every step's Verify ends with the closing check:

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
```

Expected: every task passes and Prettier is clean.

---

# Step 1 — Clean up: no mentions table, and `untyped` is an association

**Goal:** remove a table that nobody reads, and stop a plain mention from acting like a dependency. The commit is `refactor(synergy): drop entity_mentions and make untyped an association`.

## Step 1.1 — Drop `entity_mentions`

> **What and why:** every save wrote this table and no application code read it. The note's body already holds the marks, and `relationships.mentioned` holds the one fact that Synergy uses ([[D314]]).

Delete the schema file:

```bash
git rm packages/platform/synergy/src/db/schema/entity-mentions.ts
```

File: `SYN/src/db/schema/index.ts`

```diff
@@ -9,3 +9,2 @@ export * from './relationship-types';
 export * from './relationships';
 export * from './idempotency-keys';
-export * from './entity-mentions';
```

File: `SYN/src/repository/entity-refs.ts`. In `saveEntityRefs`, delete these two statements, then the imports `entityMentions` and `notInArray`:

```ts
   // reported − stored: the primary key skips the ones already there
   await tx
      .insert(entityMentions)
      .select(
         tx
            .select({
               userId: relationships.userId,
               entityId: sql<string>`${entityId}::uuid`.as('entity_id'),
               relationshipId: relationships.id,
               createdAt: sql<Date>`now()`.as('created_at'),
            })
            .from(relationships)
            .where(inArray(relationships.id, mentionedRelationshipIds)),
      )
      .onConflictDoNothing();

   // stored − reported
   await tx
      .delete(entityMentions)
      .where(
         and(
            eq(entityMentions.entityId, entityId),
            notInArray(entityMentions.relationshipId, mentionedRelationshipIds),
         ),
      );
```

In its JSDoc, delete the line about `entity_mentions` and correct the line on tombstones. Step 5.3 shows the whole function in its final form.

Generate the migration:

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=drop_entity_mentions
```

`SYN/src/db/migrations/0022_drop_entity_mentions.sql` must hold only this:

```sql
DROP POLICY "entity_mentions_own_rows" ON "entity_mentions" CASCADE;--> statement-breakpoint
DROP TABLE "entity_mentions" CASCADE;
```

Don't migrate yet. One run applies this migration and the next one.

## Step 1.2 — `untyped` becomes an association

> **What and why:** "@Fix sink" in a daily note says "this note names the task", not "this note depends on it" ([[D325]]). As a reference, that mention would block the delete of the task.

```bash
pnpm db:generate --filter=@sidekick/synergy -- --custom --name=untyped_association
```

File: `SYN/src/db/migrations/0023_untyped_association.sql`. Replace the content:

```sql
-- A link without a type is an association (D325): "@Fix sink" in a daily note
-- mentions the task, it does not depend on it. Runs as the migration role,
-- which bypasses RLS.
UPDATE relationship_types
SET
   kind = 'association',
   updated_at = now()
WHERE source_key = 'untyped';
```

`relationship_types` has row-level security and no policy that permits an `UPDATE`. A role that RLS binds would get no error here: PostgreSQL would update zero rows, and the migration would still count as applied. For that reason, read the rows after you migrate:

```bash
pnpm db:migrate
pnpm dotenv -e .env.local -- sh -c 'psql "$DATABASE_DIRECT_URL" -c "SELECT source_key, kind FROM relationship_types WHERE is_system"'
```

Expected: `untyped` is `association`, and `superseded-by` is `reference`.

No TypeScript changes, because every rule reads `kind` from this table. This one row changes four behaviours of an untyped link:

1. It does not block a delete (step 4 tests it).
2. It cannot close a cycle, so two notes can mention each other.
3. A revision may drop the words it points at. The link becomes a tombstone and the save succeeds.
4. It shows no mark and no attention when the target changes.

## Step 1.3 — The tests

Written by the coach. File: `packages/foundation/core/tests/integration/catalog.test.ts`: delete the line `entity_mentions: 'hard delete',` from `TABLES`. Core loses two tests, because the catalog runs two for each table. (Step 3 changes this file again.)

File: `packages/features/_sandbox/notes/tests/integration/note-mentions.test.ts`. The tests now read the marks from the note's stored body:

```diff
@@ -23,6 +23,6 @@ import {
 import { signInAs } from '../helpers';
 
-// A note's save reports its marks, and Synergy keeps `entity_mentions` and
-// `mentioned` equal to them (lesson 9). Every call goes through the real guard,
+// A note's save reports its marks, and Synergy keeps `mentioned` equal to the
+// source's marks (lesson 9). Every call goes through the real guard,
 // handlers and database; only the Supabase session is faked (see signInAs).
 vi.mock('@sidekick/core/supabase/server', () => ({
@@ -232,12 +232,11 @@ async function entityStatus(entityId: string): Promise<string | undefined> {
 }
 
-async function mentionedIds(entityId: string): Promise<string[]> {
-   const rows = await testAdminDb`
-      SELECT relationship_id FROM entity_mentions
-      WHERE entity_id = ${entityId}
-      ORDER BY relationship_id
+/** The note's body as the save stored it, marks included */
+async function storedBody(noteId: string): Promise<object | undefined> {
+   const [row] = await testAdminDb`
+      SELECT body FROM sandbox_notes WHERE id = ${noteId}
    `;
 
-   return rows.map((row) => row.relationship_id);
+   return row?.body;
 }
 
@@ -313,5 +312,4 @@ describe('a note save reports its marks', () => {
          deleted: false,
       });
-      expect(await mentionedIds(source.id)).toEqual([linkId]);
 
       expect((await save(source, markedBody())).status).toBe(200);
@@ -321,5 +319,4 @@ describe('a note save reports its marks', () => {
          deleted: false,
       });
-      expect(await mentionedIds(source.id)).toEqual([]);
       // A change of `mentioned` on a live link records nothing (decision 7)
       expect(await relationshipEventKinds(linkId)).toEqual([
@@ -370,5 +367,5 @@ describe('a note save reports its marks', () => {
          expect(await errorCode(response)).toBe('mention_not_allowed');
       }
-      expect(await mentionedIds(note.id)).toEqual([]);
+      expect(await storedBody(note.id)).toEqual(markedBody());
    });
 
@@ -429,5 +426,5 @@ describe('a note save reports its marks', () => {
       expect((await save(target, markedBody(memberId))).status).toBe(200);
 
-      expect(await mentionedIds(target.id)).toEqual([memberId]);
+      expect(await storedBody(target.id)).toEqual(markedBody(memberId));
       // Only the source's marks write `mentioned` (D291)
       expect(await storedRelationship(memberId)).toEqual(before);
@@ -448,7 +445,7 @@ describe('a note save reports its marks', () => {
       expect(await storedRelationship(linkId)).toMatchObject({ deleted: true });
       // The target still shows the mark, as "No longer linked" (decision 6)
-      expect(await mentionedIds(target.id)).toEqual([linkId]);
+      expect(await storedBody(target.id)).toEqual(markedBody(linkId));
       expect((await save(target, markedBody(linkId))).status).toBe(200);
-      expect(await mentionedIds(target.id)).toEqual([linkId]);
+      expect(await storedBody(target.id)).toEqual(markedBody(linkId));
    });
 
@@ -507,5 +504,4 @@ describe('a note save reports its marks', () => {
       expect(await storedRelationship(linkId)).toEqual(before);
       expect(await relationshipEventKinds(linkId)).toEqual(eventsBefore);
-      expect(await mentionedIds(source.id)).toEqual([linkId]);
    });
 
@@ -523,5 +519,5 @@ describe('a note save reports its marks', () => {
 
       expect(await storedRelationship(linkId)).toEqual(tombstone);
-      expect(await mentionedIds(source.id)).toEqual([linkId]);
+      expect(await storedBody(source.id)).toEqual(markedBody(linkId));
    });
 });
@@ -544,5 +540,4 @@ describe('a note save creates the links it declares', () => {
          deleted: false,
       });
-      expect(await mentionedIds(source.id)).toEqual([id]);
       expect(await relationshipEventKinds(id)).toEqual([
          'relationship.created',
@@ -570,10 +565,9 @@ describe('a note save creates the links it declares', () => {
 
       expect(await relationshipIdsBetween(source.id, target.id)).toEqual([id]);
-      expect(await mentionedIds(source.id)).toEqual([id]);
-      expect(await mentionedIds(target.id)).toEqual([id]);
+      expect(await storedBody(target.id)).toEqual(markedBody(id));
 
       // The target's mark is for display: dropping it does not touch the link
       expect((await save(target, markedBody())).status).toBe(200);
-      expect(await mentionedIds(target.id)).toEqual([]);
+      expect(await storedBody(target.id)).toEqual(markedBody());
       expect(await storedRelationship(id)).toEqual(before);
       expect(before).toMatchObject({ mentioned: true, deleted: false });
```

File: `SYN/tests/integration/relationship-types.test.ts`:

```diff
@@ -58,7 +58,7 @@ describe('GET /api/synergy/relationship-types', () => {
          types.map(({ sourceKey }) => sourceKey).sort(),
       );
-      expect(types.filter(({ kind }) => kind === 'reference')).toHaveLength(7);
+      expect(types.filter(({ kind }) => kind === 'reference')).toHaveLength(6);
       expect(types.filter(({ kind }) => kind === 'association')).toHaveLength(
-         6,
+         7,
       );
       expect(types.find(({ sourceKey }) => sourceKey === 'violates')).toEqual({
@@ -71,4 +71,13 @@ describe('GET /api/synergy/relationship-types', () => {
    });
 
+   it('makes untyped an association (D325)', async () => {
+      signInAs(user);
+      const untyped = (await list()).find(
+         ({ sourceKey }) => sourceKey === 'untyped',
+      );
+
+      expect(untyped?.kind).toBe('association');
+   });
+
    it('marks untyped and superseded-by as the only system rows', async () => {
       signInAs(user);
```

File: `packages/features/_sandbox/notes/tests/integration/untyped-association.test.ts` (new):

```ts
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
```

## Verify step 1

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: **core 41, synergy 200, sandbox-notes 63, sandbox-tasks 11**. Unit synergy stays 190. Run the closing check, then commit:

```bash
git add -A && git commit -m "refactor(synergy): drop entity_mentions and make untyped an association"
```

---

# Step 2 — A locked module does not answer

**Goal:** when Tasks is off, no Synergy route tells the user anything about a task that they name, and a link into a task shows its name but not its words ([[D324]]).

## Step 2.1 — One check: `requireLiveEntity`

> **What and why:** `withApiGuard` checks the feature of a route. One Synergy route serves every module, so the guard can't know which feature to ask for. The check must run after the entity's row is read.

File: `SYN/src/api/relationship-state.ts`. The whole file. `RelationshipTarget` becomes `LinkableEntity`, and `target` becomes `entity`:

```ts
import type { RelationshipState } from '../contracts/relationship-state';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../registration/linkable-type';
import type { EntityIndexRow } from '../repository/entities';

/** The fields of an entity's index row that `decideRelationshipState` reads */
export interface LinkableEntity extends Pick<
   EntityIndexRow,
   'provider' | 'type' | 'deletedAt'
> {}

/**
 * Decides what an entity looks like to the caller, from its index row, the
 * registered types and the caller's enabled features. The entity may be either
 * end of a relationship, or one the caller opens. Pure: no database, no provider.
 *
 * The order matters: `unknown`, then `locked`, then `deleted`. A caller who
 * lacks the entitlement must not learn whether the entity was deleted, so a
 * locked entity never reaches the deleted check.
 *
 * `unknown` shows as little as `locked` does. Writes refuse it (requireLiveEntity);
 * reads must not throw on it, or one leftover row would break a whole list.
 * @param entity The entity's index row, or undefined when it has none
 * @param linkableTypes The registry's map of linkable types
 * @param enabledFeatures The caller's enabled feature keys
 */
export function decideRelationshipState(
   entity: LinkableEntity | undefined,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipState {
   // No row the caller can read: missing, erased or another user's
   if (!entity) {
      return 'unknown';
   }

   const registration = linkableTypes.get(
      buildLinkableTypeKey(entity.provider, entity.type),
   );
   if (!registration) {
      return 'unknown';
   }

   if (!enabledFeatures.includes(registration.entitlement)) {
      return 'locked';
   }

   return entity.deletedAt ? 'deleted' : 'live';
}
```

Rename the type in `SYN/src/server.ts` and in the unit test:

```diff
@@ -7,5 +7,5 @@ import {
 import {
    decideRelationshipState,
-   type RelationshipTarget,
+   type LinkableEntity,
 } from './relationship-state';
 
@@ -21,5 +21,5 @@ const linkableTypes: LinkableTypes = new Map([
 ]);
 
-const note: RelationshipTarget = {
+const note: LinkableEntity = {
    provider: 'sandbox-notes',
    type: 'note',
```

File: `SYN/src/repository/entities.ts`. Add both functions at the end:

```ts
/** Reads the index rows of these entities, tombstones included, in no fixed order */
export async function listEntitiesByIds(
   tx: RlsTx,
   ids: ReadonlyArray<string>,
): Promise<EntityIndexRow[]> {
   return tx
      .select()
      .from(entityIndex)
      .where(inArray(entityIndex.id, [...ids]));
}
```

```ts
/**
 * Reads a live entity that the caller may open or link. This is the one check of
 * an entity's own entitlement (D324): one Synergy route serves every module, so
 * withApiGuard cannot know which feature to ask for.
 *
 * Throws SynergyError `locked` when the caller lacks the entity's entitlement,
 * deleted or not, and `not_found` for an entity that is missing, someone else's,
 * deleted or of a type nobody registered.
 */
export async function requireLiveEntity(
   tx: RlsTx,
   id: string,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   const entity = await getEntity(tx, id, { includeDeleted: true });
   const state = decideRelationshipState(
      entity,
      linkableTypes,
      enabledFeatures,
   );

   if (state === 'locked') {
      throw new SynergyError(SYNERGY_ERROR_CODE.LOCKED);
   }

   if (state !== 'live' || !entity) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return entity;
}
```

Details to know:

- **`includeDeleted: true` is important.** Example: Tasks is off and the task is deleted. If the query hid deleted rows, the answer would be 404, while a live task answers 403. The difference would tell the user that the task was deleted. With the tombstone in hand, both answer 403.
- **`unknown` is refused here and tolerated on a read ([[D327]]).** Example: a later release removes a provider. A note still has a link to one of its entities. If a read threw, that one old row would break the whole list, and the user could not even remove the link.

File: `SYN/src/repository/relationships.ts`. Delete the function `requireLiveEnd`, and rename each call of it to `requireLiveEntity`, imported from `./entities`. Match the whole word, because `requireLiveEnds` stays. There are six calls: two in `requireLiveEnds`, and one each in `requireLinkableTarget`, `createRelationshipList`, `addListMember` and `requireAllowedChange`. Remove the unused imports `decideRelationshipState` and `getEntity`. For example:

```ts
async function requireLiveEnds(
   tx: RlsTx,
   fromId: string,
   toId: string,
   types: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
) {
   const source = await requireLiveEntity(tx, fromId, types, enabledFeatures);
   const target = await requireLiveEntity(tx, toId, types, enabledFeatures);

   return {
      source,
      target,
   };
}
```

```ts
/**
 * Checks the target of a member about to be created: it is not the list's own
 * source, the entity is live and the caller may link it, and a member of a
 * reference list closes no loop. Returns the target's index row, which the
 * member snapshots.
 * Throws SynergyError `self_relationship`, `not_found`, `locked` or `cycle`.
 */
async function requireLinkableTarget(
   tx: RlsTx,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   requireDifferentEnds(ends);

   const target = await requireLiveEntity(
      tx,
      ends.toId,
      linkableTypes,
      enabledFeatures,
   );

   // Associations may cycle; only a reference can close a loop.
   if (
      relationshipType.kind === 'reference' &&
      (await wouldCloseCycle(tx, ends, relationshipType.sourceKey))
   ) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return target;
}
```

## Step 2.2 — The four entity routes call it

File: `SYN/src/api/read-entity.ts`:

```ts
/**
 * `GET /api/synergy/entities/:id`: an entity's index fields and the roll-up
 * of its outgoing references, with its ETag (createEntityETag), or 304 with
 * no body when the caller's `If-None-Match` already names it (D210). The
 * ETag hashes the whole body, so a change that moves only the roll-up gives a
 * new one (D271). Another user's id, a deleted entity and an id that never
 * existed all answer 404 (D209); an entity of a module the caller lacks
 * answers 403 `locked` (D324).
 */
export function createReadEntityHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function readEntity({ tx, req, params, readEnabledFeatures }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const row = await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            enabledFeatures,
         );
         const entity = await readEntityWithRollUp(
            tx,
            row,
            linkableTypes,
            enabledFeatures,
         );
         const etag = createEntityETag(entity);
         const headers = createEntityHeaders(etag);

         if (matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
            return new Response(null, {
               status: HTTP_STATUS.NOT_MODIFIED,
               headers,
            });
         }

         return Response.json(entity, { headers });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

File: `SYN/src/api/change-entity-status.ts`:

```ts
/**
 * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
 * or `"active"`: answers the entity after the change, as
 * `GET /api/synergy/entities/:id` would (roll-up included), with the same new
 * ETag. Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324).
 */
export function createChangeEntityStatusHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function changeEntityStatus({
      tx,
      req,
      params,
      caller,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, setEntityStatusRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         await requireLiveEntity(tx, id, linkableTypes, enabledFeatures);

         const row = await setEntityStatus(tx, {
            id,
            status: parsed.data.status,
            actor: identifyActor(caller),
         });
         const entity = await readEntityWithRollUp(
            tx,
            row,
            linkableTypes,
            enabledFeatures,
         );

         return Response.json(entity, {
            headers: createEntityHeaders(createEntityETag(entity)),
         });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

File: `SYN/src/api/list-versions.ts`. `listEntityVersions` becomes a function that takes the linkable types:

```ts
/**
 * `GET /api/synergy/entities/:id/versions[?cursor=…]`: one page of the
 * entity's versions, newest first, with the cursor for the next page.
 * Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324); a cursor this API didn't make answers 400.
 */
export function createListEntityVersionsHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function listEntityVersions({
      tx,
      req,
      params,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const cursor = new URL(req.url).searchParams.get('cursor');
      const before =
         cursor === null
            ? undefined
            : decodeCursor(cursor, versionCursorSchema)?.before;
      if (cursor !== null && before === undefined) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.INVALID_CURSOR,
            HTTP_STATUS.BAD_REQUEST,
         );
      }

      try {
         await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            await readEnabledFeatures(),
         );

         const rows = await listVersions(tx, {
            entityId: id,
            before,
            limit: toFetchLimit(PAGE_SIZE),
         });
         const page = createPage(rows, PAGE_SIZE, (last) =>
            encodeCursor({ before: last.version }),
         );

         const body: VersionsPage = {
            versions: page.items.map(toVersion),
            nextCursor: page.nextCursor,
         };
         return Response.json(body);
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

File: `SYN/src/api/list-relationships.ts` (until step 6, `getEntityRelationships` is `listRelationships` and `toEntityRelationship` is `toRelationshipListItem`):

```ts
/**
 * `GET /api/synergy/entities/:id/relationships[?direction=out|in&type=…&cursor=…]`:
 * one page of the entity's live relationships, newest first. `out` lists what
 * the entity points to (the default), `in` lists what points at it. Each item
 * carries the state of its related entity for this caller, and that entity's name,
 * type and status, never its content. Another user's id, a deleted entity and
 * an id that never existed all answer 404 (D209); an entity of a module the
 * caller lacks answers 403 `locked` (D324); a cursor this API didn't make
 * answers 400.
 */
export function createListRelationshipsHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function handleListEntityRelationships({
      tx,
      req,
      params,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const query = parseQueryParams(req, listQuerySchema);
      if (!query.ok) {
         return query.response;
      }
      const { direction, type, cursor } = query.data;

      const after =
         cursor === undefined
            ? undefined
            : decodeCursor(cursor, relationshipCursorSchema);
      if (cursor !== undefined && after === undefined) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.INVALID_CURSOR,
            HTTP_STATUS.BAD_REQUEST,
         );
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const entity = await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            enabledFeatures,
         );

         const rows = await getEntityRelationships(tx, {
            entityId: id,
            direction,
            type,
            after,
            limit: toFetchLimit(PAGE_SIZE),
         });
         const page = createPage(rows, PAGE_SIZE, ({ relationship }) =>
            encodeCursor({
               createdAt: relationship.createdAt.toISOString(),
               id: relationship.id,
            }),
         );

         const body: RelationshipsPage = {
            relationships: page.items.map((row) => {
               // The marks describe the target: the listed entity for backlinks
               const target = direction === 'out' ? row.relatedEntity : entity;
               return toEntityRelationship(
                  row,
                  target,
                  linkableTypes,
                  enabledFeatures,
               );
            }),
            nextCursor: page.nextCursor,
         };
         return Response.json(body);
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

File: `SYN/src/server.ts`. Export `createListEntityVersionsHandler` in place of `listEntityVersions`.

File: `apps/app/src/app/api/synergy/entities/[id]/versions/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createListEntityVersionsHandler } from '@sidekick/synergy/server';

/** Lists an entity's versions, a page at a time (see createListEntityVersionsHandler) */
export const GET = withApiGuard(
   createListEntityVersionsHandler(LINKABLE_TYPES),
);
```

## Step 2.3 — Test the four routes

Written by the coach. Two older test files registered no linkable types, so their entities would now answer 404. They register the notes type and grant its entitlement.

File: `SYN/tests/integration/entity-status.test.ts`:

```diff
@@ -10,4 +10,8 @@ import { createChangeEntityStatusHandler } from '../../src/api/change-entity-sta
 import { createReadEntityHandler } from '../../src/api/read-entity';
 import { entityReadSchema } from '../../src/contracts/entity';
+import {
+   buildLinkableTypeKey,
+   type LinkableTypes,
+} from '../../src/registration/linkable-type';
 import {
    markEntityActive,
@@ -29,9 +33,18 @@ const owner = randomUUID();
 const stranger = randomUUID();
 
-// No linkable types: these notes have no references, so the roll-up is empty
-const PATCH = withApiGuard(createChangeEntityStatusHandler(new Map()), {
+const NOTES = 'sandbox-notes';
+
+const LINKABLE_TYPES: LinkableTypes = new Map([
+   [
+      buildLinkableTypeKey(NOTES, 'note'),
+      { provider: NOTES, type: 'note', entitlement: NOTES },
+   ],
+]);
+
+// The same guard options as apps/app's route files
+const PATCH = withApiGuard(createChangeEntityStatusHandler(LINKABLE_TYPES), {
    lockUser: true,
 });
-const GET = withApiGuard(createReadEntityHandler(new Map()));
+const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
 
 function setStatus(id: string, status: string) {
@@ -97,4 +110,8 @@ beforeAll(async () => {
          (${stranger}, 'stranger@example.com')
    `;
+   await testAdminDb`
+      INSERT INTO user_feature_entitlements (user_id, feature_key)
+      VALUES (${owner}, ${NOTES}), (${stranger}, ${NOTES})
+   `;
 });
 
```

File: `SYN/tests/integration/list-versions.test.ts`:

```diff
@@ -7,9 +7,13 @@ import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { listEntityVersions } from '../../src/api/list-versions';
+import { createListEntityVersionsHandler } from '../../src/api/list-versions';
 import {
    versionsPageSchema,
    type VersionsPage,
 } from '../../src/contracts/version';
+import {
+   buildLinkableTypeKey,
+   type LinkableTypes,
+} from '../../src/registration/linkable-type';
 import type { Actor } from '../../src/repository/actor';
 import {
@@ -31,6 +35,15 @@ const owner = randomUUID();
 const stranger = randomUUID();
 
+const NOTES = 'sandbox-notes';
+
+const LINKABLE_TYPES: LinkableTypes = new Map([
+   [
+      buildLinkableTypeKey(NOTES, 'note'),
+      { provider: NOTES, type: 'note', entitlement: NOTES },
+   ],
+]);
+
 // The same guard options as apps/app's route file: none
-const GET = withApiGuard(listEntityVersions);
+const GET = withApiGuard(createListEntityVersionsHandler(LINKABLE_TYPES));
 
 function list(id: string, cursor?: string) {
@@ -85,4 +98,8 @@ beforeAll(async () => {
          (${stranger}, 'stranger@example.com')
    `;
+   await testAdminDb`
+      INSERT INTO user_feature_entitlements (user_id, feature_key)
+      VALUES (${owner}, ${NOTES}), (${stranger}, ${NOTES})
+   `;
 });
 
```

File: `SYN/tests/integration/locked-entities.test.ts` (new). This is the whole file. The first group covers this part, and the other groups cover steps 2.4 and 6:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
import { createListRelationshipsHandler } from '../../src/api/list-relationships';
import { createListEntityVersionsHandler } from '../../src/api/list-versions';
import { createReadEntityHandler } from '../../src/api/read-entity';
import { createReadRelationshipHandler } from '../../src/api/read-relationship';
import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
import {
   relationshipSchema,
   relationshipsPageSchema,
} from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { deleteEntity } from '../../src/repository/entity-deletion';
import { createRelationship } from '../../src/repository/relationships';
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
         state: 'locked',
         relatedEntity: { displayName: 'Secret task' },
      });
      expect(locked).not.toHaveProperty('anchoredText');
      expect(await readLink(linkId)).not.toHaveProperty('anchoredText');

      await turnTasksOn(owner);
      expect((await listLinks(noteId))[0]?.anchoredText).toBe('secret words');
      expect((await readLink(linkId)).anchoredText).toBe('secret words');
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

      expect((await readLink(linkId)).anchoredText).toBe('secret words');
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
      expect(item).toMatchObject({ id: linkId, state: 'unknown' });
      expect(item).not.toHaveProperty('anchoredText');
      expect(item).not.toHaveProperty('mark');
      expect(item).not.toHaveProperty('attention');
   });
});
```

**Verify:** with only the first group in the file, integration synergy is **212**. Commit:

```bash
git add -A && git commit -m "feat(synergy): a locked module does not answer about its entities"
```

## Step 2.4 — Hide the words of a locked target

> **What and why:** `toRelationship` always copied `anchoredText`, so a link into a locked task showed words from that task. A locked target may show its name, type and status only ([[D113]]).

File: `SYN/src/api/relationship.ts`. `toRelationship` is not exported any more, so each caller must go through a function that decides the target's state first. Replace `toRelationshipWithMembers` with the two functions after it:

```ts
/**
 * Maps a relationships row to the Relationship the API returns. `anchoredText`
 * is content of the target, so a `locked` or `unknown` target leaves it out:
 * those show name, type and status only (D113, D324).
 * @param targetState Left out for a list, which has no target
 */
function toRelationship(
   row: RelationshipRow,
   targetState?: RelationshipState,
): Relationship {
   const showsTargetContent =
      targetState === 'live' || targetState === 'deleted';

   return {
      id: row.id,
      role: row.role,
      fromId: row.fromId,
      toId: row.toId ?? undefined,
      parentId: row.parentId ?? undefined,
      position: row.position ?? undefined,
      type: row.type,
      label: row.label ?? undefined,
      toVersion: row.toVersion ?? undefined,
      toRevision: row.toRevision ?? undefined,
      anchoredText: showsTargetContent
         ? (row.anchoredText ?? undefined)
         : undefined,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}
```

```ts
/**
 * Reads the targets of these rows in one query, and answers a function that
 * maps each row to the Relationship this caller may see. For one row, use
 * readRelationshipBody.
 */
export async function createRelationshipMapper(
   tx: RlsTx,
   rows: ReadonlyArray<RelationshipRow>,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<(row: RelationshipRow) => Relationship> {
   const targets = await listEntitiesByIds(
      tx,
      rows.flatMap(({ toId }) => toId ?? []),
   );
   const targetsById = new Map(targets.map((target) => [target.id, target]));

   return (row) =>
      toRelationship(
         row,
         row.toId === null
            ? undefined
            : decideRelationshipState(
                 targetsById.get(row.toId),
                 linkableTypes,
                 enabledFeatures,
              ),
      );
}
```

```ts
/** Reads one row's target and maps the row to the Relationship this caller may see */
export async function readRelationshipBody(
   tx: RlsTx,
   row: RelationshipRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<Relationship> {
   const mapRelationship = await createRelationshipMapper(
      tx,
      [row],
      linkableTypes,
      enabledFeatures,
   );

   return mapRelationship(row);
}
```

```ts
/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its related entity for this caller, that entity's name, type
 * and status (never its content), and the relationship's staleness.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
export function toEntityRelationship(
   { relationship, relatedEntity, kind }: EntityRelationshipRow,
   target: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): EntityRelationship {
   // Decided for the target, which for `direction=in` is not the related entity
   const targetState = decideRelationshipState(
      target,
      linkableTypes,
      enabledFeatures,
   );
   const staleness = decideRelationshipStaleness({
      kind,
      state: targetState,
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
      target,
   });
   return {
      ...toRelationship(relationship, targetState),
      state: decideRelationshipState(
         relatedEntity,
         linkableTypes,
         enabledFeatures,
      ),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
      },
   };
}
```

Details to know:

- **`createRelationshipMapper` answers a function,** so a list with 30 members costs one query and not 30.
- **`target` is a parameter of `toEntityRelationship`.** For `direction=in` the listed entity is the target, and `relatedEntity` is the source.

File: `SYN/src/api/read-relationship.ts`. The whole file:

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { RelationshipWithMembers } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { getLiveRelationshipDetail } from '../repository/relationships';
import {
   createRelationshipMapper,
   type RelationshipRouteParams,
} from './relationship';

/**
 * `GET /api/synergy/relationships/:id`: one live relationship. A list comes
 * with its live members in position order; a solo and a member have no
 * `members`. A relationship into a module the caller lacks still answers, but
 * without `anchoredText` (D324). A malformed id, a missing or deleted
 * relationship and another user's id all answer 404 (D282).
 */
export function createReadRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleReadRelationship({
      tx,
      params,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const found = await getLiveRelationshipDetail(tx, id);
      if (!found) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const { relationship, members } = found;
      const mapRelationship = await createRelationshipMapper(
         tx,
         [relationship, ...(members ?? [])],
         linkableTypes,
         await readEnabledFeatures(),
      );
      const body: RelationshipWithMembers = {
         ...mapRelationship(relationship),
         members: members?.map(mapRelationship),
      };

      return Response.json(body);
   };
}
```

File: `SYN/src/api/update-relationship.ts`:

```diff
@@ -14,5 +14,8 @@ import { updateRelationship } from '../repository/relationships';
 import { identifyActor } from './actor';
 import { createSynergyErrorResponse } from './error-response';
-import { toRelationship, type RelationshipRouteParams } from './relationship';
+import {
+   readRelationshipBody,
+   type RelationshipRouteParams,
+} from './relationship';
 
 /**
@@ -50,4 +53,5 @@ export function createUpdateRelationshipHandler(
 
       try {
+         const enabledFeatures = await readEnabledFeatures();
          const row = await updateRelationship(tx, {
             relationshipId: id,
@@ -55,8 +59,10 @@ export function createUpdateRelationshipHandler(
             actor: identifyActor(caller),
             linkableTypes,
-            enabledFeatures: await readEnabledFeatures(),
+            enabledFeatures,
          });
 
-         return Response.json(toRelationship(row));
+         return Response.json(
+            await readRelationshipBody(tx, row, linkableTypes, enabledFeatures),
+         );
       } catch (error) {
          return createSynergyErrorResponse(error);
```

File: `SYN/src/api/move-relationship-snapshot.ts`:

```diff
@@ -14,5 +14,8 @@ import { moveRelationshipSnapshot } from '../repository/relationships';
 import { identifyActor } from './actor';
 import { createSynergyErrorResponse } from './error-response';
-import { toRelationship, type RelationshipRouteParams } from './relationship';
+import {
+   readRelationshipBody,
+   type RelationshipRouteParams,
+} from './relationship';
 
 /**
@@ -51,4 +54,5 @@ export function createMoveRelationshipSnapshotHandler(
 
       try {
+         const enabledFeatures = await readEnabledFeatures();
          const row = await moveRelationshipSnapshot(tx, {
             relationshipId: id,
@@ -56,8 +60,10 @@ export function createMoveRelationshipSnapshotHandler(
             actor: identifyActor(caller),
             linkableTypes,
-            enabledFeatures: await readEnabledFeatures(),
+            enabledFeatures,
          });
 
-         return Response.json(toRelationship(row));
+         return Response.json(
+            await readRelationshipBody(tx, row, linkableTypes, enabledFeatures),
+         );
       } catch (error) {
          return createSynergyErrorResponse(error);
```

File: `SYN/src/api/create-relationship.ts`. A repeated `POST` answers the stored row, so it must hide the words too:

```diff
@@ -31,5 +31,5 @@ import { identifyActor } from './actor';
 import { createSynergyErrorResponse } from './error-response';
 import { hashRequest, readIdempotencyKey } from './idempotency';
-import { toRelationship, toRelationshipWithMembers } from './relationship';
+import { createRelationshipMapper, readRelationshipBody } from './relationship';
 import {
    matchesListCreate,
@@ -195,5 +195,17 @@ async function createSoloOrReplay(
    });
 
-   return result.ok ? { ok: true, body: toRelationship(result.row) } : result;
+   if (!result.ok) {
+      return result;
+   }
+
+   return {
+      ok: true,
+      body: await readRelationshipBody(
+         tx,
+         result.row,
+         linkableTypes,
+         await readEnabledFeatures(),
+      ),
+   };
 }
 
@@ -221,10 +233,23 @@ async function createListOrReplay(
    });
 
-   return result.ok
-      ? {
-           ok: true,
-           body: toRelationshipWithMembers(result.row.list, result.row.members),
-        }
-      : result;
+   if (!result.ok) {
+      return result;
+   }
+
+   const { list, members } = result.row;
+   const mapRelationship = await createRelationshipMapper(
+      tx,
+      [list, ...members],
+      linkableTypes,
+      await readEnabledFeatures(),
+   );
+
+   return {
+      ok: true,
+      body: {
+         ...mapRelationship(list),
+         members: members.map(mapRelationship),
+      },
+   };
 }
 
@@ -248,4 +273,16 @@ async function createMemberOrReplay(
    });
 
-   return result.ok ? { ok: true, body: toRelationship(result.row) } : result;
+   if (!result.ok) {
+      return result;
+   }
+
+   return {
+      ok: true,
+      body: await readRelationshipBody(
+         tx,
+         result.row,
+         linkableTypes,
+         await readEnabledFeatures(),
+      ),
+   };
 }
```

A second call to `readEnabledFeatures()` costs nothing: the guard runs that query at most once for each request.

File: `SYN/src/server.ts`. Export `createReadRelationshipHandler` in place of `readRelationshipHandler`.

File: `apps/app/src/app/api/synergy/relationships/[id]/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import {
   createReadRelationshipHandler,
   createUpdateRelationshipHandler,
   deleteRelationshipHandler,
} from '@sidekick/synergy/server';

/** Reads one relationship; a list comes with its members in order (see createReadRelationshipHandler) */
export const GET = withApiGuard(createReadRelationshipHandler(LINKABLE_TYPES));

/** Changes a relationship's label, type or `attached` flag (see createUpdateRelationshipHandler) */
export const PATCH = withApiGuard(
   createUpdateRelationshipHandler(LINKABLE_TYPES),
   {
      lockUser: true,
   },
);

/** Deletes a relationship; a repeat answers 200 again (see deleteRelationshipHandler) */
export const DELETE = withApiGuard(deleteRelationshipHandler, {
   lockUser: true,
});
```

Two older tests call the renamed handler:

```diff
@@ -12,5 +12,5 @@ import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
 import { createListRelationshipsHandler } from '../../src/api/list-relationships';
 import { createReadEntityHandler } from '../../src/api/read-entity';
-import { readRelationshipHandler } from '../../src/api/read-relationship';
+import { createReadRelationshipHandler } from '../../src/api/read-relationship';
 import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
 import { entityReadSchema } from '../../src/contracts/entity';
@@ -65,5 +65,7 @@ const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
 });
 const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
-const READ_RELATIONSHIP = withApiGuard(readRelationshipHandler);
+const READ_RELATIONSHIP = withApiGuard(
+   createReadRelationshipHandler(LINKABLE_TYPES),
+);
 const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
 const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
```

```diff
@@ -11,5 +11,5 @@ import { createCreateRelationshipHandler } from '../../src/api/create-relationsh
 import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
 import { createListRelationshipsHandler } from '../../src/api/list-relationships';
-import { readRelationshipHandler } from '../../src/api/read-relationship';
+import { createReadRelationshipHandler } from '../../src/api/read-relationship';
 import {
    relationshipSchema,
@@ -49,5 +49,5 @@ const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
    lockUser: true,
 });
-const GET = withApiGuard(readRelationshipHandler);
+const GET = withApiGuard(createReadRelationshipHandler(LINKABLE_TYPES));
 const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
 const GET_ENTITY_RELATIONSHIPS = withApiGuard(
```

## Verify step 2

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 216**, sandbox-notes 63, sandbox-tasks 11. (The file above gives 217, because step 6 adds one more test to it.) Run the closing check. The commits are `feat(synergy): hide the words of a locked target` and `test(synergy): cover an entity whose type nobody registers`.

**Break it once.** In `SYN/src/api/list-versions.ts`, delete the call to `requireLiveEntity`. Run `pnpm test:integration --filter=@sidekick/synergy`. Four tests fail: the three for `GET versions` in `locked-entities.test.ts`, and the 404 test in `list-versions.test.ts`, because this call is now also the check that the entity exists. Put the call back.

---

# Step 3 — Tables that can delete

**Goal:** the app can set `deleted_at` on its own notes and tasks, and the outbox accepts the event `entity.deleted`.

## Step 3.1 — A policy that permits the soft delete

> **What and why:** the old policy had `deleted_at IS NULL` in `USING`, and that refused the soft delete itself.

1. `UPDATE sandbox_notes SET deleted_at = now() WHERE id = …` finds the live row. `USING` accepts it.
2. The `WHERE` reads the table, so PostgreSQL also demands that you can still see the new version of the row.
3. The new version has a `deleted_at`, so `USING` rejects it: "new row violates row-level security policy".

`WITH CHECK` had no `deleted_at` term, but that did not help, because the `USING` rule applies as well. So now RLS answers only "whose row is this?", and each query answers "is it live?".

File: `packages/features/_sandbox/notes/src/db/schema/notes.ts`:

```ts
import { sql } from 'drizzle-orm';
import { jsonb, pgPolicy, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

/**
 * One row per sandbox note. Its id is its entity's id in Synergy's
 * entity_index, enforced by a deferrable foreign key (migration 0001).
 *
 * Delete model: soft delete, tombstones hidden. Every query asks for live rows,
 * and a trigger freezes a deleted note; nothing restores it.
 */
export const sandboxNotes = pgTable(
   'sandbox_notes',
   {
      // Client-generated, and the same id as the note's entity_index row.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      title: text('title').notNull(),
      // A Tiptap document as JSON. The save route validates its shape.
      body: jsonb('body').notNull(),
      ...timestamps,
      ...tombstone,
   },
   (self) => [
      // Own rows, tombstones included. A deleted_at term here would refuse the
      // soft delete itself: when an UPDATE reads the table, Postgres applies
      // USING to the new row too. nullif: a pooled connection reads the setting
      // back as '', and ''::uuid would throw.
      pgPolicy('sandbox_notes_own_rows', {
         for: 'all',
         using: sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`,
         withCheck: sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`,
      }),
   ],
);
```

File: `packages/features/_sandbox/tasks/src/db/schema/tasks.ts`:

```ts
import { sql } from 'drizzle-orm';
import { boolean, pgPolicy, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

/**
 * One row per sandbox task. Its id is its entity's id in Synergy's
 * entity_index, enforced by a deferrable foreign key (migration 0001).
 *
 * Delete model: soft delete, tombstones hidden. Every query asks for live rows,
 * and a trigger freezes a deleted task; nothing restores it.
 */
export const sandboxTasks = pgTable(
   'sandbox_tasks',
   {
      // Client-generated, and the same id as the task's entity_index row.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      title: text('title').notNull(),
      done: boolean('done').notNull().default(false),
      ...timestamps,
      ...tombstone,
   },
   (self) => [
      // Own rows, tombstones included. A deleted_at term here would refuse the
      // soft delete itself: when an UPDATE reads the table, Postgres applies
      // USING to the new row too. nullif: a pooled connection reads the setting
      // back as '', and ''::uuid would throw.
      pgPolicy('sandbox_tasks_own_rows', {
         for: 'all',
         using: sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`,
         withCheck: sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`,
      }),
   ],
);
```

> [!warning] A copied name compiles
> Pratik copied the policy from notes and left its name: `sandbox_notes_own_rows` on the table `sandbox_tasks`. It protected the rows correctly, so every test passed. The name had to be corrected with a second migration, because the first was already applied ([[D280]]).

## Step 3.2 — Every query asks for live rows

File: `packages/features/_sandbox/notes/src/server.ts`:

```ts
/**
 * Reads the caller's live note for an id, as the API returns it. Row-level
 * security hides other users' notes and the query leaves out deleted ones, so
 * a missing, a foreign and a deleted note look the same: `undefined`.
 */
async function findNote(tx: RlsTx, id: string): Promise<Note | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxNotes)
      .where(and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)));

   if (!row || !entity) {
      return undefined;
   }

   return toNote(row, entity.contentSeq);
}
```

```ts
/**
 * Bumps the note's entity in Synergy and updates the note. Throws SynergyError
 * `not_found` when the caller has no such live note, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateNote(
   tx: RlsTx,
   caller: ApiCaller,
   id: string,
   request: SaveNoteRequest,
): Promise<Note> {
   const { title, body, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntityContent(tx, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const [updatedNote] = await tx
      .update(sandboxNotes)
      .set({
         title,
         body,
         updatedAt: sql`now()`,
      })
      .where(and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)))
      .returning();

   // The entity is live but the note isn't: the error response rolls back the
   // entity's bump (D268)
   if (!updatedNote) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return toNote(updatedNote, savedEntity.contentSeq);
}
```

File: `packages/features/_sandbox/tasks/src/server.ts`:

```ts
/**
 * Reads the caller's live task for an id, as the API returns it. Row-level
 * security hides other users' tasks and the query leaves out deleted ones,
 * so a missing, a foreign and a deleted task look the same: undefined
 */
async function findTask(tx: RlsTx, id: string): Promise<Task | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxTasks)
      .where(and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)));

   if (!row || !entity) {
      return undefined;
   }

   return toTask(row, entity.contentSeq);
}
```

```ts
/**
 * Bumps the task's entity in Synergy and updates the task. Throws SynergyError
 * `not_found` when the caller has no such live task, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateTask(
   tx: RlsTx,
   caller: ApiCaller,
   id: string,
   request: SaveTaskRequest,
): Promise<Task> {
   const { title, done, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntityContent(tx, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const [updatedTask] = await tx
      .update(sandboxTasks)
      .set({
         title,
         done,
         updatedAt: sql`now()`,
      })
      .where(and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)))
      .returning();

   // The entity is live but the task isn't: the error response rolls back the
   // entity's bump (D268)
   if (!updatedTask) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return toTask(updatedTask, savedEntity.contentSeq);
}
```

The cost of the new policy: a query that forgets `isNull(deletedAt)` shows deleted rows, where the policy hid them before. The trigger still freezes a deleted row, so such a query could show one but not change it.

## Step 3.3 — The outbox kind

File: `SYN/src/db/schema/outbox.ts`:

```ts
/**
 * Every kind of event Synergy writes. Keys only (D201). Each lesson adds the
 * events for what it builds, from the overview's list.
 */
export const OUTBOX_EVENT_KINDS = [
   'entity.created',
   'entity.content_saved',
   'entity.version_bumped',
   'entity.status_changed',
   'entity.deleted',
   'relationship.created',
   'relationship.updated',
   'relationship.attached',
   'relationship.detached',
   'relationship.deleted',
   'relationship.snapshot_moved',
   'relationship.anchor_removed',
   'relationship.anchor_restored',
] as const;
```

File: `SYN/src/repository/outbox.ts`:

```diff
@@ -37,4 +37,5 @@ interface Snapshot {
 interface OutboxPayloads {
    'entity.created': { provider: string; type: string };
+   'entity.deleted': { provider: string; type: string };
    'entity.content_saved': { contentSeq: number };
    'entity.version_bumped': { version: number };
```

## Step 3.4 — The migrations

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=entity_deleted_event
```

`SYN/src/db/migrations/0024_entity_deleted_event.sql` must only replace the CHECK:

```sql
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'entity.deleted', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted', 'relationship.snapshot_moved', 'relationship.anchor_removed', 'relationship.anchor_restored'));
```

The two policy migrations ask a question, and Turbo blocks the arrow keys, so run them from their package folders. The prompt says "column", but it means the policy. Choose **create**, not rename. (The brackets start a subshell, so you stay in the repo root.)

```bash
(cd packages/features/_sandbox/notes && pnpm exec dotenv -e ../../../../.env.local -- drizzle-kit generate --name=own_rows_policy)
(cd packages/features/_sandbox/tasks && pnpm exec dotenv -e ../../../../.env.local -- drizzle-kit generate --name=own_rows_policy)
```

`packages/features/_sandbox/notes/src/db/migrations/0002_own_rows_policy.sql`:

```sql
DROP POLICY "sandbox_notes_own_live_rows" ON "sandbox_notes" CASCADE;--> statement-breakpoint
CREATE POLICY "sandbox_notes_own_rows" ON "sandbox_notes" AS PERMISSIVE FOR ALL TO public USING ("sandbox_notes"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("sandbox_notes"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);
```

`packages/features/_sandbox/tasks/src/db/migrations/0002_own_rows_policy.sql` as merged has the wrong name from the warning above:

```sql
DROP POLICY "sandbox_tasks_own_live_rows" ON "sandbox_tasks" CASCADE;--> statement-breakpoint
CREATE POLICY "sandbox_notes_own_rows" ON "sandbox_tasks" AS PERMISSIVE FOR ALL TO public USING ("sandbox_tasks"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("sandbox_tasks"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);
```

If your `tasks.ts` has the correct name, your `0002` has it too, and you don't need `0003`. Pratik corrected the name in `tasks.ts` and generated `0003`, this time with the answer **rename**:

```bash
(cd packages/features/_sandbox/tasks && pnpm exec dotenv -e ../../../../.env.local -- drizzle-kit generate --name=rename_own_rows_policy)
```

```sql
ALTER POLICY "sandbox_notes_own_rows" ON "sandbox_tasks" RENAME TO "sandbox_tasks_own_rows";
```

```bash
pnpm db:migrate
```

## Step 3.5 — The catalog test

Written by the coach. A "tombstones hidden" table must now have no `deleted_at` in its policy. File: `packages/foundation/core/tests/integration/catalog.test.ts` (the first change is from step 1.3):

```diff
@@ -25,5 +25,4 @@ const TABLES: Readonly<Record<string, DeleteModel>> = {
    outbox: 'hard delete',
    idempotency_keys: 'hard delete',
-   entity_mentions: 'hard delete',
    relationship_types: 'hard delete',
    relationships: 'tombstones visible',
@@ -111,5 +110,7 @@ describe('the database catalog', () => {
                expect(triggerFunctions).toContain('enforce_soft_delete');
                expect(triggerFunctions).toContain('block_update_on_deleted');
-               expect(hidesTombstones).toBe(true);
+               // The queries hide them. A policy that did would refuse the
+               // soft delete itself (lesson 11)
+               expect(hidesTombstones).toBe(false);
                break;
             case 'tombstones visible':
```

## Verify step 3

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: the counts don't change (core 41, synergy 216, sandbox-notes 63, sandbox-tasks 11). Run the closing check, then commit:

```bash
git add -A && git commit -m "feat(sandbox): let the app soft-delete its notes and tasks"
```

---

# Step 4 — Delete an entity

**Goal:** `DELETE /api/sandbox/notes/:id` and `DELETE /api/sandbox/tasks/:id`. A live reference refuses the delete. The entity's own links go with it.

## Step 4.1 — The refusal

File: `SYN/src/contracts/errors.ts`. At the end of `SYNERGY_ERROR_CODE` (the second line is from step 5):

```ts
   DELETE_BLOCKED: 'delete_blocked',
   SAVE_CONFLICT: 'save_conflict',
```

At the end of `SYNERGY_ERROR_STATUS`:

```ts
   [SYNERGY_ERROR_CODE.DELETE_BLOCKED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.SAVE_CONFLICT]: HTTP_STATUS.CONFLICT,
```

At the end of the file:

```ts
/**
 * The body of 409 `delete_blocked`: live references still point at the entity.
 * `referencedBy` is how many entities hold one; an entity with several counts
 * once (D308).
 */
export const deleteBlockedBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.DELETE_BLOCKED),
   referencedBy: z.int().positive(),
});
```

```ts
/** The body of 409 `delete_blocked` */
export interface DeleteBlockedBody extends z.infer<
   typeof deleteBlockedBodySchema
> {}
```

File: `SYN/src/contracts/index.ts`. The export block from `./errors`, final (the three `saveConflict` names are from step 5):

```ts
export {
   SYNERGY_ERROR_CODE,
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
   supersedeConfirmationBodySchema,
   type SupersedeConfirmationBody,
   anchorReferencedBodySchema,
   type AnchorReferencedBody,
   deleteBlockedBodySchema,
   type DeleteBlockedBody,
   saveConflictBodySchema,
   type SaveConflict,
   type SaveConflictBody,
} from './errors';
```

## Step 4.2 — Count the referencers, remove the outgoing links

File: `SYN/src/repository/relationships.ts`. Export `countReferencers`, with its new JSDoc:

```ts
/**
 * How many entities hold a live reference to an entity: the entities that
 * superseding it would mark `urgent` (lesson 7), and that block its delete.
 * Associations are left out, and an entity with several references to it
 * counts once.
 */
export async function countReferencers(
   tx: RlsTx,
   entityId: string,
): Promise<number> {
   const { referencers } = requireRow(
      await tx
         .select({ referencers: countDistinct(relationships.fromId) })
         .from(relationships)
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.toId, entityId),
               isNull(relationships.deletedAt),
               eq(relationshipTypes.kind, 'reference'),
            ),
         ),
   );

   return referencers;
}
```

Add below `removeAnchoredAssociations`:

```ts
/** What removeOutgoingRelationships needs */
export interface RemoveOutgoingRelationshipsPayload {
   /** The deleted entity */
   entityId: string;
   /** Who deleted the entity */
   actor: Actor;
}
```

```ts
/**
 * Tombstones every live relationship from a deleted entity in one batch. A
 * list and its members share the source, so one UPDATE covers them all.
 * `attached` and `mentioned` stay as they were, because the content did not
 * change. The entity's status stays too, so this does not finish each removal
 * with completeRelationshipRemoval: a deleted entity never becomes active again.
 */
export const removeOutgoingRelationships = withUserLock(
   async function removeOutgoingRelationships(
      tx: RlsTx,
      payload: RemoveOutgoingRelationshipsPayload,
   ): Promise<void> {
      const { entityId, actor } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            ...createTombstone(randomUUID()),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: 'entity_deleted',
         })
         .where(
            and(
               eq(relationships.fromId, entityId),
               isNull(relationships.deletedAt),
            ),
         )
         .returning();

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );
   },
);
```

The two functions look in opposite directions. `countReferencers` counts the links **into** the entity: "who depends on me?" `removeOutgoingRelationships` removes the links **out of** it: "on whom do I depend?" Example: A cites B, and B cites C. If B could be deleted, only "B cites C" would go. "A cites B" belongs to A.

## Step 4.3 — `deleteEntity`

File: `SYN/src/repository/entity-deletion.ts` (new):

```ts
import { eq, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { entityIndex } from '../db/schema/entity-index';
import { toActorColumns, type Actor } from './actor';
import { getEntity } from './entities';
import { SynergyError } from './errors';
import { recordEvent } from './outbox';
import { countReferencers, removeOutgoingRelationships } from './relationships';

/** What deleteEntity needs to delete an entity */
export interface DeleteEntityPayload {
   /** The id of the entity */
   id: string;
   /** The key of the provider that deletes it, such as `sandbox-notes` */
   provider: string;
   /** The provider's key for the entity's type, such as `note` */
   type: string;
   /** Who is deleting it */
   actor: Actor;
}

/**
 * Deletes an entity: it becomes a tombstone, and its live outgoing
 * relationships go with it (removeOutgoingRelationships). The provider calls it
 * in the transaction that soft-deletes its own row. Under the user lock:
 *
 * 1. The entity must be this provider's and of this type, so a notes route
 *    can't delete a task.
 * 2. An entity that is already deleted stays as it is and records nothing (D309).
 * 3. A live reference to it refuses the delete. Associations never do; they
 *    stay live and show the entity's name with the state `deleted`.
 *
 * Its status does not change. Throws SynergyError `not_found`, or
 * `delete_blocked` with `referencedBy`.
 */
export const deleteEntity = withUserLock(async function deleteEntity(
   tx: RlsTx,
   payload: DeleteEntityPayload,
): Promise<void> {
   const { id, provider, type, actor } = payload;

   const entity = await getEntity(tx, id, { includeDeleted: true });
   if (entity?.provider !== provider || entity.type !== type) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const alreadyDeleted = entity.deletedAt !== null;
   if (alreadyDeleted) {
      return;
   }

   const referencedBy = await countReferencers(tx, id);
   if (referencedBy > 0) {
      throw new SynergyError(SYNERGY_ERROR_CODE.DELETE_BLOCKED, {
         referencedBy,
      });
   }

   await tx
      .update(entityIndex)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(eq(entityIndex.id, id));

   await recordEvent(tx, {
      kind: 'entity.deleted',
      subjectId: id,
      actor,
      payload: { provider, type },
   });

   await removeOutgoingRelationships(tx, { entityId: id, actor });
});
```

Details to know:

- **The user lock prevents a race.** In tab A you delete a task. In tab B you save a note that cites it. Without the lock, A counts zero references, B creates one, and both commit: a live reference then points at a deleted task. With the lock, the second one waits and then sees what the first one did. Lesson 13 tests this with two connections.
- **The early return for a repeat is necessary.** The trigger refuses every update of a tombstone, so a second `UPDATE` would throw.
- **The entity has no deletion batch id.** It is one row, so there is nothing to group. Its links share one batch and the reason `entity_deleted`.

File: `SYN/src/server.ts`. At the end:

```ts
export {
   deleteEntity,
   type DeleteEntityPayload,
} from './repository/entity-deletion';
```

`removeOutgoingRelationships` is not exported there, so no provider can call it on an entity that stays live.

## Step 4.4 — The two routes

File: `packages/features/_sandbox/notes/src/server.ts`. Add above `LINKABLE_TYPES`:

```ts
/**
 * `DELETE /api/sandbox/notes/:id`: deletes a note and its entity in Synergy, with
 * the entity's outgoing links. Answers 200 with no body, and 200 again for a
 * note that is already deleted (D309). Answers 404 when there's no such note for
 * the caller, or 409 `delete_blocked` while a live reference points at it.
 */
export const deleteNoteHandler: ApiHandler<NoteRouteParams> =
   async function deleteNote({ tx, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await deleteEntity(tx, {
            id,
            provider: FEATURE_KEY,
            type: ENTITY_TYPE.NOTE,
            actor: identifyActor(caller),
         });

         // Only a live row: the trigger refuses to update a tombstone, so a
         // repeated delete must match nothing
         await tx
            .update(sandboxNotes)
            .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
               and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)),
            );

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
```

File: `packages/features/_sandbox/tasks/src/server.ts`:

```ts
/**
 * `DELETE /api/sandbox/tasks/:id`: deletes a task and its entity in Synergy, with
 * the entity's outgoing links. Answers 200 with no body, and 200 again for a
 * task that is already deleted (D309). Answers 404 when there's no such task for
 * the caller, or 409 `delete_blocked` while a live reference points at it.
 */
export const deleteTaskHandler: ApiHandler<TaskRouteParams> =
   async function deleteTask({ tx, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await deleteEntity(tx, {
            id,
            provider: FEATURE_KEY,
            type: ENTITY_TYPE.TASK,
            actor: identifyActor(caller),
         });

         // Only a live row: the trigger refuses to update a tombstone, so a
         // repeated delete must match nothing
         await tx
            .update(sandboxTasks)
            .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
               and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)),
            );

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
```

File: `apps/app/src/app/api/sandbox/notes/[id]/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import {
   createSaveNoteHandler,
   deleteNoteHandler,
} from '@sidekick/sandbox-notes/server';

/** Saves a note, refusing a stale save with 409 (see createSaveNoteHandler) */
export const PUT = withApiGuard(createSaveNoteHandler(LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});

/** Deletes a note, unless a live reference points at it (see deleteNoteHandler) */
export const DELETE = withApiGuard(deleteNoteHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
```

File: `apps/app/src/app/api/sandbox/tasks/[id]/route.ts` (`saveTaskHandler` is `saveTask` until step 6):

```ts
import { withApiGuard } from '@sidekick/core/api';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import {
   deleteTaskHandler,
   saveTaskHandler,
} from '@sidekick/sandbox-tasks/server';

/** Saves a task, refusing a stale save with 409 (see saveTaskHandler) */
export const PUT = withApiGuard(saveTaskHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});

/** Deletes a task, unless a live reference points at it (see deleteTaskHandler) */
export const DELETE = withApiGuard(deleteTaskHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
```

## Step 4.5 — The delete tests

Written by the coach. File: `packages/features/_sandbox/notes/tests/integration/delete-note.test.ts` (new):

```ts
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
               state: 'deleted',
               relatedEntity: expect.objectContaining({
                  displayName: 'Fix sink',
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
```

File: `packages/features/_sandbox/tasks/tests/integration/tasks.test.ts`. All changes of this lesson: the two delete tests of this step, and from step 6 the handler names and the last test:

```diff
@@ -9,5 +9,9 @@ import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 import { ENTITY_TYPE, FEATURE_KEY } from '../../src';
 import { taskSchema } from '../../src/contracts';
-import { createTask, saveTask } from '../../src/server';
+import {
+   createTaskHandler,
+   deleteTaskHandler,
+   saveTaskHandler,
+} from '../../src/server';
 import { signInAs } from '../helpers';
 
@@ -27,6 +31,26 @@ const notEntitled = randomUUID();
 
 // The same guard options as apps/app's route files
-const POST = withApiGuard(createTask, { feature: FEATURE_KEY, lockUser: true });
-const PUT = withApiGuard(saveTask, { feature: FEATURE_KEY, lockUser: true });
+const POST = withApiGuard(createTaskHandler, {
+   feature: FEATURE_KEY,
+   lockUser: true,
+});
+const PUT = withApiGuard(saveTaskHandler, {
+   feature: FEATURE_KEY,
+   lockUser: true,
+});
+
+const DELETE = withApiGuard(deleteTaskHandler, {
+   feature: FEATURE_KEY,
+   lockUser: true,
+});
+
+function remove(id: string) {
+   return DELETE(
+      new Request(`http://localhost/api/sandbox/tasks/${id}`, {
+         method: 'DELETE',
+      }),
+      { params: Promise.resolve({ id }) },
+   );
+}
 
 function create(id: string, title = 'First task', done = false) {
@@ -283,3 +307,60 @@ describe('tasks routes', () => {
       expect(await storedTask(id)).toBeUndefined();
    });
+
+   it('deletes a task and its entity, and a repeat writes nothing more', async () => {
+      signInAs(owner);
+      const id = randomUUID();
+      await create(id);
+
+      expect((await remove(id)).status).toBe(200);
+      expect((await remove(id)).status).toBe(200);
+
+      const [row] = await testAdminDb`
+         SELECT
+            task.deleted_at IS NOT NULL AS task,
+            entity.deleted_at IS NOT NULL AS entity
+         FROM sandbox_tasks task JOIN entity_index entity ON entity.id = task.id
+         WHERE task.id = ${id}
+      `;
+      expect(row).toEqual({ task: true, entity: true });
+      expect(await eventKinds(id)).toEqual([
+         'entity.created',
+         'entity.deleted',
+      ]);
+      expect((await save(id, 'Back', false, 0)).status).toBe(404);
+   });
+
+   it('answers 404 when another user deletes the task', async () => {
+      signInAs(owner);
+      const id = randomUUID();
+      await create(id);
+
+      signInAs(otherEntitled);
+
+      expect((await remove(id)).status).toBe(404);
+   });
+
+   it('answers 403 to a save and a delete once the module is off', async () => {
+      const revoked = randomUUID();
+      await testAuthDb`
+         INSERT INTO auth.users (id, email)
+         VALUES (${revoked}, 'task-revoked@example.com')
+      `;
+      await testAdminDb`
+         INSERT INTO user_feature_entitlements (user_id, feature_key)
+         VALUES (${revoked}, ${FEATURE_KEY})
+      `;
+      signInAs(revoked);
+      const id = randomUUID();
+      await create(id);
+      await testAdminDb`
+         DELETE FROM user_feature_entitlements WHERE user_id = ${revoked}
+      `;
+
+      expect((await save(id, 'Off', true, 0)).status).toBe(403);
+      expect((await remove(id)).status).toBe(403);
+
+      expect(await storedTask(id)).toMatchObject({ title: 'First task' });
+      expect(await eventKinds(id)).toEqual(['entity.created']);
+   });
 });
```

## Verify step 4

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, synergy 216, **sandbox-notes 75, sandbox-tasks 13** (14 with the last test, from step 6). Run the closing check, then commit:

```bash
git add -A && git commit -m "feat(synergy): delete an entity and its outgoing links"
```

---

# Step 5 — A save names the links it can't create

**Goal:** a delete in one tab must not break autosave in another tab ([[D320]]).

1. You type "@Fix sink" in tab A, and delete that task in tab B.
2. Tab A saves. Before this step the answer was 404, which looks like "this note does not exist", and each later autosave failed the same way.
3. Now the answer is 409 `save_conflict`, and it names the link. The editor can turn that mark into plain text and save again, so no typing is lost.

## Step 5.1 — The contract

File: `SYN/src/contracts/errors.ts`. The code and its status are the second lines in step 4.1. At the end of the file:

```ts
/**
 * The body of 409 `save_conflict`: the save declares links it can't create,
 * because the entity at the other end is locked or deleted (D320). One item for
 * each link, so an editor can turn those marks into plain text and save again.
 */
export const saveConflictBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.SAVE_CONFLICT),
   conflicts: z
      .array(
         z.object({
            relationshipId: z.uuid(),
            reason: z.enum(['locked', 'target_deleted', 'source_deleted']),
         }),
      )
      .min(1),
});
```

```ts
/** The body of 409 `save_conflict` */
export interface SaveConflictBody extends z.infer<
   typeof saveConflictBodySchema
> {}
```

```ts
/** One link a save can't create, and why */
export type SaveConflict = SaveConflictBody['conflicts'][number];
```

## Step 5.2 — The pure decision

File: `SYN/src/repository/save-conflict-plan.ts` (new):

```ts
import type { SaveConflict } from '../contracts/errors';
import type { RelationshipState } from '../contracts/relationship-state';

/** A link a save declares, seen from the saved entity */
export interface DeclaredRelationship {
   /** The link's id */
   relationshipId: string;
   /** Which end the other entity is: the save itself is the other one */
   otherEnd: 'source' | 'target';
   /** What the other entity looks like to the caller */
   otherEndState: RelationshipState;
}

function decideConflictReason({
   otherEnd,
   otherEndState,
}: DeclaredRelationship): SaveConflict['reason'] | undefined {
   if (otherEndState === 'locked') {
      return 'locked';
   }

   if (otherEndState === 'deleted') {
      return otherEnd === 'target' ? 'target_deleted' : 'source_deleted';
   }

   return undefined;
}

/**
 * Decides which declared links a save can't create because of the entity at
 * their other end (D320), with no database access. A link to an entity the
 * caller can't see (`unknown`) is no conflict: creating it answers 404, so a
 * response never says whether another user's id exists.
 */
export function decideSaveConflicts(
   declaredRelationships: ReadonlyArray<DeclaredRelationship>,
): SaveConflict[] {
   return declaredRelationships.flatMap((declared) => {
      const reason = decideConflictReason(declared);

      return reason
         ? [{ relationshipId: declared.relationshipId, reason }]
         : [];
   });
}
```

Written by the coach: `SYN/src/repository/save-conflict-plan.test.ts` (new):

```ts
import { describe, expect, it } from 'vitest';

import { decideSaveConflicts } from './save-conflict-plan';

describe('decideSaveConflicts', () => {
   it.each([
      ['target', 'locked', 'locked'],
      ['source', 'locked', 'locked'],
      ['target', 'deleted', 'target_deleted'],
      ['source', 'deleted', 'source_deleted'],
   ] as const)('names a %s that is %s as %s', (otherEnd, state, reason) => {
      expect(
         decideSaveConflicts([
            { relationshipId: 'link', otherEnd, otherEndState: state },
         ]),
      ).toEqual([{ relationshipId: 'link', reason }]);
   });

   it.each(['live', 'unknown'] as const)(
      'leaves out a link whose other end is %s',
      (otherEndState) => {
         expect(
            decideSaveConflicts([
               { relationshipId: 'link', otherEnd: 'target', otherEndState },
            ]),
         ).toEqual([]);
      },
   );

   it('names every bad link, in the order the save declares them', () => {
      expect(
         decideSaveConflicts([
            {
               relationshipId: 'a',
               otherEnd: 'target',
               otherEndState: 'deleted',
            },
            { relationshipId: 'b', otherEnd: 'target', otherEndState: 'live' },
            {
               relationshipId: 'c',
               otherEnd: 'source',
               otherEndState: 'locked',
            },
         ]),
      ).toEqual([
         { relationshipId: 'a', reason: 'target_deleted' },
         { relationshipId: 'c', reason: 'locked' },
      ]);
   });
});
```

## Step 5.3 — The check runs first in the save

File: `SYN/src/repository/entity-refs.ts`. Add above `createMentionedRelationships`:

```ts
/** A declared link and the entity at its other end */
interface DeclaredEnd {
   relationshipId: string;
   otherEnd: 'source' | 'target';
   /** Undefined for a member whose list the caller can't see */
   otherEntityId: string | undefined;
}
```

```ts
/**
 * Lists the links a save declares, each with the entity at its other end. A
 * member names only its list, so its source is read from the list's row.
 */
async function listDeclaredEnds(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<DeclaredEnd[]> {
   const { newMentionedRelationships, newAnchoredRelationships } = payload;

   const parentIds = newAnchoredRelationships.flatMap((request) =>
      request.role === 'member' ? [request.parentId] : [],
   );
   const lists = await tx
      .select({ id: relationships.id, fromId: relationships.fromId })
      .from(relationships)
      .where(inArray(relationships.id, parentIds));
   const listSourceIds = new Map(lists.map(({ id, fromId }) => [id, fromId]));

   return [
      ...newMentionedRelationships.map(({ id, toId }): DeclaredEnd => ({
         relationshipId: id,
         otherEnd: 'target',
         otherEntityId: toId,
      })),
      ...newAnchoredRelationships.map((request): DeclaredEnd => ({
         relationshipId: request.id,
         otherEnd: 'source',
         otherEntityId:
            request.role === 'solo'
               ? request.fromId
               : listSourceIds.get(request.parentId),
      })),
   ];
}
```

```ts
/**
 * Refuses a save that declares links to a locked or deleted entity, and names
 * them all at once (decideSaveConflicts). A link that exists already is left
 * out: it is a replay, which writes nothing, or an id in use.
 *
 * Throws SynergyError `save_conflict`, with one item for each such link.
 */
async function requireCreatableRelationships(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { linkableTypes, enabledFeatures } = payload;

   const declaredEnds = await listDeclaredEnds(tx, payload);
   if (declaredEnds.length === 0) {
      return;
   }

   const existing = await tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         inArray(
            relationships.id,
            declaredEnds.map(({ relationshipId }) => relationshipId),
         ),
      );
   const existingIds = new Set(existing.map(({ id }) => id));
   const newEnds = declaredEnds.filter(
      ({ relationshipId }) => !existingIds.has(relationshipId),
   );

   const entities = await listEntitiesByIds(
      tx,
      newEnds.flatMap(({ otherEntityId }) => otherEntityId ?? []),
   );
   const entitiesById = new Map(entities.map((entity) => [entity.id, entity]));

   const conflicts = decideSaveConflicts(
      newEnds.map(({ relationshipId, otherEnd, otherEntityId }) => ({
         relationshipId,
         otherEnd,
         otherEndState: decideRelationshipState(
            otherEntityId ? entitiesById.get(otherEntityId) : undefined,
            linkableTypes,
            enabledFeatures,
         ),
      })),
   );

   if (conflicts.length > 0) {
      throw new SynergyError(SYNERGY_ERROR_CODE.SAVE_CONFLICT, { conflicts });
   }
}
```

The whole `saveEntityRefs`, final:

```ts
/**
 * Brings Synergy in line with what an entity's content refers to, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Refuses the save when it declares links to a locked or deleted entity
 *    (requireCreatableRelationships).
 * 2. Brings the live links to the entity's words in line with its anchors, or
 *    refuses the save (updateAnchoredRelationships).
 * 3. Creates the links the save declares, from the entity
 *    (createMentionedRelationships) and to its words
 *    (createAnchoredRelationships), so that their marks name rows that exist.
 * 4. Refuses marks it must refuse (requireAllowedAnchors,
 *    decideEntityMentionRefusal). The error response rolls back the links of
 *    step 3 (D268).
 * 5. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone stays in the content and changes nothing on the tombstone.
 *
 * Throws SynergyError `save_conflict`, `anchor_referenced`,
 * `anchor_not_allowed`, `mention_not_allowed`, `member_not_mentionable`, or what
 * the two create functions throw.
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs, actor } = payload;
   const mentionedRelationshipIds = refs.mentions.map(
      ({ relationshipId }) => relationshipId,
   );
   // Everything this save removes shares one batch, whichever step removes it
   const deletionBatchId = randomUUID();

   await requireCreatableRelationships(tx, payload);
   await updateAnchoredRelationships(tx, { ...payload, deletionBatchId });
   await createMentionedRelationships(tx, payload);
   await createAnchoredRelationships(tx, payload);
   await requireAllowedAnchors(tx, payload);

   const mentionedRelationships = await tx
      .select({
         id: relationships.id,
         fromId: relationships.fromId,
         toId: relationships.toId,
         role: relationships.role,
      })
      .from(relationships)
      .where(inArray(relationships.id, mentionedRelationshipIds));

   const refusalErrorCode = decideEntityMentionRefusal(
      entityId,
      mentionedRelationshipIds,
      mentionedRelationships,
   );
   if (refusalErrorCode) {
      throw new SynergyError(refusalErrorCode);
   }

   // The entity's own live relationships whose flag disagrees with the marks
   const sourceRelationships = await tx
      .select({
         id: relationships.id,
         attached: relationships.attached,
         mentioned: relationships.mentioned,
      })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, entityId),
            isNull(relationships.deletedAt),
            sql`${relationships.mentioned} <> ${inArray(relationships.id, mentionedRelationshipIds)}`,
         ),
      );

   const plan = decideEntityMentionChanges(
      sourceRelationships,
      mentionedRelationshipIds,
   );

   await tx
      .update(relationships)
      .set({
         mentioned: inArray(relationships.id, mentionedRelationshipIds),
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(inArray(relationships.id, plan.flipIds));

   await removeUnheldRelationships(tx, {
      relationshipIds: plan.tombstoneIds,
      deletionBatchId,
      actor,
   });
});
```

Details to know:

- **Import `decideRelationshipState` from `../api/relationship-state`.** The editor offered `../server`. That is the package's own public entry point, which exports this file, so the import would be circular.
- **A link that exists is left out.** Tab A saves a new link to a task. The server commits, but the network drops the response. Tab B deletes the task; the link is an association, so it does not block. Tab A sends the same save again. The link exists, so nothing must be created, and the save must succeed. Tab A sees the state `deleted` when it next reads the note's links.
- **An `unknown` entity is no conflict.** The create answers 404, so a response never says whether another user's id exists ([[D209]]).
- **Known gap:** a save that adds a member to a list that was itself unlinked still answers 404. This check looks at the list's source, not at the list. No screen makes lists in the MVP ([[D326]]).

## Step 5.4 — The scenario tests

Written by the coach. File: `packages/features/_sandbox/notes/tests/integration/save-conflict.test.ts` (new):

```ts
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
```

## Verify step 5

```bash
pnpm turbo test --filter=@sidekick/synergy --force --output-logs=full
pnpm test:integration --output-logs=errors-only
```

Expected: **unit synergy 197**; integration core 41, synergy 216, **sandbox-notes 81**, sandbox-tasks 13. Run the closing check, then commit:

```bash
git add -A && git commit -m "feat(synergy): name the links a save cannot create"
```

---

# Step 6 — The names, the last tests and the PR

**Goal:** names that don't confuse, and a test for every case in the brief. The coach did this step.

## Step 6.1 — Rename

"List" was a verb in `listRelationships` and a role in `createRelationshipList`. Pratik read the first as "read the relationships that are lists".

| Before | After | File |
| --- | --- | --- |
| `listRelationships` | `getEntityRelationships` | `SYN/src/repository/relationships.ts` |
| `ListRelationshipsOptions` | `GetEntityRelationshipsOptions` | `SYN/src/repository/relationships.ts` |
| `RelationshipListRow` | `EntityRelationshipRow` | `SYN/src/repository/relationships.ts` |
| `toRelationshipListItem` | `toEntityRelationship` | `SYN/src/api/relationship.ts` |
| `RelationshipListItem`, `relationshipListItemSchema` | `EntityRelationship`, `entityRelationshipSchema` | `SYN/src/contracts/relationship.ts`, `SYN/src/contracts/index.ts` |
| `createTask`, `saveTask` | `createTaskHandler`, `saveTaskHandler` | `packages/features/_sandbox/tasks/src/server.ts`, its tests and the two route files |

`createListRelationshipsHandler` and the page types keep their names. The API does not change.

```diff
@@ -243,5 +243,5 @@ export interface RelatedEntity extends z.infer<typeof relatedEntitySchema> {}
  * the target. `mark` and `attention` are left out when there is nothing to show.
  */
-export const relationshipListItemSchema = relationshipSchema.extend({
+export const entityRelationshipSchema = relationshipSchema.extend({
    state: z.enum(RELATIONSHIP_STATES),
    mark: z.enum(RELATIONSHIP_MARKS).optional(),
@@ -251,6 +251,6 @@ export const relationshipListItemSchema = relationshipSchema.extend({
 
 /** One relationship in a list */
-export interface RelationshipListItem extends z.infer<
-   typeof relationshipListItemSchema
+export interface EntityRelationship extends z.infer<
+   typeof entityRelationshipSchema
 > {}
 
@@ -260,5 +260,5 @@ export interface RelationshipListItem extends z.infer<
  */
 export const relationshipsPageSchema = z.object({
-   relationships: z.array(relationshipListItemSchema),
+   relationships: z.array(entityRelationshipSchema),
    nextCursor: z.string().nullable(),
 });
```

```ts
/** Which page of an entity's relationships to read */
export interface GetEntityRelationshipsOptions {
   /** The entity whose relationships to list */
   entityId: string;
   /** `out`: the entity is the source. `in`: the entity is the target. */
   direction: RelationshipDirection;
   /** Only relationships of this relationship type; leave it out for all */
   type?: string;
   /** Only relationships after this one; leave it out for the first page */
   after?: RelationshipCursor;
   /** At most this many rows */
   limit: number;
}
```

```ts
/** A listed relationship with the entity it relates to */
export interface EntityRelationshipRow {
   relationship: TargetedRelationshipRow;
   /** The end that is not the listed entity; its row may be a tombstone */
   relatedEntity: EntityIndexRow;
   /** The kind of the relationship's type: only a reference can be stale */
   kind: RelationshipKind;
}
```

```ts
/**
 * One page of an entity's live relationships, newest first, each with the
 * index row of the related entity and the kind of its type. A deleted related entity
 * still comes back: its row is a tombstone, and the handler shows the relationship
 * as `deleted`. RLS limits both tables to the user's own rows.
 */
export async function getEntityRelationships(
   tx: RlsTx,
   options: GetEntityRelationshipsOptions,
): Promise<EntityRelationshipRow[]> {
   const { entityId, direction, type, after, limit } = options;

   const [ownColumn, relatedColumn] =
      direction === 'out'
         ? [relationships.fromId, relationships.toId]
         : [relationships.toId, relationships.fromId];

   const rows = await tx
      .select({
         relationship: relationships,
         relatedEntity: entityIndex,
         kind: relationshipTypes.kind,
      })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relatedColumn))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(ownColumn, entityId),
            isNull(relationships.deletedAt),
            type === undefined ? undefined : eq(relationships.type, type),
            after === undefined
               ? undefined
               : sql`(${createdAtMillisecs}, ${relationships.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
         ),
      )
      .orderBy(desc(createdAtMillisecs), desc(relationships.id))
      .limit(limit);

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireTarget(row.relationship),
   }));
}
```

```ts
/**
 * `POST /api/sandbox/tasks`: creates a task and registers its entity with
 * Synergy, in the guard's transaction. Answers 201 with the task.
 *
 * Repeat-safe (D272): a repeated id with the same title and done flag answers
 * 201 with the stored task and writes nothing; any other repeated id answers
 * 409 `id_in_use`.
 */
export const createTaskHandler: ApiHandler = async function createTask({
   tx,
   req,
   caller,
}) {
   const parsed = await parseRequestBody(req, createTaskRequestSchema);
   if (!parsed.ok) {
      return parsed.response;
   }
   const { id, title, done } = parsed.data;

   try {
      const result = await createOrReplay({
         find: () => findTask(tx, id),
         matches: (existing) =>
            existing.title === title && existing.done === done,
         create: () => insertTask(tx, caller, parsed.data),
      });

      if (!result.ok) {
         return createSynergyErrorResponse(
            new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
         );
      }

      return Response.json(result.row, { status: HTTP_STATUS.CREATED });
   } catch (error) {
      return createSynergyErrorResponse(error);
   }
};
```

```ts
/**
 * `PUT /api/sandbox/tasks/:id`: saves a task's title and done flag and bumps its
 * entity in Synergy. Answers 200 with the task, 404 when there's no such task
 * for the caller, or 409 `stale_content` when someone saved since the
 * editor's baseline.
 */
export const saveTaskHandler: ApiHandler<TaskRouteParams> =
   async function saveTask({ tx, params, req, caller }) {
      // An id that isn't a uuid can't name a task: not found, never a 500
      const { id } = params;

      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, saveTaskRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const task = await updateTask(tx, caller, id, parsed.data);

         return Response.json(task, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
```

File: `apps/app/src/app/api/sandbox/tasks/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import { createTaskHandler } from '@sidekick/sandbox-tasks/server';

/** Creates a task and its Synergy entity (see createTaskHandler) */
export const POST = withApiGuard(createTaskHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
```

File: `SYN/src/server.ts`. All changes of this lesson, to check the exports:

```diff
@@ -22,5 +22,5 @@ export { createReadEntityHandler } from './api/read-entity';
 export { type Actor } from './repository/actor';
 export { createChangeEntityStatusHandler } from './api/change-entity-status';
-export { listEntityVersions } from './api/list-versions';
+export { createListEntityVersionsHandler } from './api/list-versions';
 export { listRelationshipTypesHandler } from './api/list-relationship-types';
 export {
@@ -31,5 +31,5 @@ export {
 export {
    decideRelationshipState,
-   type RelationshipTarget,
+   type LinkableEntity,
 } from './api/relationship-state';
 export { createCreateRelationshipHandler } from './api/create-relationship';
@@ -38,7 +38,11 @@ export { deleteRelationshipHandler } from './api/delete-relationship';
 export { createListRelationshipsHandler } from './api/list-relationships';
 export { createMoveRelationshipSnapshotHandler } from './api/move-relationship-snapshot';
-export { readRelationshipHandler } from './api/read-relationship';
+export { createReadRelationshipHandler } from './api/read-relationship';
 export {
    saveEntityRefs,
    type SaveEntityRefsPayload,
 } from './repository/entity-refs';
+export {
+   deleteEntity,
+   type DeleteEntityPayload,
+} from './repository/entity-deletion';
```

Commit: `refactor(synergy): give the entity's relationships a name apart from lists`.

## Step 6.2 — The last tests, and comments that became false

The last tests are in the files above: "goes with its note, which can still be deleted" (`locked-entities.test.ts`), the save in the last test of `delete-note.test.ts`, and "answers 403 to a save and a delete once the module is off" (`tasks.test.ts`).

Three comments promised that lesson 11 restores a row. In `SYN/src/repository/entities.ts` (`markEntityStatus`) and `SYN/src/repository/relationships.ts` (`requireLiveRelationship`, `deleteRelationship`) they now say "a later restore (backlog B36)" or nothing. The tests that said "deleting isn't a route yet" changed too:

```diff
@@ -160,5 +160,5 @@ describe('DELETE /api/synergy/relationships/:id', () => {
       expect(row.deleted_at).toEqual(deletedAt);
       expect(row.deletion_batch_id).not.toBeNull();
-      // The flags stay as they were, so lesson 11 can restore the relationship
+      // The flags stay as they were, so a later restore can bring the relationship back
       expect(row.attached).toBe(true);
       expect(await relationshipEventKinds(id)).toEqual([
```

```diff
@@ -228,6 +228,6 @@ describe('RLS', () => {
 
 describe('soft delete', () => {
-   // The repository has no delete or restore until lesson 11, so these tests
-   // write the rows directly, still as app_runtime under RLS.
+   // These tests are about the trigger, so they write the rows directly, still
+   // as app_runtime under RLS.
    async function softDelete(id: string): Promise<void> {
       await withRLS(userA, (tx) =>
```

```diff
@@ -221,5 +221,5 @@ describe('GET /api/synergy/entities/:id', () => {
       signInAs(owner);
       const id = await newEntity();
-      // As postgres: deleting isn't a route yet (lesson 11)
+      // As postgres: only a provider has a route that deletes
       await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;
 
@@ -278,5 +278,5 @@ describe('GET /api/synergy/entities/:id: the roll-up', () => {
       [
          'is deleted',
-         // As postgres: deleting isn't a route yet (lesson 11)
+         // As postgres: only a provider has a route that deletes
          (id: string) =>
             testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`,
```

## Verify step 6

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: **core 41, synergy 217, sandbox-notes 81, sandbox-tasks 14**. Unit synergy 197. Run the closing check, commit, push, and open the PR:

```bash
git add -A && git commit -m "test(synergy): cover the last delete and locked-module scenarios"
git push -u origin feat/synergy/delete
```

The PR title is `feat(synergy): delete entities and lock modules that are off`. Its `checks` job green in CI is the exit check. It proves "deleting a referenced target is blocked", and completes "disabling a module makes its links locked".

**Deploy order: the new code first, then the migrations.** This is the opposite of lesson 10. `0022` drops a table that the old code writes on every save, so with the migrations first each save fails until the new code runs. With the new code first, only the new `DELETE` routes fail until the migrations run, and nobody used those before.

---

# After the lesson

1. The squash-merged PR is [sidekick#107](https://github.com/mehtapratik/sidekick/pull/107). The plan row of lesson 11 is ✅.
2. The dev database is migrated through Synergy `0024`, sandbox-notes `0002` and sandbox-tasks `0003`. Tests: integration core 41, synergy 217, sandbox-notes 81, sandbox-tasks 14; unit synergy 197.
3. What stays open:
   - **Restore and undo** are backlog B36, **erasure** is B1 (a prerequisite for the commercial launch), and the **list of referencers** behind a blocked delete is B30 and B32, in [[backlogged-unplanned]].
   - **The race version of the delete tests** is [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|lesson 13]].
   - **A member added to an unlinked list** still answers 404 in a save (step 5.3). Correct it with the first screen that makes a list.
   - **A delete dialog must not say "permanently"** while B1 is open, because the row and its content stay in the database.
