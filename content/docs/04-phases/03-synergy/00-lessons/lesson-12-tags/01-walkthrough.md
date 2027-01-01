---
publish: true
id: build.phase-3.lesson-12
title: "Synergy Lesson 12 Walkthrough: Tags"
created: 2026-12-26
updated: 2027-01-01
kind: guidance
version: 1.0.2
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - database
   - api
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief]]"
---

# Synergy Lesson 12 Walkthrough — Tags

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Before this lesson an entity could be linked to other entities, but it could not carry a label of its own. After it, a user can add a tag to a note or a task by its name (`deep-work`, or `area:health`), remove it, see an entity's tags, list the tags in use, and rename a tag once for every entity that has it.

You build: two tables (`tags` and `tag_applications`); one rule for a tag's name that zod and a CHECK constraint share; four routes (add, remove, list, rename); `tags` in the answer of `GET /api/synergy/entities/:id`; and three outbox kinds.

It implements the overview's Tables and API ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), [[D328]] (add by name, in one call), [[D329]] (only tags in use are listed) and [[D330]] (the format of a name), and the [[02-prd/03-features/01-synergy/03.prd.features.synergy.tags|tags PRD]]. Aliases, merge, deprecation, descriptions and tags on links are not part of it (backlog B38).

It shipped as [sidekick#110](https://github.com/mehtapratik/sidekick/pull/110), one squash-merged PR from the branch `feat/synergy/tags`, built in one session of four commits, one for each of steps 1 to 4 (2026-12-25 and 2026-12-26). What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-12-tags/02-notes|the notes]].

Run every command from the Sidekick repo root (`~/Projects/sidekick`) unless a step says otherwise.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

## How to read this page

- **The code is the merged code.** Each file or declaration appears once, in its final form, at the step that first needs it, unless the step says that a later step adds to it.
- **`diff` blocks** are the whole change this lesson makes to a file that exists. Remove the `-` lines and add the `+` lines.
- **Imports.** In a file that already exists, add the imports your editor offers and remove the ones the linter calls unused; Prettier sorts them. Check the path of each import that the editor adds: inside the Synergy package, import the file that defines the name, never `../server` (step 2.3 has the example). A new file is shown with its imports, except `repository/tags.ts`, which grows over three steps: step 2.2 shows its imports once, as they are at the end.
- **Paths.** `SYN` below means `packages/platform/synergy`.
- **Tests.** The scenario tests are one file, shown in step 5. Each step's Verify says which of its `describe` blocks to run once you have the file.
- **Who typed what.** Pratik typed the production code of steps 1 to 4. The coach wrote the tests, and corrected three mistakes (step 2.3, step 3.2 and step 4.2).

## Where the build differs from the brief

The brief's twelve decisions did not change. The session changed these things:

- **`createTag` is its own function.** The coach's first `applyTag` nested the insert of a tag inside the "find or create" line. Pratik's separate `createTag` is easier to read, so it stayed.
- **`markEntityUpdated` and `api/tag.ts` are new.** Add and remove both move the entity's `updated_at`, and three handlers map a row to a `Tag`. The brief had neither.
- **One query for "is this tag in use".** The list asks it for every tag, the rename for one. `selectLiveTagUses` takes a tag id or the `tags.id` column, so the rule exists once (Pratik asked why a helper existed that works only inside a query on `tags`; the answer is step 3.2).
- **A rename that meets a name held by an unused tag.** Pratik proposed to refuse it (and to keep the spelling the user typed). The coach advised against both, and Pratik kept the agreed rule of [[D329]]. The spelling is backlog B40.
- **`readEntityWithRollUp` is now `readEntityWithDetails`,** because it also reads the tags.
- **Three mistakes, all fixed in the session:** a circular import (step 2.3), an inverted cursor check and a missing "the tag is live" term (step 3.2), and a string used as a regular expression (step 4.2).

## Before you start

The branch comes from `main` after [sidekick#109](https://github.com/mehtapratik/sidekick/pull/109). The dev database is migrated through Synergy `0024`.

```bash
git switch main && git pull && pnpm install && git switch -c feat/synergy/tags
pnpm test:integration --output-logs=errors-only
```

Expected: green. To see the counts:

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

At this point: **core 41, synergy 217, sandbox-notes 81, sandbox-tasks 14**. The Synergy unit tests (`pnpm turbo test --filter=@sidekick/synergy --force --output-logs=full`) count **197**.

Every step's Verify ends with the closing check:

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
```

Expected: every task passes and Prettier is clean.

---

# Step 1 — The name rule and the tables

**Goal:** write the format of a tag's name once, and use it in two guards; add the two tables; add the three outbox kinds. The commit is `feat(synergy): add the tag tables and the rule for a tag's name`.

## Step 1.1 — The name rule and the contracts

> **What and why:** the format is a string, not a `RegExp`, because the `tags` table's CHECK constraint uses it too ([[D330]]). Zod gives the user a clear 400. The CHECK stops a bad name from a writer that does not use the API, such as a script or a later migration. `toLowerCase()` comes before `regex()`: zod runs them in order, so `Deep-Work` becomes `deep-work` and then passes the pattern. Nothing else is converted, so `deep work` is refused and never changed to `deep-work`.

File: `SYN/src/contracts/tag.ts`. Step 3 adds the last two declarations; the file is shown here as it is after step 1.

```ts
import { z } from 'zod';

/** The most characters a tag's name can have */
export const TAG_NAME_MAX_LENGTH = 64;

/**
 * The format of a tag's name (D330): words of lowercase letters and digits,
 * single dashes between them, and one optional `:` between a key and a value.
 * A string, not a RegExp, because the tags table's CHECK uses it too.
 */
export const TAG_NAME_PATTERN =
   '^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)?$';

/**
 * A tag's name as a user types it. Capital letters become lowercase; nothing
 * else is converted, so `deep work` is refused, not changed to `deep-work`.
 */
export const tagNameSchema = z
   .string()
   .toLowerCase()
   .max(TAG_NAME_MAX_LENGTH)
   .regex(new RegExp(TAG_NAME_PATTERN));

/** The body of `POST /api/synergy/entities/:id/tags` and `PATCH /api/synergy/tags/:id` */
export const tagNameRequestSchema = z.object({
   name: tagNameSchema,
});

/** The body of `POST /api/synergy/entities/:id/tags` and `PATCH /api/synergy/tags/:id` */
export interface TagNameRequest extends z.infer<typeof tagNameRequestSchema> {}

/** A tag as Synergy's API returns it */
export const tagSchema = z.object({
   id: z.uuid(),
   name: z.string(),
});

/** A tag as Synergy's API returns it */
export interface Tag extends z.infer<typeof tagSchema> {}
```

File: `SYN/src/contracts/index.ts`. Add to the end. (`tagsPageSchema` and `TagsPage` come in step 3; add them now or then.)

```diff
@@ -89,2 +89,12 @@ export {
    extractRefs,
 } from './entity-refs';
+export {
+   TAG_NAME_MAX_LENGTH,
+   tagNameSchema,
+   tagNameRequestSchema,
+   type TagNameRequest,
+   tagSchema,
+   type Tag,
+   tagsPageSchema,
+   type TagsPage,
+} from './tag';
```

## Step 1.2 — The two tables

> **What and why:** a tag is one row, and the entities that have it are rows of `tag_applications`, so a rename writes one row. Both tables use the delete model "tombstones visible", with the same policy and the same two triggers as `relationships`. The server makes both ids: the name, and the pair of entity and tag, already identify the row, so a repeated or late request finds it without a client id ([[D328]]).

File: `SYN/src/db/schema/tags.ts`

```ts
import { sql } from 'drizzle-orm';
import { check, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { TAG_NAME_MAX_LENGTH, TAG_NAME_PATTERN } from '../../contracts/tag';
import { createProvenanceChecks, provenance } from './columns';
import { createOwnRowsPolicy } from './policies';

/**
 * One row per tag a user has made. The entities it is on are in
 * tag_applications, so a rename writes one row.
 *
 * Delete model: soft delete, tombstones visible (D66). A tag that is on no
 * entity stays live and is not listed (D329). It becomes a tombstone only when
 * another tag is renamed to its name.
 */
export const tags = pgTable(
   'tags',
   {
      // Made by the server: the name already identifies the tag, so a repeated
      // request finds it without a client id (D328).
      id: uuid('id').primaryKey().defaultRandom(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      // User content: 'deep-work' or 'area:health'.
      name: text('name').notNull(),
      ...timestamps,
      ...provenance,
      ...tombstone,
   },
   (self) => [
      uniqueIndex('tags_user_id_name_key')
         .on(self.userId, self.name)
         .where(sql`${self.deletedAt} IS NULL`),
      // sql.raw, because a CHECK can't hold a query parameter. Both values are
      // our own constants.
      check(
         'tags_name_check',
         sql`${self.name} ~ ${sql.raw(`'${TAG_NAME_PATTERN}'`)} AND char_length(${self.name}) <= ${sql.raw(String(TAG_NAME_MAX_LENGTH))}`,
      ),
      ...createProvenanceChecks('tags', self),
      createOwnRowsPolicy('tags', self),
   ],
);
```

File: `SYN/src/db/schema/tag-applications.ts`

```ts
import { sql } from 'drizzle-orm';
import { index, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { createProvenanceChecks, provenance } from './columns';
import { entityIndex } from './entity-index';
import { createOwnRowsPolicy } from './policies';
import { tags } from './tags';

/**
 * One row per tag on an entity: the many-to-many table between tags and
 * entity_index.
 *
 * Delete model: soft delete, tombstones visible (D66). Removing a tag writes a
 * tombstone, and adding it again writes a new row.
 */
export const tagApplications = pgTable(
   'tag_applications',
   {
      // Made by the server: the entity and the tag already identify the row (D328).
      id: uuid('id').primaryKey().defaultRandom(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      entityId: uuid('entity_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      tagId: uuid('tag_id')
         .notNull()
         .references(() => tags.id, { onDelete: 'cascade' }),
      ...timestamps,
      ...provenance,
      ...tombstone,
   },
   (self) => [
      uniqueIndex('tag_applications_entity_id_tag_id_key')
         .on(self.entityId, self.tagId)
         .where(sql`${self.deletedAt} IS NULL`),
      // The tags in use, and the entities that have a tag.
      index('tag_applications_tag_id_idx')
         .on(self.tagId)
         .where(sql`${self.deletedAt} IS NULL`),
      ...createProvenanceChecks('tag_applications', self),
      createOwnRowsPolicy('tag_applications', self),
   ],
);
```

Both unique indexes cover live rows only. Example: you remove `ml` from a note and add it again. The table then has one tombstone and one live row for the same pair, and the index permits it.

File: `SYN/src/db/schema/index.ts`

```diff
@@ -9,2 +9,4 @@ export * from './relationship-types';
 export * from './relationships';
 export * from './idempotency-keys';
+export * from './tags';
+export * from './tag-applications';
```

## Step 1.3 — The three outbox kinds

> **What and why:** `entity.tagged` and `entity.untagged` have the entity as subject, and `tag.renamed` has the tag. No payload holds a name, because a name is user content and the outbox is read across users. A reader that needs the name reads the tag by its id and gets the current one. No event says "tag created": the first `entity.tagged` with a new `tagId` says it.

File: `SYN/src/db/schema/outbox.ts`

```diff
@@ -41,4 +41,7 @@ export const OUTBOX_EVENT_KINDS = [
    'relationship.anchor_removed',
    'relationship.anchor_restored',
+   'entity.tagged',
+   'entity.untagged',
+   'tag.renamed',
 ] as const;
 
```

File: `SYN/src/repository/outbox.ts`

```diff
@@ -60,4 +60,8 @@ interface OutboxPayloads {
    'relationship.anchor_removed': RelationshipEnds;
    'relationship.anchor_restored': RelationshipEnds;
+   'entity.tagged': { tagId: string };
+   'entity.untagged': { tagId: string };
+   // Empty: the subject is the tag, and its name is user content
+   'tag.renamed': Record<string, never>;
 }
 
```

`Record<string, never>` is "an object with no keys".

## Step 1.4 — The migration

From the repo root:

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=tags
```

Open the new `SYN/src/db/migrations/0025_tags.sql`. Check the generated part before you migrate: both tables, the name CHECK with your pattern and the limit of 64, the four foreign keys, the three partial indexes, the two policies, and the outbox CHECK with the three new kinds. Then add the hand-written end: `FORCE ROW LEVEL SECURITY` and the two triggers for each table, as `0014` does for `relationships`. The whole file, as merged:

```sql
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "tags_name_check" CHECK ("tags"."name" ~ '^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)?$' AND char_length("tags"."name") <= 64),
	CONSTRAINT "tags_actor_kind_check" CHECK ("tags"."actor_kind" IN ('human', 'system', 'agent', 'api_key')),
	CONSTRAINT "tags_actor_id_check" CHECK (("tags"."actor_kind" = 'system') = ("tags"."actor_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tag_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "tag_applications_actor_kind_check" CHECK ("tag_applications"."actor_kind" IN ('human', 'system', 'agent', 'api_key')),
	CONSTRAINT "tag_applications_actor_id_check" CHECK (("tag_applications"."actor_kind" = 'system') = ("tag_applications"."actor_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tag_applications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_applications" ADD CONSTRAINT "tag_applications_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_applications" ADD CONSTRAINT "tag_applications_entity_id_entity_index_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity_index"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_applications" ADD CONSTRAINT "tag_applications_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tags_user_id_name_key" ON "tags" USING btree ("user_id","name") WHERE "tags"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tag_applications_entity_id_tag_id_key" ON "tag_applications" USING btree ("entity_id","tag_id") WHERE "tag_applications"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "tag_applications_tag_id_idx" ON "tag_applications" USING btree ("tag_id") WHERE "tag_applications"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'entity.deleted', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted', 'relationship.snapshot_moved', 'relationship.anchor_removed', 'relationship.anchor_restored', 'entity.tagged', 'entity.untagged', 'tag.renamed'));--> statement-breakpoint
CREATE POLICY "tags_own_rows" ON "tags" AS PERMISSIVE FOR ALL TO public USING ("tags"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("tags"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tag_applications_own_rows" ON "tag_applications" AS PERMISSIVE FOR ALL TO public USING ("tag_applications"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("tag_applications"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);


--> statement-breakpoint

-- Tombstones visible (D66), as for relationships (0014): the policies above
-- compare only user_id, and these triggers hold the soft-delete rules.
ALTER TABLE tags FORCE ROW LEVEL SECURITY;
ALTER TABLE tag_applications FORCE ROW LEVEL SECURITY;

CREATE TRIGGER no_hard_delete_tags
   BEFORE DELETE ON tags
   FOR EACH ROW EXECUTE FUNCTION enforce_soft_delete();

CREATE TRIGGER no_update_deleted_tags
   BEFORE UPDATE ON tags
   FOR EACH ROW EXECUTE FUNCTION synergy_block_update_on_deleted();

CREATE TRIGGER no_hard_delete_tag_applications
   BEFORE DELETE ON tag_applications
   FOR EACH ROW EXECUTE FUNCTION enforce_soft_delete();

CREATE TRIGGER no_update_deleted_tag_applications
   BEFORE UPDATE ON tag_applications
   FOR EACH ROW EXECUTE FUNCTION synergy_block_update_on_deleted();
```

Then:

```bash
pnpm db:migrate
```

`db:generate` also writes `SYN/src/db/migrations/meta/0025_snapshot.json` and an entry in `_journal.json`. Commit them with the migration. Drizzle skips a migration whose journal time is older than the last one it applied, with no error, so check that entry 25 is later than entry 24.

## Step 1.5 — The tests

The unit test of the name rule:

File: `SYN/src/contracts/tag.test.ts`

```ts
import { describe, expect, it } from 'vitest';

import { TAG_NAME_MAX_LENGTH, tagNameSchema } from './tag';

describe('tagNameSchema', () => {
   it.each([
      'ml',
      'deep-work',
      '2026',
      'area:health',
      'area:deep-work',
      'a'.repeat(TAG_NAME_MAX_LENGTH),
   ])('accepts %s', (name) => {
      expect(tagNameSchema.parse(name)).toBe(name);
   });

   it('makes capital letters lowercase', () => {
      expect(tagNameSchema.parse('Area:Deep-Work')).toBe('area:deep-work');
   });

   it.each([
      ['an empty name', ''],
      ['a space', 'deep work'],
      ['a space at the end', 'deep-work '],
      ['a line break at the end', 'deep-work\n'],
      ['a dash at the start', '-draft'],
      ['a dash at the end', 'draft-'],
      ['two dashes together', 'deep--work'],
      ['a key with no value', 'area:'],
      ['a value with no key', ':health'],
      ['two colons', 'a:b:c'],
      ['an underscore', 'deep_work'],
      ['a letter outside a to z', 'café'],
      ['65 characters', 'a'.repeat(TAG_NAME_MAX_LENGTH + 1)],
   ])('refuses %s', (_case, name) => {
      expect(tagNameSchema.safeParse(name).success).toBe(false);
   });
});
```

Core's catalog test lists every table with its delete model, and fails for a table that is missing or lacks what its model needs:

File: `packages/foundation/core/tests/integration/catalog.test.ts`

```diff
@@ -27,4 +27,6 @@ const TABLES: Readonly<Record<string, DeleteModel>> = {
    relationship_types: 'hard delete',
    relationships: 'tombstones visible',
+   tags: 'tombstones visible',
+   tag_applications: 'tombstones visible',
    sandbox_notes: 'tombstones hidden',
    sandbox_tasks: 'tombstones hidden',
```

## Verify step 1

```bash
pnpm turbo test --filter=@sidekick/synergy --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
pnpm test:integration --output-logs=errors-only
```

Expected: Synergy unit **217**. The integration tests are green, and core's count is **45**: two catalog tests for each new table (RLS and triggers). Run the closing check.

---

# Step 2 — Add and remove a tag

**Goal:** one request puts a tag on an entity, and the client does not need to know whether the tag exists. The commit is `feat(synergy): add and remove a tag on an entity`.

## Step 2.1 — `markEntityUpdated`

> **What and why:** adding or removing a tag moves the entity's `updated_at`, with the actor, and never `edited_at` or a counter. `edited_at` is for the author's content, so a list of recent work sorted by `edited_at` does not put 30 old notes at its top because they got a tag today.

File: `SYN/src/repository/entities.ts`. Add above `GetEntityOptions`:

```ts
/** What markEntityUpdated needs */
export interface MarkEntityUpdatedPayload {
   /** The id of the entity */
   id: string;
   /** Who made the change */
   actor: Actor;
}
```

```ts
/**
 * Moves an entity's `updated_at` for a change beside its content, such as a
 * tag. `edited_at` and the counters stay: they are for the author's content.
 */
export const markEntityUpdated = withUserLock(async function markEntityUpdated(
   tx: RlsTx,
   { id, actor }: MarkEntityUpdatedPayload,
): Promise<void> {
   await tx
      .update(entityIndex)
      .set({ updatedAt: sql`now()`, ...toActorColumns(actor), reason: null })
      .where(eq(entityIndex.id, id));
});
```

## Step 2.2 — `applyTag` and `removeTag`

> **What and why:** both run under the user lock. `applyTag` finds the user's live tag by name or creates it, and then inserts the application with `ON CONFLICT DO NOTHING`. No row back means that the tag was on the entity already, so there is no event and `updated_at` does not move. The same holds for `removeTag`: no row updated, no event. A repeat is safe because the end state is what the index checks, not who sent the request.
>
> Two tabs add `deep-work` at the same time. Tab A gets the lock, finds no tag, creates it and commits. Tab B waits for the lock, finds A's tag and uses it.

File: `SYN/src/repository/tags.ts`. The imports, as the file has them after step 4 (add the ones that each step needs):

```ts
import {
   and,
   asc,
   eq,
   exists,
   getTableColumns,
   gt,
   isNull,
   sql,
   type InferSelectModel,
} from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { entityIndex } from '../db/schema/entity-index';
import { tagApplications } from '../db/schema/tag-applications';
import { tags } from '../db/schema/tags';
import { currentUserId, toActorColumns, type Actor } from './actor';
import { markEntityUpdated } from './entities';
import { SynergyError } from './errors';
import { recordEvent } from './outbox';
```

The row type, the lookup and the create:

```ts
/** A row of tags, exactly as Drizzle returns it */
export interface TagRow extends InferSelectModel<typeof tags> {}
```

```ts
/** Reads the user's live tag with this name, in use or not */
async function findLiveTagByName(
   tx: RlsTx,
   name: string,
): Promise<TagRow | undefined> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.name, name), isNull(tags.deletedAt)));

   return tag;
}
```

```ts
const createTag = withUserLock(
   async (tx: RlsTx, name: string, actor: Actor): Promise<TagRow> => {
      return requireRow(
         await tx
            .insert(tags)
            .values({ userId: currentUserId, name, ...toActorColumns(actor) })
            .returning(),
      );
   },
);
```

The add:

```ts
/** What applyTag needs to put a tag on an entity */
export interface ApplyTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The tag's name, already parsed by tagNameSchema */
   name: string;
   /** Who is adding the tag */
   actor: Actor;
}
```

```ts
/**
 * Puts a tag on an entity, and creates the tag if the user has none with this
 * name (D328). A tag that is already on the entity changes nothing and records
 * nothing.
 */
export const applyTag = withUserLock(async function applyTag(
   tx: RlsTx,
   { entityId, name, actor }: ApplyTagPayload,
): Promise<TagRow> {
   const tag =
      (await findLiveTagByName(tx, name)) ?? (await createTag(tx, name, actor));

   const [added] = await tx
      .insert(tagApplications)
      .values({
         userId: currentUserId,
         entityId,
         tagId: tag.id,
         ...toActorColumns(actor),
      })
      .onConflictDoNothing({
         target: [tagApplications.entityId, tagApplications.tagId],
         // The unique index covers live rows only, and Postgres finds a partial
         // index only when ON CONFLICT repeats its condition.
         where: isNull(tagApplications.deletedAt),
      })
      .returning({ id: tagApplications.id });

   if (added) {
      await markEntityUpdated(tx, { id: entityId, actor });
      await recordEvent(tx, {
         kind: 'entity.tagged',
         subjectId: entityId,
         actor,
         payload: { tagId: tag.id },
      });
   }

   return tag;
});
```

Details to know:

- `onConflictDoNothing` needs `where: isNull(tagApplications.deletedAt)`. The unique index covers live rows only, and PostgreSQL finds a partial index only when `ON CONFLICT` repeats its condition.
- `findLiveTagByName` has no `user_id` condition, because RLS adds it.
- An ETag or an `Idempotency-Key` could not replace `ON CONFLICT` here. An ETag says "do this only if nothing changed since I read it", and a retry after a lost answer needs the opposite. An `Idempotency-Key` covers one client that repeats one request, and two tabs send two keys: both requests run, the second insert hits the unique index, and the user gets a 500. The index looks at the end state, so it covers both.

The remove:

```ts
/** What removeTag needs to take a tag off an entity */
export interface RemoveTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The id of the tag */
   tagId: string;
   /** Who is removing the tag */
   actor: Actor;
}
```

```ts
/**
 * Takes a tag off an entity. The tag itself stays. A tag that is not on the
 * entity changes nothing and records nothing. Throws SynergyError `not_found`
 * for an id the user has no tag with.
 */
export const removeTag = withUserLock(async function removeTag(
   tx: RlsTx,
   { entityId, tagId, actor }: RemoveTagPayload,
): Promise<void> {
   // Tombstones too: a rename can delete an unused tag, and a repeated remove
   // of that tag must still answer 200.
   const [tag] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.id, tagId));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const [removed] = await tx
      .update(tagApplications)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
         ),
      )
      .returning({ id: tagApplications.id });

   if (removed) {
      await markEntityUpdated(tx, { id: entityId, actor });
      await recordEvent(tx, {
         kind: 'entity.untagged',
         subjectId: entityId,
         actor,
         payload: { tagId },
      });
   }
});
```

`removeTag` reads the tag with tombstones too: a rename can delete an unused tag, and a repeated remove of that tag must still answer 200 (D272).

## Step 2.3 — The two handlers

File: `SYN/src/api/tag.ts`

```ts
import type { Tag } from '../contracts/tag';
import type { TagRow } from '../repository/tags';

/** Maps a tags row to the Tag the API returns */
export function toTag(row: TagRow): Tag {
   return { id: row.id, name: row.name };
}
```

File: `SYN/src/api/apply-tag.ts`

```ts
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { tagNameRequestSchema } from '../contracts/tag';
import type { LinkableTypes } from '../registration/linkable-type';
import { requireLiveEntity } from '../repository/entities';
import { applyTag } from '../repository/tags';
import { identifyActor } from './actor';
import type { EntityRouteParams } from './entity';
import { createSynergyErrorResponse } from './error-response';
import { toTag } from './tag';

/**
 * `POST /api/synergy/entities/:id/tags` with `{ "name": "deep-work" }`: puts
 * the tag on the entity and answers 201 with the tag. The name is the natural
 * key, so a repeat gives the same answer with no `Idempotency-Key` (D328).
 * Another user's id, a deleted entity and an id that never existed all answer
 * 404; an entity of a module the caller lacks answers 403 `locked` (D324).
 */
export function createApplyTagHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function handleApplyTag({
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

      const parsed = await parseRequestBody(req, tagNameRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            await readEnabledFeatures(),
         );

         const tag = await applyTag(tx, {
            entityId: id,
            name: parsed.data.name,
            actor: identifyActor(caller),
         });

         return Response.json(toTag(tag), { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

File: `SYN/src/api/remove-tag.ts`

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { LinkableTypes } from '../registration/linkable-type';
import { requireLiveEntity } from '../repository/entities';
import { removeTag } from '../repository/tags';
import { identifyActor } from './actor';
import type { EntityRouteParams } from './entity';
import { createSynergyErrorResponse } from './error-response';

/** The dynamic segments of `/api/synergy/entities/[id]/tags/[tagId]` */
export interface EntityTagRouteParams extends EntityRouteParams {
   tagId: string;
}

/**
 * `DELETE /api/synergy/entities/:id/tags/:tagId`: takes the tag off the entity
 * and answers 200 with no body, also when the tag is not on it (D272). An id
 * that is not a tag of the user answers 404. Unlike an unlink (D281), it needs
 * the entity's entitlement: a tag shows only on the entity itself (D324).
 */
export function createRemoveTagHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityTagRouteParams> {
   return async function handleRemoveTag({
      tx,
      params,
      caller,
      readEnabledFeatures,
   }) {
      const { id, tagId } = params;
      if (
         z.uuid().safeParse(id).error !== undefined ||
         z.uuid().safeParse(tagId).error !== undefined
      ) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            await readEnabledFeatures(),
         );

         await removeTag(tx, {
            entityId: id,
            tagId,
            actor: identifyActor(caller),
         });

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

The order in both handlers is: a malformed id is 404, then the body (400), then `requireLiveEntity` (403 or 404), then the write. A tag needs the entity's entitlement to be removed ([[D324]]), unlike an unlink ([[D281]]): a link is also visible from the end that the user can open, and a tag is visible only on the locked entity itself.

**A mistake to avoid.** The editor may import `LinkableTypes` in `remove-tag.ts` from `../server`. That is the package's entry point, and `server.ts` imports `remove-tag.ts`, so the two files import each other. The line is:

```ts
import type { LinkableTypes } from '../registration/linkable-type';
```

Lint does not catch the wrong one: `no-barrel-imports` checks only files named `index` (backlog B41).

File: `SYN/src/server.ts`. Add to the end of the file; step 3 and step 4 add one export each:

```ts
export { createApplyTagHandler } from './api/apply-tag';
export { createRemoveTagHandler } from './api/remove-tag';
```

## Step 2.4 — The routes

File: `apps/app/src/app/api/synergy/entities/[id]/tags/route.ts`

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createApplyTagHandler } from '@sidekick/synergy/server';

/** Puts a tag on an entity, by its name (see createApplyTagHandler) */
export const POST = withApiGuard(createApplyTagHandler(LINKABLE_TYPES), {
   lockUser: true,
});
```

File: `apps/app/src/app/api/synergy/entities/[id]/tags/[tagId]/route.ts`

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createRemoveTagHandler } from '@sidekick/synergy/server';

/** Takes a tag off an entity (see createRemoveTagHandler) */
export const DELETE = withApiGuard(createRemoveTagHandler(LINKABLE_TYPES), {
   lockUser: true,
});
```

## Verify step 2

```bash
pnpm turbo typecheck lint --force --output-logs=errors-only
```

With the test file of step 5 in place, run the first blocks:

```bash
pnpm -C packages/platform/synergy exec vitest run tests/integration/tags.test.ts -t "POST /api/synergy/entities/:id/tags|DELETE /api/synergy/entities/:id/tags/:tagId|the tagged entity"
```

Expected: all pass. Run the closing check.

---

# Step 3 — Read the tags

**Goal:** an entity's read shows its tags, and a user can list the tags in use. The commit is `feat(synergy): show an entity's tags and list the tags in use`.

## Step 3.1 — The contracts

File: `SYN/src/contracts/tag.ts`. The page of tags, at the end of the file:

```ts
/**
 * One page of `GET /api/synergy/tags`: the tags in use, sorted by name.
 * `nextCursor` is null on the last page.
 */
export const tagsPageSchema = z.object({
   tags: z.array(tagSchema),
   nextCursor: z.string().nullable(),
});

/** One page of the tags in use */
export interface TagsPage extends z.infer<typeof tagsPageSchema> {}
```

File: `SYN/src/contracts/entity.ts`

```diff
@@ -2,4 +2,5 @@ import { z } from 'zod';
 
 import { relationshipRollUpSchema } from './relationship-marks';
+import { tagSchema } from './tag';
 
 /**
@@ -56,10 +57,11 @@ export interface Entity extends z.infer<typeof entitySchema> {}
 
 /**
- * An entity as `GET /api/synergy/entities/:id` returns it: its index fields
- * and the roll-up of its outgoing references. A status change answers the
- * same; a provider's create answers `Entity`.
+ * An entity as `GET /api/synergy/entities/:id` returns it: its index fields,
+ * the roll-up of its outgoing references and its tags, sorted by name. A
+ * status change answers the same; a provider's create answers `Entity`.
  */
 export const entityReadSchema = entitySchema.extend({
    rollUp: relationshipRollUpSchema,
+   tags: z.array(tagSchema),
 });
 
```

## Step 3.2 — The repository

> **What and why:** `GET /tags` lists only the tags in use, on at least one entity that is not deleted ([[D329]]). A wrong tag the user removed from its only entity leaves the list by itself, so no route has to delete a tag. The same question, "is this tag in use?", is asked by the rename in step 4. `selectLiveTagUses` is that question once. The list gives it the column `tags.id`, so it works for every tag of the outer query, and the rename gives it one id. Two copies of the rule could differ: the list would hide `ml`, and a rename to `ml` would answer 409 for a name that the user cannot see.
>
> `EXISTS` asks a yes or no question for each tag. Example: `ml` is on 10 notes. A join would give `ml` ten times, and `EXISTS` gives it once and stops at the first match.

File: `SYN/src/repository/tags.ts`. Add to the end:

```ts
/** Reads the tags on an entity, sorted by name */
export async function listEntityTags(
   tx: RlsTx,
   entityId: string,
): Promise<TagRow[]> {
   return tx
      .select(getTableColumns(tags))
      .from(tagApplications)
      .innerJoin(tags, eq(tags.id, tagApplications.tagId))
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            isNull(tagApplications.deletedAt),
            isNull(tags.deletedAt),
         ),
      )
      .orderBy(asc(tags.name));
}
```

```ts
/**
 * Selects the live uses of a tag: its applications on entities that are not
 * deleted. A tag with at least one is in use (D329). `tagId` is a tag's id, or
 * the `tags.id` column when an outer query asks for each of its tags.
 */
function selectLiveTagUses(tx: RlsTx, tagId: string | typeof tags.id) {
   return tx
      .select({ id: tagApplications.id })
      .from(tagApplications)
      .innerJoin(entityIndex, eq(entityIndex.id, tagApplications.entityId))
      .where(
         and(
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
            isNull(entityIndex.deletedAt),
         ),
      );
}
```

```ts
/** Which page of the tags in use to read */
export interface ListTagsInUseOptions {
   /** Only tags whose name sorts after this one; leave it out for the first page */
   after?: string;
   /** At most this many rows */
   limit: number;
}
```

```ts
/** One page of the user's tags in use, sorted by name */
export async function listTagsInUse(
   tx: RlsTx,
   { after, limit }: ListTagsInUseOptions,
): Promise<TagRow[]> {
   return tx
      .select()
      .from(tags)
      .where(
         and(
            isNull(tags.deletedAt),
            after === undefined ? undefined : gt(tags.name, after),
            exists(selectLiveTagUses(tx, tags.id)),
         ),
      )
      .orderBy(asc(tags.name))
      .limit(limit);
}
```

The name is the cursor because it is unique for each user and is also the sort order.

**Two mistakes to avoid.** Each query asks for live rows, and `listEntityTags` needs the term `isNull(tags.deletedAt)` too: the tag can be a tombstone (step 4) while its application is live. In `api/list-tags.ts` the 400 is for `cursor !== null && after === undefined` (a cursor this API did not make). The first version had the two parts reversed, which answered 400 to the first page and page 1 again to a bad cursor, with no error.

## Step 3.3 — The read, the status change and the list

File: `SYN/src/api/read-entity.ts`. The function has a new name because it reads the tags too:

```ts
/**
 * Reads what the API answers for an entity: its index fields, the roll-up of
 * its outgoing references and its tags. The read and the status change both
 * answer this, so their ETags agree.
 */
export async function readEntityWithDetails(
   tx: RlsTx,
   row: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityRead> {
   const references = await listOutgoingReferences(tx, row.id);
   const tags = await listEntityTags(tx, row.id);

   return {
      ...toEntity(row),
      rollUp: decideRollUp(
         references.map((reference) =>
            toRollUpItem(reference, linkableTypes, enabledFeatures),
         ),
      ),
      tags: tags.map(toTag),
   };
}
```

```diff
@@ -10,4 +10,5 @@ import type { LinkableTypes } from '../registration/linkable-type';
 import { requireLiveEntity, type EntityIndexRow } from '../repository/entities';
 import { listOutgoingReferences } from '../repository/relationships';
+import { listEntityTags } from '../repository/tags';
 import {
    createEntityETag,
@@ -19,4 +20,5 @@ import { createSynergyErrorResponse } from './error-response';
 import { toRollUpItem } from './relationship';
 import { decideRollUp } from './relationship-staleness';
+import { toTag } from './tag';
 
 /**
@@ -39,9 +41,9 @@ export function matchesIfNoneMatch(
 
 /**
- * Reads what the API answers for an entity: its index fields and the roll-up
- * of its outgoing references. The read and the status change both answer
- * this, so their ETags agree.
+ * Reads what the API answers for an entity: its index fields, the roll-up of
+ * its outgoing references and its tags. The read and the status change both
+ * answer this, so their ETags agree.
  */
-export async function readEntityWithRollUp(
+export async function readEntityWithDetails(
    tx: RlsTx,
    row: EntityIndexRow,
@@ -50,4 +52,5 @@ export async function readEntityWithRollUp(
 ): Promise<EntityRead> {
    const references = await listOutgoingReferences(tx, row.id);
+   const tags = await listEntityTags(tx, row.id);
 
    return {
@@ -58,15 +61,16 @@ export async function readEntityWithRollUp(
          ),
       ),
+      tags: tags.map(toTag),
    };
 }
 
 /**
- * `GET /api/synergy/entities/:id`: an entity's index fields and the roll-up
- * of its outgoing references, with its ETag (createEntityETag), or 304 with
- * no body when the caller's `If-None-Match` already names it (D210). The
- * ETag hashes the whole body, so a change that moves only the roll-up gives a
- * new one (D271). Another user's id, a deleted entity and an id that never
- * existed all answer 404 (D209); an entity of a module the caller lacks
- * answers 403 `locked` (D324).
+ * `GET /api/synergy/entities/:id`: an entity's index fields, the roll-up of
+ * its outgoing references and its tags, with its ETag (createEntityETag), or
+ * 304 with no body when the caller's `If-None-Match` already names it (D210).
+ * The ETag hashes the whole body, so a change that moves only the roll-up or a
+ * tag's name gives a new one (D271). Another user's id, a deleted entity and an
+ * id that never existed all answer 404 (D209); an entity of a module the caller
+ * lacks answers 403 `locked` (D324).
  */
 export function createReadEntityHandler(
@@ -90,5 +94,5 @@ export function createReadEntityHandler(
             enabledFeatures,
          );
-         const entity = await readEntityWithRollUp(
+         const entity = await readEntityWithDetails(
             tx,
             row,
```

File: `SYN/src/api/change-entity-status.ts`

```diff
@@ -19,10 +19,10 @@ import {
 } from './entity';
 import { createSynergyErrorResponse } from './error-response';
-import { readEntityWithRollUp } from './read-entity';
+import { readEntityWithDetails } from './read-entity';
 
 /**
  * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
  * or `"active"`: answers the entity after the change, as
- * `GET /api/synergy/entities/:id` would (roll-up included), with the same new
+ * `GET /api/synergy/entities/:id` would (roll-up and tags included), with the same new
  * ETag. Another user's id, a deleted entity and an id that never existed all
  * answer 404 (D209); an entity of a module the caller lacks answers 403
@@ -61,5 +61,5 @@ export function createChangeEntityStatusHandler(
             actor: identifyActor(caller),
          });
-         const entity = await readEntityWithRollUp(
+         const entity = await readEntityWithDetails(
             tx,
             row,
```

The ETag is a hash of the response ([[D271]]), so an added tag, a removed tag and a rename each give a new ETag with no extra code.

File: `SYN/src/api/list-tags.ts`

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { TagsPage } from '../contracts/tag';
import { listTagsInUse } from '../repository/tags';
import { createPage, decodeCursor, encodeCursor, toFetchLimit } from './paging';
import { toTag } from './tag';

/** How many tags one page holds */
const PAGE_SIZE = 100;

// What a tags cursor holds: the name the previous page ended on
const tagCursorSchema = z.object({ after: z.string() });

/**
 * `GET /api/synergy/tags[?cursor=…]`: one page of the tags in use, sorted by
 * name, with the cursor for the next page. It names no entity, so it needs no
 * entitlement: a tag belongs to the user, not to a module (D324). A cursor
 * this API didn't make answers 400.
 */
export const listTagsHandler: ApiHandler = async function handleListTags({
   tx,
   req,
}) {
   const cursor = new URL(req.url).searchParams.get('cursor');
   const after =
      cursor === null
         ? undefined
         : decodeCursor(cursor, tagCursorSchema)?.after;
   if (cursor !== null && after === undefined) {
      return createErrorResponse(
         SYNERGY_ERROR_CODE.INVALID_CURSOR,
         HTTP_STATUS.BAD_REQUEST,
      );
   }

   const rows = await listTagsInUse(tx, {
      after,
      limit: toFetchLimit(PAGE_SIZE),
   });
   const page = createPage(rows, PAGE_SIZE, (last) =>
      encodeCursor({ after: last.name }),
   );

   const body: TagsPage = {
      tags: page.items.map(toTag),
      nextCursor: page.nextCursor,
   };
   return Response.json(body);
};
```

File: `SYN/src/server.ts`. Add one line:

```ts
export { listTagsHandler } from './api/list-tags';
```

File: `apps/app/src/app/api/synergy/tags/route.ts`

```ts
import { withApiGuard } from '@sidekick/core/api';
import { listTagsHandler } from '@sidekick/synergy/server';

/** Lists the tags in use, a page at a time (see listTagsHandler) */
export const GET = withApiGuard(listTagsHandler);
```

## Verify step 3

```bash
pnpm -C packages/platform/synergy exec vitest run tests/integration/tags.test.ts -t "the tags in GET|GET /api/synergy/tags"
```

Expected: all pass. Run the closing check.

---

# Step 4 — Rename a tag

**Goal:** one rename shows on every entity that has the tag. The commit is `feat(synergy): rename a tag once for every entity`.

## Step 4.1 — The error code

File: `SYN/src/contracts/errors.ts`

```diff
@@ -33,4 +33,5 @@ export const SYNERGY_ERROR_CODE = Object.freeze({
    DELETE_BLOCKED: 'delete_blocked',
    SAVE_CONFLICT: 'save_conflict',
+   TAG_NAME_IN_USE: 'tag_name_in_use',
 });
 
@@ -76,4 +77,5 @@ export const SYNERGY_ERROR_STATUS: Readonly<
    [SYNERGY_ERROR_CODE.DELETE_BLOCKED]: HTTP_STATUS.CONFLICT,
    [SYNERGY_ERROR_CODE.SAVE_CONFLICT]: HTTP_STATUS.CONFLICT,
+   [SYNERGY_ERROR_CODE.TAG_NAME_IN_USE]: HTTP_STATUS.CONFLICT,
 };
 
```

## Step 4.2 — `renameTag`

> **What and why:** a rename writes one row, so every entity shows the new name on its next read. It does not move `updated_at` of the tagged entities, because nobody changed those notes. Their ETag changes anyway, because it hashes the response. Under the user lock:
>
> 1. The name the tag already has changes nothing and records nothing.
> 2. A name that another tag in use has is refused with 409 `tag_name_in_use`. To make two tags one is a merge (B38). Example: 10 notes have `ml` and 5 have `machine-learning`.
> 3. A name that only an unused tag has is free, and that tag becomes a tombstone. Example: the user removed `ml` from every note last month, and now renames `machine-learning` to `ml`. A refusal would name a tag that no list shows, and nothing frees the name except removing `ml` from ten notes and adding the other one ten times, which is the work that a rename is for.

File: `SYN/src/repository/tags.ts`. Add to the end:

```ts
/** Whether a tag is on at least one entity that is not deleted (D329) */
async function isTagInUse(tx: RlsTx, tagId: string): Promise<boolean> {
   const uses = await selectLiveTagUses(tx, tagId).limit(1);

   return uses.length > 0;
}
```

```ts
/** What renameTag needs to give a tag a new name */
export interface RenameTagPayload {
   /** The id of the tag */
   id: string;
   /** The new name, already parsed by tagNameSchema */
   name: string;
   /** Who is renaming the tag */
   actor: Actor;
}
```

```ts
/**
 * Gives a tag a new name, on every entity that has it. Under the user lock:
 *
 * 1. The name it already has changes nothing and records nothing.
 * 2. A name that another tag in use has is refused: to make them one tag is a
 *    merge (backlog B38).
 * 3. A name that only an unused tag has is free. That tag becomes a tombstone.
 *
 * Throws SynergyError `not_found`, or `tag_name_in_use`.
 */
export const renameTag = withUserLock(async function renameTag(
   tx: RlsTx,
   { id, name, actor }: RenameTagPayload,
): Promise<TagRow> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.id, id), isNull(tags.deletedAt)));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (tag.name === name) {
      return tag;
   }

   const nameHolder = await findLiveTagByName(tx, name);
   if (nameHolder) {
      if (await isTagInUse(tx, nameHolder.id)) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TAG_NAME_IN_USE);
      }

      // Before the rename: the unique index permits one live tag with a name.
      await tx
         .update(tags)
         .set({
            deletedAt: sql`now()`,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, nameHolder.id));
   }

   const renamed = requireRow(
      await tx
         .update(tags)
         .set({
            name,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, id))
         .returning(),
   );

   await recordEvent(tx, {
      kind: 'tag.renamed',
      subjectId: id,
      actor,
      payload: {},
   });

   return renamed;
});
```

The tombstone of the unused tag comes before the rename, because the unique index permits one live tag with a name.

**A mistake to avoid.** The first version compared with ``tag.name.match(`/^${name}$/i`)``. In a string, the slashes and the `i` are plain characters, so the test looked for the text `/ml/i` and never matched. A repeated rename then found the tag itself as the holder of the name and answered 409, which breaks a retry after a lost answer (D272). Both names are already lowercase, so `===` is enough.

## Step 4.3 — The handler and the route

File: `SYN/src/api/rename-tag.ts`

```ts
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { tagNameRequestSchema } from '../contracts/tag';
import { renameTag } from '../repository/tags';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { toTag } from './tag';

/** The dynamic segments of `/api/synergy/tags/[id]` */
export interface TagRouteParams {
   id: string;
}

/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagHandler: ApiHandler<TagRouteParams> =
   async function handleRenameTag({ tx, req, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, tagNameRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const tag = await renameTag(tx, {
            id,
            name: parsed.data.name,
            actor: identifyActor(caller),
         });

         return Response.json(toTag(tag));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
```

File: `SYN/src/server.ts`. Add one line:

```ts
export { renameTagHandler } from './api/rename-tag';
```

File: `apps/app/src/app/api/synergy/tags/[id]/route.ts`

```ts
import { withApiGuard } from '@sidekick/core/api';
import { renameTagHandler } from '@sidekick/synergy/server';

/** Renames a tag on every entity that has it (see renameTagHandler) */
export const PATCH = withApiGuard(renameTagHandler, { lockUser: true });
```

## Verify step 4

```bash
pnpm -C packages/platform/synergy exec vitest run tests/integration/tags.test.ts -t "PATCH /api/synergy/tags/:id"
```

Expected: all pass. Run the closing check.

---

# Step 5 — The scenario tests and the PR

**Goal:** prove every rule of the brief through the guarded routes. The commits of steps 1 to 4 hold the tests of their own step; this is the whole file as merged, and this step needs no code of its own.

File: `SYN/tests/integration/tags.test.ts`

```ts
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

import { createApplyTagHandler } from '../../src/api/apply-tag';
import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
import { listTagsHandler } from '../../src/api/list-tags';
import { createReadEntityHandler } from '../../src/api/read-entity';
import { createRemoveTagHandler } from '../../src/api/remove-tag';
import { renameTagHandler } from '../../src/api/rename-tag';
import { entityReadSchema } from '../../src/contracts/entity';
import {
   tagSchema,
   tagsPageSchema,
   type Tag,
   type TagsPage,
} from '../../src/contracts/tag';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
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
```

The blocks cover:

- **Add:** a new name creates the tag; the same name on a task uses the same tag; `Deep-Work` is stored as `deep-work`; two values of one key on one note; a repeat gives the same answer, one row and one event; a bad name writes nothing; a direct `INSERT` of a bad name fails on the CHECK.
- **Remove:** a repeat answers 200 and writes one event; add, remove and add again leaves one tombstone and one live row.
- **The tagged entity:** `updated_at` moves and `edited_at` and the counters do not; another user's, a missing and a deleted entity answer 404; a module that is off answers 403 `locked` and writes nothing.
- **Read and list:** tags sorted by name, a new ETag for each change, a status change that answers the tags too; a tag on no entity (or only a deleted one) is not listed; 100 tags a page; a wrong cursor is 400; a tag whose only entity is in a module that is off is still listed.
- **Rename:** the new name shows on every entity, with a new ETag, and no entity is touched; the same name writes nothing; a name in use is 409; a name that only an unused tag has is accepted.

## Verify step 5

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: **core 45, synergy 252, sandbox-notes 81, sandbox-tasks 14**. Unit synergy 217. Run the closing check.

Break it once: remove the `requireLiveEntity` call from `createApplyTagHandler` and run `tags.test.ts`. The test "answers 403 locked while its module is off" fails, and so does the 404 test. Put the call back.

The tests were committed with the step that needed them, so this step adds no commit. Push the branch and open the PR:

```bash
git push -u origin feat/synergy/tags
```

The PR title is `feat(synergy): add tags to entities`. Its `checks` job green in CI is the exit check. It proves "`key:value` tags work".

**Deploy order: the migration first, then the new code.** `0025` only adds tables and three outbox kinds, so the old code is not affected. The new code needs the tables.

---

# After the lesson

1. The squash-merged PR is [sidekick#110](https://github.com/mehtapratik/sidekick/pull/110). The plan row of lesson 12 is ✅.
2. The dev database is migrated through Synergy `0025`, sandbox-notes `0002` and sandbox-tasks `0003`. Tests: integration core 45, synergy 252, sandbox-notes 81, sandbox-tasks 14; unit synergy 217.
3. What stays open:
   - **Show a tag as the user typed it** is backlog B40, and the **`no-barrel-imports` gap** is B41, in [[backlogged-unplanned]]. The rest of tags is B38.
   - **Restore** (B36) brings back only the tags that are still live: a rename may have made an unused one a tombstone.
   - **Search by tag** (3b) reads `tag_applications` by `tag_id`, which has its own index.
   - **A screen for tags** comes with the 3b lessons.
