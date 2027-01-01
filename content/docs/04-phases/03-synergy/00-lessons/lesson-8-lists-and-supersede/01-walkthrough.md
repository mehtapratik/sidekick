---
publish: true
id: build.phase-3.lesson-8
title: "Synergy Lesson 8 Walkthrough: Lists and Supersede"
created: 2026-12-19
updated: 2027-01-01
kind: guidance
version: 1.0.4
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - api
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/00-brief]]"
---

# Synergy Lesson 8 Walkthrough — Lists and Supersede

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/00-brief|lesson 8]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Lesson 6 made solo relationships: one source, one target. This lesson adds two things. A **list** is one source with an ordered list of targets; each **member** is a complete edge with its own target and snapshot, and the database refuses a bad member. A **supersede** is a `superseded-by` link from an old entity to each replacement; the first one asks the user to confirm, then marks the old entity `superseded`, and removing the last one marks it `active` again.

You build: the list columns and a composite foreign key; a position helper on `fractional-indexing`; the list request contracts; list create, member add and `GET /relationships/:id`; member moves and list deletes; error details in the response body; supersede with confirmation; and a file of scenario tests.

It implements the overview's Tables (`relationships`: role, composite FK, positions) and Write path ("Supersede") ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]) and [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (supersede).

It shipped as [sidekick#90](https://github.com/mehtapratik/sidekick/pull/90), one squash-merged PR from the branch `feat/synergy/lists-and-supersede`, built in six segments. What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/02-notes|the notes]].

Run every command from the Sidekick repo root (`~/Projects/sidekick`) unless a step says otherwise.

> **Post note (2026-12-24):** [sidekick#105](https://github.com/mehtapratik/sidekick/pull/105) took the list and member contracts out of `@sidekick/synergy/contracts`, because the MVP makes solo relationships only ([[D326]]). `contracts/index.ts` no longer exports `createListRelationshipRequestSchema`, `createMemberRelationshipRequestSchema`, `createRelationshipRequestSchema`, `CreateRelationshipRequest`, `relationshipWithMembersSchema` or `RelationshipWithMembers`. Synergy imports them from `./relationship`, and the API still accepts lists. The export block in this page shows the file as this lesson merged it.

> **Post note (2026-12-30):** [sidekick#115](https://github.com/mehtapratik/sidekick/pull/115) made `Relationship` a union on `role` ([[D331]]), which closed backlog item B29. The row types are now in `repository/relationship-row.ts`, where `toRelationshipRow` and `requireRelationshipRole` replace `hasTarget`, `requireTarget` and `requireMember`. `createRelationshipList` and `getLiveRelationshipDetail` answer the list's own fields with its `members`, not `{ list, members }` or `{ relationship, members }`. `relationshipWithMembersSchema` is gone: a list always has its `members`, so `relationshipSchema` is enough, and `PATCH /relationships/:id` answers a list with its `members` too. The table and the rest of the JSON are the same. The code in this page shows the lesson as it was merged.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

## How to read this page

- **Each file appears once, in its final form, at the step that first needs it.** A file that several segments extend (such as `repository/relationships.ts`) is shown one declaration at a time. When a declaration shown early also holds code from a later segment, the step says so. Type the later part when you reach its segment, or type the final form at once: the tests of the earlier segment still pass.
- **Imports.** Add the imports your editor offers, and remove the ones the linter calls unused. Prettier sorts them. Where a step changes the imports of a file, it shows the final import block.
- **Paths.** `SYN` below means `packages/platform/synergy`. Every path in a step is written in full.
- **Counts.** The test counts come from the segment handovers in the brief. They are the counts after each segment.
- **Who typed what.** Pratik typed the code of segments 1 to 5. In segment 6 the coach wrote the scenario test file at Pratik's request. The coach also wrote the backlog items B27 and B28.

## Where the build differs from the brief

The brief's "Decisions settled before the segments" already replaced its Steps in some places (no `/links` routes, `fractional-indexing`, `COLLATE "C"`, `after` instead of a raw position). The segments then changed these things:

- **`parent_role` is a generated column**, not a real column with CHECKs. It is always `list` when `parent_id` is set, so a client can never write `member` into it.
- **drizzle-kit writes the FK before the UNIQUE it needs.** One line in the unapplied migration `0019` was moved by hand (step 1.5).
- **Names.** The position helper is `createRelationshipPositionBetween` and `createRelationshipPositions` in `relationship-positions.ts` (D273: `create*` builds a value). The read is `getLiveRelationshipDetail` with `RelationshipDetailRows`.
- **Dedicated 422 codes, never `validation_failed` at 422.** `not_a_list`, `not_a_member` and `type_fixed`. Core's `validation_failed` is a 400 with an `issues` array; one code with two bodies would confuse a client ([[D287]]).
- **The move decision is a position function.** `createMovedRelationshipPosition` returns the key a member has after the move; a member already in place keeps its key, so the plan sees "nothing changes".
- **A `PATCH { attached: false }` on a list also takes the members**, the same as `DELETE`. It also marks a superseded source active when it removes the last `superseded-by`.
- **A list's label can change**: `requireAllowedChange` checks only the source of a list.
- **A retype to or from `superseded-by` reuses `type_fixed`** (422), not `validation_failed`.
- **A `superseded-by` list is refused by zod** (400): supersede is solo only.
- **Core changed.** `createErrorResponse` takes an optional third argument, `details`, written beside `code` in the body.
- **The confirmation body schema is `supersedeConfirmationBodySchema`**: the `referencedBy` body belongs to supersede.
- **The checks run before the confirmation.** A supersede that closes a loop answers `cycle`, never `confirmation_required`.

## Before you start

The branch comes from `main` after lesson 7 (staleness) merged. The dev database is migrated through Synergy `0018`.

```bash
git switch main && git pull
git switch -c feat/synergy/lists-and-supersede
pnpm install
pnpm test:integration --output-logs=errors-only
```

Expected: green. `--output-logs=errors-only` hides the pass counts. To see them:

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

At this point: **core 41, synergy 116, sandbox-notes 11, sandbox-tasks 11**. The Synergy unit tests (`pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`) count **57**.

Every segment's Verify ends with the closing check:

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
```

Expected: 35 of 35 tasks pass, Prettier clean. `next build` catches route typing that `typecheck` misses.

Four rules from the brief decide what the code does:

1. **A row is a solo, a list or a member.** A list has no target. A member has a target, a parent list and a position. Each member copies its list's `from_id` and `type`, and the database keeps the copies equal.
2. **The server makes position keys.** A client says where (`after`: a member id, `null` for first, left out for last). Creating, moving or removing a member writes one row.
3. **Supersede is a solo `superseded-by` link** from the old entity to a replacement. The first one answers 409 `confirmation_required` with `referencedBy` until the request sends `confirm: true`.
4. **The status is `superseded` exactly while a live `superseded-by` leaves the entity.** Only creating and removing that link moves the status.

---

# Segment 1 — The list columns and the composite FK

**Goal:** the database alone refuses a bad list row. No API change yet, apart from the type fallout of a nullable `to_id`.

## Step 1.1 — The concepts, shown

> **What and why:** three facts the schema depends on. Show them before you write the migration.

1. **Fractional keys.** An integer position makes an insert renumber every row after it. A key between two keys writes one row. In a Node REPL from `packages/platform/synergy` (after step 2.1 installs the package):

   ```js
   const { generateKeyBetween } = await import('fractional-indexing');
   generateKeyBetween(null, null); // 'a0'
   generateKeyBetween('a0', null); // 'a1'
   generateKeyBetween(null, 'a0'); // 'Zz'
   generateKeyBetween('a0', 'a1'); // 'a0V'
   ```

2. **Collation.** In the Supabase SQL editor (or `psql` on the dev database):

   ```sql
   SELECT x FROM (VALUES ('a'), ('B'), ('Zz'), ('a0')) v(x) ORDER BY x;
   SELECT x FROM (VALUES ('a'), ('B'), ('Zz'), ('a0')) v(x) ORDER BY x COLLATE "C";
   ```

   The first query sorts like a dictionary (`a`, `a0`, `B`, `Zz`). The second sorts by bytes (`B`, `Zz`, `a`, `a0`). The keys need byte order: `Zz` must come before `a0`.

3. **MATCH SIMPLE.** Postgres skips a composite foreign key when any of its columns is null. A solo row (`parent_id` null) is not checked by the FK at all. That is why `type` is NOT NULL: a member with a null type would skip the check.

## Step 1.2 — The roles

> **What and why:** the three roles as one tuple, so the schema's CHECK and the contract read the same values.

File: `SYN/src/contracts/relationship.ts`. Add at the top, under the imports:

```ts
/** What role the relationship entry represents: solo relationship, list,
 * or a member of a list */
export const RELATIONSHIP_ROLES = ['solo', 'list', 'member'] as const;
```
```ts
/** Role of the relationship entry: solo, list or member */
export type RelationshipRole = (typeof RELATIONSHIP_ROLES)[number];
```

## Step 1.3 — A byte-ordered text column

> **What and why:** Drizzle's `text()` builder does not write `COLLATE "C"`. A `customType` writes the exact SQL type, so `db:generate` emits it. Do not edit the generated SQL instead.

File: `SYN/src/db/schema/columns.ts`. Add `customType` to the `drizzle-orm/pg-core` import, and this at the end of the file:

```ts
/**
 * Text that sorts by bytes, not by the database's dictionary order. Position
 * keys need it: 'Zz' must sort before 'a0', and the default collation puts it last.
 */
export const bytewiseText = customType<{ data: string }>({
   dataType: () => 'text COLLATE "C"',
});
```

## Step 1.4 — The schema

> **What and why:** the list columns and the constraints that make a bad row impossible. Pratik designed and wrote the FK and the CHECKs.

File: `SYN/src/db/schema/relationships.ts` (final form)

```ts
import { sql } from 'drizzle-orm';
import {
   boolean,
   check,
   foreignKey,
   index,
   integer,
   pgTable,
   text,
   unique,
   uniqueIndex,
   uuid,
} from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { RELATIONSHIP_ROLES } from '../../contracts/relationship';
import {
   bytewiseText,
   createInListCheck,
   createProvenanceChecks,
   provenance,
} from './columns';
import { entityIndex } from './entity-index';
import { createOwnRowsPolicy } from './policies';
import { relationshipTypes } from './relationship-types';

/**
 * One row per relationship between two entities. A relationship is polymorphic: both ends are
 * entity_index ids, whichever provider owns the entity. A row is a solo, a list
 * (no target; it groups its members) or a member (one target of a list).
 *
 * Delete model: soft delete, tombstones visible (D66). The mentions panel must
 * explain why a relationship is gone, and a restore brings back one delete's batch.
 * RLS compares only user_id; the repository filters deleted_at in each query
 * that wants live relationships.
 */
export const relationships = pgTable(
   'relationships',
   {
      // Client-generated: the editor writes it into the mark before the save.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      role: text('role', { enum: RELATIONSHIP_ROLES })
         .notNull()
         .default('solo'),
      // Never changes after creation.
      fromId: uuid('from_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      toId: uuid('to_id').references(() => entityIndex.id, {
         onDelete: 'cascade',
      }),
      // The list a member belongs to. Null for a list and for a solo.
      parentId: uuid('parent_id'),
      // Always 'list' for a member: the database fills it in, so the foreign key
      // below can only point at a list row.
      parentRole: text('parent_role').generatedAlwaysAs(
         sql`CASE WHEN parent_id IS NULL THEN NULL ELSE 'list' END`,
      ),
      // The member's place in its list: a fractional text key
      // that sorts between its neighbours' keys.
      position: bytewiseText('position'),
      // Optional, user content, stored as written.
      label: text('label'),
      // Never empty (so the foreign key can't be skipped): an untyped relationship
      // uses the system type 'untyped'.
      type: text('type')
         .notNull()
         .default('untyped')
         .references(() => relationshipTypes.sourceKey),
      // The target's version and revision when the relationship was made or last
      // confirmed: what "the target changed since" compares against.
      toVersion: integer('to_version'),
      toRevision: integer('to_revision'),
      // Held by a field, the relationships panel or the API.
      attached: boolean('attached').notNull().default(false),
      // Held by a direct or alias mention in the source's content.
      mentioned: boolean('mentioned').notNull().default(false),
      ...timestamps,
      ...provenance,
      ...tombstone,
      // Groups the tombstones one delete wrote, so a restore brings back
      // exactly that batch.
      deletionBatchId: uuid('deletion_batch_id'),
   },
   (self) => [
      index('relationships_to_id_idx').on(self.toId),
      index('relationships_from_id_idx').on(self.fromId),
      index('relationships_user_id_type_idx').on(self.userId, self.type),
      unique('relationships_list_key').on(
         self.id,
         self.fromId,
         self.type,
         self.role,
      ),
      // A member's list: same source, same type, and a row whose role is
      // 'list' (parent_role is always 'list'). NO ACTION on purpose, so a
      // member's type can't change, and a list row can't be hard-deleted
      // while members point at it.
      foreignKey({
         name: 'relationships_parent_fk',
         columns: [self.parentId, self.fromId, self.type, self.parentRole],
         foreignColumns: [self.id, self.fromId, self.type, self.role],
      }),
      check(
         'relationships_role_check',
         createInListCheck(self.role, RELATIONSHIP_ROLES),
      ),
      check(
         'relationships_target_check',
         sql`(
            (
               ${self.role} = 'list' AND 
               num_nulls(${self.toId}, ${self.toVersion}, ${self.toRevision}) = 3
            )
            OR 
            (
               ${self.role} != 'list' AND
               num_nulls(${self.toId}, ${self.toVersion}, ${self.toRevision}) = 0
            )
         )`,
      ),
      check(
         'relationships_member_check',
         sql`(
            (
               ${self.role} != 'member' AND
               num_nulls(${self.position}, ${self.parentId}, ${self.parentRole}) = 3
            )
            OR
            (
               ${self.role} = 'member' AND
               num_nulls(${self.position}, ${self.parentId}, ${self.parentRole}) = 0
            )
         )`,
      ),
      check(
         'relationships_snapshot_check',
         sql`${self.toVersion} > 0 AND ${self.toRevision} >= 0`,
      ),
      // A live relationship needs a reason to live: a mention of one of the two kinds.
      check(
         'relationships_live_check',
         sql`${self.deletedAt} IS NOT NULL OR ${self.attached} OR ${self.mentioned}`,
      ),
      uniqueIndex('relationships_parent_position_idx')
         .on(self.parentId, self.position)
         .where(sql`${self.deletedAt} IS NULL`),
      ...createProvenanceChecks('relationships', self),
      createOwnRowsPolicy('relationships', self),
   ],
);
```

**How:**

- `relationships_list_key` is a UNIQUE on `(id, from_id, type, role)`. A foreign key can only point at columns that are unique together. It is wider than the primary key, so it can never refuse a row the primary key accepts.
- `relationships_parent_fk` points `(parent_id, from_id, type, parent_role)` at `(id, from_id, type, role)` of the same table. A member's parent must have the same source, the same type and the role `list`. `parent_role` is generated, so it is always `list`. NO ACTION: a member's type cannot change, and a list cannot be hard-deleted while members point at it.
- `relationships_target_check`: a list has none of the three target columns; a solo or a member has all three. `num_nulls` counts them.
- `relationships_member_check`: a member has a position, a parent and a parent role; a solo or a list has none.
- `relationships_parent_position_idx`: two live members of one list cannot share a position. A tombstone can.
- `relationships_target_check` keeps two trailing spaces (after `AND` and `OR`). drizzle-kit stores the exact text in the snapshot; do not clean them up, or the next `db:generate` writes a new migration.

## Step 1.5 — The migration

```bash
pnpm db:generate
```

Expected: a new file `SYN/src/db/migrations/0019_<name>.sql` (the name is random; the lesson's file is `0019_nice_shadowcat.sql`), its snapshot and a journal entry.

**Gotcha:** drizzle-kit writes `relationships_parent_fk` above `relationships_list_key`. Postgres then refuses the FK (`there is no unique constraint matching given keys for referenced table`). Before you migrate, move the `relationships_list_key` line above the `relationships_parent_fk` line. The migration is not applied yet, so this is not an edit of applied history ([[D280]]).

File: `SYN/src/db/migrations/0019_nice_shadowcat.sql` (final form)

```sql
ALTER TABLE "relationships" DROP CONSTRAINT "relationships_role_check";--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "to_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "to_version" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "to_revision" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "parent_role" text GENERATED ALWAYS AS (CASE WHEN parent_id IS NULL THEN NULL ELSE 'list' END) STORED;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "position" text COLLATE "C";--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_list_key" UNIQUE("id","from_id","type","role");--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_parent_fk" FOREIGN KEY ("parent_id","from_id","type","parent_role") REFERENCES "public"."relationships"("id","from_id","type","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "relationships_parent_position_idx" ON "relationships" USING btree ("parent_id","position") WHERE "relationships"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_target_check" CHECK ((
            (
               "relationships"."role" = 'list' AND 
               num_nulls("relationships"."to_id", "relationships"."to_version", "relationships"."to_revision") = 3
            )
            OR 
            (
               "relationships"."role" != 'list' AND
               num_nulls("relationships"."to_id", "relationships"."to_version", "relationships"."to_revision") = 0
            )
         ));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_member_check" CHECK ((
            (
               "relationships"."role" != 'member' AND
               num_nulls("relationships"."position", "relationships"."parent_id", "relationships"."parent_role") = 3
            )
            OR
            (
               "relationships"."role" = 'member' AND
               num_nulls("relationships"."position", "relationships"."parent_id", "relationships"."parent_role") = 0
            )
         ));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_role_check" CHECK ("relationships"."role" IN ('solo', 'list', 'member'));
```

```bash
pnpm db:migrate
```

Expected: Synergy applies `0019`. The dev database is now migrated through Synergy `0019`.

## Step 1.6 — The type fallout

> **What and why:** `to_id`, `to_version` and `to_revision` are now nullable, so TypeScript stops every place that read them as numbers and strings. Narrow the type once, where a query proves a target exists.

File: `SYN/src/repository/outbox.ts`. Export `RelationshipEnds` and make `toId` optional:

```ts
/** The two entities a relationship joins, so a reader needn't look the relationship up */
export interface RelationshipEnds {
   fromId: string;
   toId?: string;
}
```

File: `SYN/src/repository/relationships.ts`. Add these under `RelationshipRow`:

```ts
/** A row that has a target: a solo or a member. A list row has none. */
export interface TargetedRelationshipRow extends RelationshipRow {
   role: Exclude<RelationshipRow['role'], 'list'>;
   toId: string;
   toVersion: number;
   toRevision: number;
}
```
```ts
/**
 * Tells whether a row has a target. `relationships_target_check` keeps the
 * three target columns null together, so testing one covers all three.
 */
export function hasTarget(
   row: RelationshipRow,
): row is TargetedRelationshipRow {
   return row.toId !== null;
}
```
```ts
/**
 * Narrows a row to one with a target, for a caller that knows it has one (a
 * query that joined on `to_id`). A row without one is a bug in the caller.
 */
function requireTarget(row: RelationshipRow): TargetedRelationshipRow {
   if (!hasTarget(row)) {
      throw new Error(`Relationship ${row.id} is a list and has no target`);
   }

   return row;
}
```
```ts
/** The entities a row joins, for an outbox payload */
function toRelationshipEnds(row: RelationshipRow): RelationshipEnds {
   return { fromId: row.fromId, toId: row.toId ?? undefined };
}
```

Use `toRelationshipEnds(row)` for every outbox payload that carried `{ fromId, toId }` (`createRelationship`, `updateRelationship`, `moveRelationshipSnapshot`, `deleteRelationship`). Their final forms are in later steps.

In the same file, the two list readers return rows with a target. The inner join on `to_id` leaves a list row out, and `requireTarget` tells TypeScript so:

```ts
/** A listed relationship with the entity it relates to */
export interface RelationshipListRow {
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
export async function listRelationships(
   tx: RlsTx,
   options: ListRelationshipsOptions,
): Promise<RelationshipListRow[]> {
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
/** A live outgoing reference with its target's index row */
export interface OutgoingReferenceRow {
   relationship: TargetedRelationshipRow;
   /** The target's index row; it may be a tombstone */
   target: EntityIndexRow;
}
```
```ts
/**
 * Every live reference from an entity, each with its target's index row, in
 * one statement on `relationships_from_id_idx`. Associations are left out:
 * only a reference can be stale. A deleted target still comes back (its
 * tombstone), because a deleted target calls for attention. Oldest first.
 * RLS limits all three tables to the user's own rows.
 */
export async function listOutgoingReferences(
   tx: RlsTx,
   entityId: string,
): Promise<OutgoingReferenceRow[]> {
   const rows = await tx
      .select({ relationship: relationships, target: entityIndex })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relationships.toId))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(relationships.fromId, entityId),
            isNull(relationships.deletedAt),
            eq(relationshipTypes.kind, 'reference'),
         ),
      )
      // A stable order keeps the roll-up's ids, and so the ETag, the same
      // from one read to the next
      .orderBy(relationships.createdAt, relationships.id);

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireTarget(row.relationship),
   }));
}
```

`moveRelationshipSnapshot` refuses a list (it has no target) and takes the event's "to" counters from the request, because the updated row's counters are nullable now:

```ts
/**
 * Moves a reference's snapshot to the target's counters the author confirmed
 * ("the link still holds"). Only the snapshot columns change: no counter moves on
 * either end. decideSnapshotMove decides; this function reads, checks, writes and
 * records:
 *
 * 1. An association has no snapshot to move.
 * 2. Both ends must be live and unlocked, because the write changes a relationship (D281).
 * 3. A request that matches the snapshot writes nothing and records nothing (D272).
 *
 * Throws SynergyError `not_found`, `locked`, `not_a_reference` or `snapshot_outdated`.
 */
export const moveRelationshipSnapshot = withUserLock(
   async function moveRelationshipSnapshot(
      tx: RlsTx,
      payload: MoveRelationshipSnapshotPayload,
   ): Promise<RelationshipRow> {
      const {
         relationshipId,
         requested,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const type = await getRelationshipType(tx, current.type);
      // A list has no target to compare against, so no snapshot
      if (type?.kind !== 'reference' || !hasTarget(current)) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_REFERENCE);
      }

      const { target } = await requireLiveEnds(
         tx,
         current.fromId,
         current.toId,
         linkableTypes,
         enabledFeatures,
      );

      const move = decideSnapshotMove({ requested, current, target });
      if (move === 'outdated') {
         throw new SynergyError(SYNERGY_ERROR_CODE.SNAPSHOT_OUTDATED);
      }
      if (move === 'unchanged') {
         return current;
      }

      const moved = requireRow(
         await tx
            .update(relationships)
            .set({
               toVersion: requested.toVersion,
               toRevision: requested.toRevision,
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.snapshot_moved',
         actor,
         payload: {
            ...toRelationshipEnds(moved),
            from: { version: current.toVersion, revision: current.toRevision },
            to: {
               version: requested.toVersion,
               revision: requested.toRevision,
            },
         },
      });

      return moved;
   },
);
```

File: `SYN/src/repository/relationship-update-plan.ts`. `RelationshipEventSubject.ends` becomes `RelationshipEnds`:

```ts
/** Who and what the events of one update are about */
export interface RelationshipEventSubject {
   /** The relationship's id */
   subjectId: string;
   /** Who made the change */
   actor: Actor;
   /** The two entities the relationship joins */
   ends: RelationshipEnds;
}
```

File: `SYN/src/contracts/relationship.ts`. The relationship the API returns gets `role`, and the target and list fields become optional:

```ts
/**
 * A relationship as Synergy's API returns it: its fields, never its owner or
 * provenance. Timestamps are ISO 8601 strings.
 */
export const relationshipSchema = z.object({
   id: z.uuid(),
   role: z.enum(RELATIONSHIP_ROLES),
   fromId: z.uuid(),
   // Left out for a list: it has no target
   toId: z.uuid().optional(),
   // The list a member belongs to, and its place in that list
   parentId: z.uuid().optional(),
   position: z.string().optional(),
   // A relationship type's source key: 'untyped', 'violates'
   type: z.string(),
   label: z.string().optional(),
   // The target's version and revision when the relationship was made or last
   // confirmed. Left out for a list.
   toVersion: z.int().optional(),
   toRevision: z.int().optional(),
   attached: z.boolean(),
   mentioned: z.boolean(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});
```

File: `SYN/src/api/relationship.ts`. The mapper fills the new fields:

```ts
/** Maps a relationships row to the Relationship the API returns */
export function toRelationship(row: RelationshipRow): Relationship {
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
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}
```

```bash
pnpm turbo typecheck --output-logs=errors-only
```

Expected: no errors. Fix any other place it names in the same way. Solo behaviour does not change. The one visible change: every relationship in a response now carries `role` (`"solo"` for every existing row).

## Step 1.7 — The schema tests

> **What and why:** each test inserts rows in SQL as `app_runtime` and asserts the name of the constraint that refuses them. A test that only expects "it throws" passes for the wrong reason.

File: `SYN/tests/integration/relationship-lists-schema.test.ts` (new)

```ts
import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAuthDb } from '@sidekick/test-utils/db';

import { relationships } from '../../src/db/schema/relationships';
import { registerEntity } from '../../src/repository/entities';

// The database alone refuses a bad list row: these tests write rows as
// app_runtime, with no API in between, and read the constraint's name off the
// error (Drizzle wraps the Postgres error as its `cause`).
const testAuthDb = createTestAuthDb();

const owner = randomUUID();

type NewRow = typeof relationships.$inferInsert;

function refusedBy(constraintName: string) {
   return {
      cause: expect.objectContaining({ constraint_name: constraintName }),
   };
}

async function registerNewEntity() {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider: 'sandbox-notes',
         type: 'note',
         displayName: 'an entity',
         actor: { kind: 'human', id: owner },
      }),
   );
   return id;
}

// Inserts one row with the columns every row needs; a test names only what it is about
function insertRow(row: Pick<NewRow, 'role' | 'fromId'> & Partial<NewRow>) {
   const id = row.id ?? randomUUID();
   return withRLS(owner, async (tx) => {
      await tx.insert(relationships).values({
         type: 'cites',
         userId: owner,
         attached: true,
         actorKind: 'human',
         actorId: owner,
         ...row,
         id,
      });
      return id;
   });
}

// A solo or a member points at a target, so it carries that target's snapshot
function pointAt(toId: string) {
   return { toId, toVersion: 1, toRevision: 0 };
}

// A list of `cites` from a fresh note, and a target to point members at
async function insertList() {
   const fromId = await registerNewEntity();
   const toId = await registerNewEntity();
   const listId = await insertRow({ role: 'list', fromId });
   return { fromId, toId, listId };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'lists-schema-owner@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
});

describe('relationships table: lists and members', () => {
   it('accepts a list with members and sorts their positions by bytes', async () => {
      const { fromId, toId, listId } = await insertList();
      const insertMember = (position: string) =>
         insertRow({
            role: 'member',
            fromId,
            parentId: listId,
            position,
            ...pointAt(toId),
         });

      // 'Zz' is the key before 'a0'; the default collation would put it last
      const first = await insertMember('a1');
      const second = await insertMember('a0');
      const third = await insertMember('Zz');

      const members = await withRLS(owner, (tx) =>
         tx
            .select({ id: relationships.id })
            .from(relationships)
            .where(eq(relationships.parentId, listId))
            .orderBy(asc(relationships.position)),
      );
      expect(members.map((member) => member.id)).toEqual([
         third,
         second,
         first,
      ]);
   });

   it('refuses a member whose parent is a member', async () => {
      const { fromId, toId, listId } = await insertList();
      const memberId = await insertRow({
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      });

      await expect(
         insertRow({
            role: 'member',
            fromId,
            parentId: memberId,
            position: 'a0',
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_parent_fk'));
   });

   it('refuses a member with another from or another type than its list', async () => {
      const { fromId, toId, listId } = await insertList();
      const otherFromId = await registerNewEntity();
      const member = {
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      } as const;

      await expect(
         insertRow({ ...member, fromId: otherFromId }),
      ).rejects.toMatchObject(refusedBy('relationships_parent_fk'));
      await expect(
         insertRow({ ...member, type: 'violates' }),
      ).rejects.toMatchObject(refusedBy('relationships_parent_fk'));
   });

   it('refuses a list with a target, and a solo or a member without one', async () => {
      const { fromId, toId, listId } = await insertList();

      await expect(
         insertRow({ role: 'list', fromId, ...pointAt(toId) }),
      ).rejects.toMatchObject(refusedBy('relationships_target_check'));
      await expect(insertRow({ role: 'solo', fromId })).rejects.toMatchObject(
         refusedBy('relationships_target_check'),
      );
      await expect(
         insertRow({
            role: 'member',
            fromId,
            parentId: listId,
            position: 'a0',
         }),
      ).rejects.toMatchObject(refusedBy('relationships_target_check'));
   });

   it('refuses a member without a parent or a position, and a solo with either', async () => {
      const { fromId, toId, listId } = await insertList();

      await expect(
         insertRow({
            role: 'member',
            fromId,
            position: 'a0',
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_member_check'));
      await expect(
         insertRow({
            role: 'member',
            fromId,
            parentId: listId,
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_member_check'));
      await expect(
         insertRow({
            role: 'solo',
            fromId,
            position: 'a0',
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_member_check'));
   });

   it('refuses two live members at one position, but a tombstone may share it', async () => {
      const { fromId, toId, listId } = await insertList();
      const member = {
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      } as const;
      await insertRow(member);

      await expect(insertRow(member)).rejects.toMatchObject(
         refusedBy('relationships_parent_position_idx'),
      );
      await expect(
         insertRow({ ...member, deletedAt: new Date() }),
      ).resolves.toBeTypeOf('string');
   });

   it('refuses a type change on a member, and on a list that has members', async () => {
      const { fromId, toId, listId } = await insertList();
      const memberId = await insertRow({
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      });
      const changeType = (id: string) =>
         withRLS(owner, (tx) =>
            tx
               .update(relationships)
               .set({ type: 'violates' })
               .where(eq(relationships.id, id)),
         );

      await expect(changeType(memberId)).rejects.toMatchObject(
         refusedBy('relationships_parent_fk'),
      );
      await expect(changeType(listId)).rejects.toMatchObject(
         refusedBy('relationships_parent_fk'),
      );
   });
});
```

**How:** `refusedBy` reads `cause.constraint_name` from the Postgres error. `insertList` makes a list with two members. The tests cover: a valid list sorts by bytes (`Zz` before `a0`); a member of a member (FK); another `from` or `type` (FK); a list with a target, and a solo or member without one (target CHECK); a member without parent or position, and a solo with one (member CHECK); two live members at one position (unique index), with a tombstone allowed; a type change on a member or on a list with members (FK, NO ACTION).

## Verify segment 1

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 123** (116 + 7), sandbox-notes 11, sandbox-tasks 11.

Prove the tests: remove `COLLATE "C"` (make `position` a plain `text`), and the order test fails. Take `type` out of the FK, and the "another type" and "type change" tests fail. Undo both.

Run the closing check. Commit and push: `feat(synergy): add list and member columns to relationships`.

---

# Segment 2 — The position helper and the list contracts

**Goal:** a pure, unit-tested way to make a key, and the zod shapes of every list request.

## Step 2.1 — The dependency

```bash
pnpm -C packages/platform/synergy add fractional-indexing@^4.0.0
```

Expected: `"fractional-indexing": "^4.0.0"` in `SYN/package.json`. If a later `typecheck` fails on a missing package in `node_modules` (Pratik's failed on `@emnapi/core`), run `pnpm install --frozen-lockfile`.

## Step 2.2 — The position helper

> **What and why:** our own wrapper around the library. The library returns a key for swapped neighbours (`'a1'`, `'a0'` gives `a0V`) without an error, and throws only for equal keys, with an empty message. The guard turns both into a clear bug.

File: `SYN/src/repository/relationship-positions.ts` (new)

```ts
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * A position key that sorts between `before` and `after`. Leave `before` out
 * for the start of a list and `after` for the end. Keys sort in byte order,
 * as the `COLLATE "C"` column does.
 */
export function createRelationshipPositionBetween(
   before?: string | undefined,
   after?: string | undefined,
): string {
   // The library returns a key for swapped neighbours without an error, which
   // would put a member in the wrong place
   if (before !== undefined && after !== undefined && before >= after) {
      throw new Error(`Position ${before} does not sort before ${after}`);
   }

   return generateKeyBetween(before, after);
}

/** `count` increasing position keys for the members of a new list */
export function createRelationshipPositions(count: number): string[] {
   return generateNKeysBetween(undefined, undefined, count);
}
```

File: `SYN/src/repository/relationship-positions.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import {
   createRelationshipPositionBetween,
   createRelationshipPositions,
} from './relationship-positions';

const byteOrder = (a: string, b: string) =>
   Buffer.compare(Buffer.from(a), Buffer.from(b));

describe('createRelationshipPositionBetween', () => {
   it('makes the first key of an empty list', () => {
      expect(createRelationshipPositionBetween(undefined, undefined)).toBe(
         'a0',
      );
   });

   it('makes a key before the first', () => {
      const key = createRelationshipPositionBetween(undefined, 'a0');
      expect(key < 'a0').toBe(true);
   });

   it('makes a key after the last', () => {
      const key = createRelationshipPositionBetween('a0', undefined);
      expect(key > 'a0').toBe(true);
   });

   it('makes a key between two neighbours', () => {
      const key = createRelationshipPositionBetween('a0', 'a1');
      expect('a0' < key && key < 'a1').toBe(true);
   });

   it('keeps 50 inserts at the same place in order, each key new', () => {
      const keys = ['a0', 'a1'];
      for (let i = 0; i < 50; i += 1) {
         // Always right after the first member, before the one added last
         keys.splice(1, 0, createRelationshipPositionBetween(keys[0], keys[1]));
      }
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(keys.length);
   });

   it('sorts every key the same with `<` as in byte order', () => {
      const keys = [
         createRelationshipPositionBetween(undefined, 'a0'),
         ...createRelationshipPositions(100),
         createRelationshipPositionBetween('a0', 'a1'),
      ];
      for (const a of keys) {
         for (const b of keys) {
            expect(a < b).toBe(byteOrder(a, b) < 0);
         }
      }
   });

   it('throws when before is not smaller than after', () => {
      expect(() => createRelationshipPositionBetween('a0', 'a0')).toThrow();
      expect(() => createRelationshipPositionBetween('a1', 'a0')).toThrow();
   });
});

describe('createRelationshipPositions', () => {
   it('makes increasing keys', () => {
      const keys = createRelationshipPositions(3);
      expect(keys).toEqual(['a0', 'a1', 'a2']);
   });

   it('makes no key for a count of zero', () => {
      expect(createRelationshipPositions(0)).toEqual([]);
   });
});
```

**How:** the helper takes keys, never ids. The repository reads the neighbour keys under the user lock (segments 3 and 4). `createRelationshipPositions(3)` gives `a0`, `a1`, `a2`; a count of 0 gives `[]`. The byte-order test is the reason for `COLLATE "C"`: JavaScript's `<` compares UTF-16 code units, Postgres `"C"` compares bytes, and they agree for the keys' alphabet `0-9A-Za-z`.

## Step 2.3 — The request contracts

> **What and why:** one body per role, as a discriminated union on `role`. A body with no `role` is a solo, as before.

File: `SYN/src/contracts/relationship.ts`. Replace `createRelationshipRequestSchema` and `CreateRelationshipRequest` with these. The `refine` that refuses a `superseded-by` list and the solo `confirm` field come from segment 5:

```ts
const relationshipLabelSchema = z
   .string()
   .min(1)
   .max(RELATIONSHIP_LABEL_MAX_LENGTH);
```
```ts
/** The body of `POST /api/synergy/relationships` for a solo relationship */
export const createSoloRelationshipRequestSchema = z.object({
   // A body without `role` is a solo relationship, as before lists existed
   role: z.literal('solo').default('solo'),
   // Client-generated, so a retry names the same relationship
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relationship type's source key. Left out, the relationship is 'untyped'.
   type: z.string().min(1).optional(),
   label: relationshipLabelSchema.optional(),
   // Only for `superseded-by`: the client has shown the warning to the user
   confirm: z.boolean().optional(),
});
```
```ts
/**
 * The body of `POST /api/synergy/relationships` for a list: the list and its
 * first members in order. Every member gets the list's `fromId` and `type`.
 */
export const createListRelationshipRequestSchema = z.object({
   role: z.literal('list'),
   id: z.uuid(),
   fromId: z.uuid(),
   // A supersede is solo only: each replacement is its own link
   type: z
      .string()
      .min(1)
      .refine((type) => type !== SUPERSEDED_BY_RELATIONSHIP_TYPE),
   label: relationshipLabelSchema.optional(),
   members: z.array(z.object({ id: z.uuid(), toId: z.uuid() })).min(1),
});
```
```ts
/**
 * The body of `POST /api/synergy/relationships` for one more member of a list.
 * Its `fromId` and `type` come from the list, never from the client.
 */
export const createMemberRelationshipRequestSchema = z.object({
   role: z.literal('member'),
   id: z.uuid(),
   parentId: z.uuid(),
   toId: z.uuid(),
   // Left out: last in the list. `null`: first. A member's id: right after it.
   after: z.uuid().nullable().optional(),
});
```
```ts
/** The body of `POST /api/synergy/relationships` */
export const createRelationshipRequestSchema = z.discriminatedUnion('role', [
   createSoloRelationshipRequestSchema,
   createListRelationshipRequestSchema,
   createMemberRelationshipRequestSchema,
]);
```
```ts
/** The body of `POST /api/synergy/relationships` */
export type CreateRelationshipRequest = z.infer<
   typeof createRelationshipRequestSchema
>;
```

The update body gets `after`:

```ts
/**
 * The body of `PATCH /api/synergy/relationships/:id`: the end state of the fields the
 * client wants to change (D272), never a step. A field left out stays as it
 * is. `label: null` clears the label. `fromId` and `toId` can't change.
 */
export const updateRelationshipRequestSchema = z
   .object({
      label: relationshipLabelSchema.nullable(),
      // A relationship type's source key
      type: z.string().min(1),
      attached: z.boolean(),
      // Move a member of a list: right after this member, or `null` for first
      after: z.uuid().nullable(),
   })
   .partial()
   // No message: the issue's key is `common.validation.custom` (D252)
   .refine((body) => Object.keys(body).length > 0);
```

The read body of `GET /relationships/:id`:

```ts
/**
 * The body of `GET /api/synergy/relationships/:id`: the relationship and, for
 * a list, its live members in position order. `members` is left out for a solo
 * or a member.
 */
export const relationshipWithMembersSchema = relationshipSchema.extend({
   members: z.array(relationshipSchema).optional(),
});
```
```ts
/** A relationship, and for a list its members in order */
export interface RelationshipWithMembers extends z.infer<
   typeof relationshipWithMembersSchema
> {}
```

File: `SYN/src/contracts/index.ts`. The `./relationship` export block:

```ts
export {
   RELATIONSHIP_LABEL_MAX_LENGTH,
   createSoloRelationshipRequestSchema,
   createListRelationshipRequestSchema,
   createMemberRelationshipRequestSchema,
   createRelationshipRequestSchema,
   type CreateRelationshipRequest,
   relationshipSchema,
   type Relationship,
   relationshipWithMembersSchema,
   type RelationshipWithMembers,
   updateRelationshipRequestSchema,
   type UpdateRelationshipRequest,
   relatedEntitySchema,
   type RelatedEntity,
   relationshipListItemSchema,
   type RelationshipListItem,
   relationshipsPageSchema,
   type RelationshipsPage,
   RELATIONSHIP_DIRECTIONS,
   type RelationshipDirection,
} from './relationship';
```

**How:**

- `role: z.literal('solo').default('solo')` reads an old body as a solo. A side effect: `hashRequest` hashes the parsed body, so a retry with an `Idempotency-Key` from before this change answers 422 `idempotency_key_reused`. Dev only.
- `CreateRelationshipRequest` is a `type`, not an `interface`: an interface cannot extend a union.
- A member body has no `fromId` and no `type`. The server copies both from the list, and the composite FK checks the copies. zod drops the keys a member sends.
- `after` on a member: left out means last, `null` first, a member id right after that member. The same meaning as a move.
- No per-schema `message` (D252).

`POST /relationships` stays on `createSoloRelationshipRequestSchema` until segment 3: the union does not compile in the handler yet (`toId` is not on a list).

File: `SYN/src/contracts/relationship.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import {
   createRelationshipRequestSchema,
   relationshipWithMembersSchema,
   updateRelationshipRequestSchema,
} from './relationship';

const id = '0198a1f0-0000-7000-8000-000000000001';
const fromId = '0198a1f0-0000-7000-8000-000000000002';
const toId = '0198a1f0-0000-7000-8000-000000000003';
const parentId = '0198a1f0-0000-7000-8000-000000000004';
const memberId = '0198a1f0-0000-7000-8000-000000000005';

const parse = (body: unknown) =>
   createRelationshipRequestSchema.safeParse(body);

describe('createRelationshipRequestSchema', () => {
   it('reads a body without a role as a solo relationship', () => {
      expect(parse({ id, fromId, toId }).data).toEqual({
         role: 'solo',
         id,
         fromId,
         toId,
      });
   });

   it('reads a list with its members in order', () => {
      const body = {
         role: 'list',
         id,
         fromId,
         type: 'cites',
         members: [
            { id: parentId, toId },
            { id: memberId, toId },
         ],
      };
      expect(parse(body).data).toEqual(body);
   });

   it('refuses a list with no members, or with no type', () => {
      const list = { role: 'list', id, fromId, type: 'cites' };
      expect(parse({ ...list, members: [] }).success).toBe(false);
      expect(
         parse({ ...list, members: [{ id: memberId, toId }], type: undefined })
            .success,
      ).toBe(false);
   });

   it('reads a member, with `after` left out, null or a member id', () => {
      const member = { role: 'member', id, parentId, toId };
      expect(parse(member).data).toEqual(member);
      expect(parse({ ...member, after: null }).data).toEqual({
         ...member,
         after: null,
      });
      expect(parse({ ...member, after: memberId }).data).toEqual({
         ...member,
         after: memberId,
      });
      expect(parse({ ...member, after: 'x' }).success).toBe(false);
   });

   it('drops the `fromId` and `type` a member sends: the list decides them', () => {
      const result = parse({
         role: 'member',
         id,
         parentId,
         toId,
         fromId,
         type: 'cites',
      });
      expect(result.data).toEqual({ role: 'member', id, parentId, toId });
   });

   it('refuses an unknown role', () => {
      expect(parse({ role: 'group', id, fromId, toId }).success).toBe(false);
   });
});

describe('updateRelationshipRequestSchema', () => {
   const parseUpdate = (body: unknown) =>
      updateRelationshipRequestSchema.safeParse(body);

   it('reads `after` as a member id or null', () => {
      expect(parseUpdate({ after: memberId }).data).toEqual({
         after: memberId,
      });
      expect(parseUpdate({ after: null }).data).toEqual({ after: null });
      expect(parseUpdate({ after: 'x' }).success).toBe(false);
   });

   it('still refuses an empty body', () => {
      expect(parseUpdate({}).success).toBe(false);
   });
});

describe('relationshipWithMembersSchema', () => {
   const now = '2026-12-15T00:00:00.000Z';
   const base = {
      fromId,
      type: 'cites',
      attached: true,
      mentioned: false,
      createdAt: now,
      updatedAt: now,
   };
   const list = { ...base, id, role: 'list' };
   const member = {
      ...base,
      id: memberId,
      role: 'member',
      parentId: id,
      toId,
      position: 'a0',
      toVersion: 1,
      toRevision: 0,
   };

   it('reads a list with its members', () => {
      const body = { ...list, members: [member] };
      expect(relationshipWithMembersSchema.parse(body)).toEqual(body);
   });

   it('reads a relationship without members', () => {
      expect(relationshipWithMembersSchema.parse(list)).toEqual(list);
   });
});
```

## Verify segment 2

```bash
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
```

Expected: **synergy unit 76** (57 + 19: nine position tests, ten contract tests). Integration unchanged: core 41, synergy 123, sandbox-notes 11, sandbox-tasks 11.

Prove the guard: remove the `before >= after` check. Only the throw test fails. Undo it.

Run the closing check. Commit and push: `feat(synergy): add the position helper and the list request contracts`.

---

# Segment 3 — Create a list, add a member, read a list in order

**Goal:** `POST /relationships` makes a list with its members or adds one member, and `GET /relationships/:id` reads a list in order.

## Step 3.1 — Two error codes

File: `SYN/src/contracts/errors.ts`. Add to `SYNERGY_ERROR_CODE`:

```ts
   NOT_A_LIST: 'not_a_list',
   NOT_A_MEMBER: 'not_a_member',
```

and to `SYNERGY_ERROR_STATUS`:

```ts
   [SYNERGY_ERROR_CODE.NOT_A_LIST]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.NOT_A_MEMBER]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
```

The final file is in step 5.2.

**How:** 400 means the request alone is wrong (a zod schema could refuse it). 422 means a well-formed request that a rule over stored data or the row's role refuses. 409 means a conflict with a row's state ([[D287]]).

## Step 3.2 — Where a new member goes

> **What and why:** a pure function that finds the two keys a new member goes between. The repository reads the members and passes them in.

File: `SYN/src/repository/relationship-list-neighbours.ts` (new). Segment 4 adds `createMovedRelationshipPosition` to this file (step 4.2):

```ts
/** A live member of a list: its id and its place in the list */
export interface RelationshipMemberPosition {
   id: string;
   position: string;
}
```
```ts
/** The two keys a new key goes between; an end of the list has no neighbour */
export interface RelationshipNeighbourPositions {
   before: string | undefined;
   after: string | undefined;
}
```
```ts
/**
 * Finds the keys of the two members a new member goes between when it is
 * inserted after the member `insertAfterId`: `..., [that member], NEW, [next member], ...`.
 * Answers `undefined` when `insertAfterId` is an id that is not in `members`.
 *
 * @param members - The list's live members, in position order.
 * @param insertAfterId - A member's id: insert right after it. `null`: insert
 * first. `undefined`: insert last.
 */
export function findRelationshipNeighbourPositions(
   members: ReadonlyArray<RelationshipMemberPosition>,
   insertAfterId: string | null | undefined,
): RelationshipNeighbourPositions | undefined {
   // `undefined` = insert new relationship member row as last item
   if (insertAfterId === undefined) {
      return { before: members.at(-1)?.position, after: undefined };
   }

   // `null` = insert new relationship member row as first item
   if (insertAfterId === null) {
      return { before: undefined, after: members.at(0)?.position };
   }

   const index = members.findIndex((member) => member.id === insertAfterId);
   if (index === -1) {
      return undefined;
   }

   return {
      before: members.at(index)?.position,
      after: members.at(index + 1)?.position,
   };
}
```

File: `SYN/src/repository/relationship-list-neighbours.test.ts` (new). The file's head and the first `describe`:

```ts
import { describe, expect, it } from 'vitest';

import {
   createMovedRelationshipPosition,
   findRelationshipNeighbourPositions,
} from './relationship-list-neighbours';

const MEMBERS = [
   { id: 'a', position: 'a0' },
   { id: 'b', position: 'a1' },
   { id: 'c', position: 'a2' },
];
```
```ts
describe('findRelationshipNeighbourPositions', () => {
   it('puts a member last when `after` is left out', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, undefined)).toEqual({
         before: 'a2',
         after: undefined,
      });
   });

   it('puts a member first when `after` is null', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, null)).toEqual({
         before: undefined,
         after: 'a0',
      });
   });

   it('puts a member between a member and the next one', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, 'a')).toEqual({
         before: 'a0',
         after: 'a1',
      });
   });

   it('has no next neighbour after the last member', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, 'c')).toEqual({
         before: 'a2',
         after: undefined,
      });
   });

   it('has no neighbours in an empty list', () => {
      const none = { before: undefined, after: undefined };

      expect(findRelationshipNeighbourPositions([], undefined)).toEqual(none);
      expect(findRelationshipNeighbourPositions([], null)).toEqual(none);
   });

   it('answers undefined when `after` is not a member', () => {
      expect(
         findRelationshipNeighbourPositions(MEMBERS, 'unknown'),
      ).toBeUndefined();
   });
});
```

**How:** `insertAfterId` is a required parameter, so a caller cannot forget it and append by accident. An empty list gives two `undefined` keys, and the helper then makes `a0`.

## Step 3.3 — The repository: read members, create a list, add a member

File: `SYN/src/repository/relationships.ts`. The final import block of the file:

```ts
import { randomUUID } from 'node:crypto';

import {
   and,
   countDistinct,
   desc,
   eq,
   isNull,
   sql,
   type InferSelectModel,
} from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { decideRelationshipState } from '../api/relationship-state';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type {
   MoveRelationshipSnapshotRequest,
   RelationshipDirection,
   UpdateRelationshipRequest,
} from '../contracts/relationship';
import {
   SUPERSEDED_BY_RELATIONSHIP_TYPE,
   type RelationshipKind,
} from '../contracts/relationship-type';
import { entityIndex } from '../db/schema/entity-index';
import { relationshipTypes } from '../db/schema/relationship-types';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { currentUserId, toActorColumns, type Actor } from './actor';
import { wouldCloseCycle, type ReferenceEnds } from './cycle-check';
import {
   getEntity,
   markEntityActive,
   markEntitySuperseded,
   type EntityIndexRow,
} from './entities';
import { SynergyError } from './errors';
import {
   recordEvent,
   recordEvents,
   type OutboxEvent,
   type RelationshipEnds,
} from './outbox';
import {
   createMovedRelationshipPosition,
   findRelationshipNeighbourPositions,
} from './relationship-list-neighbours';
import {
   createRelationshipPositionBetween,
   createRelationshipPositions,
} from './relationship-positions';
import { decideSnapshotMove } from './relationship-snapshot-plan';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';
import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
   type RelationshipUpdatePlan,
} from './relationship-update-plan';
```

Under `TargetedRelationshipRow` (step 1.6), the member type and its narrowing:

```ts
/** A member of a list: a row with a target that also has its list and its place in it */
export interface MemberRelationshipRow extends TargetedRelationshipRow {
   parentId: string;
   position: string;
}
```
```ts
/**
 * Narrows a row to a member, for a caller that knows it has one (a query on
 * `parent_id`). `relationships_member_check` gives every member a list and a
 * position, so a row without them is a bug in the caller.
 */
function requireMember(row: RelationshipRow): MemberRelationshipRow {
   const { parentId, position } = row;
   if (parentId === null || position === null) {
      throw new Error(`Relationship ${row.id} is not a member of a list`);
   }

   return { ...requireTarget(row), parentId, position };
}
```

Under `getRelationship`, the two reads:

```ts
/**
 * Reads the live members of a list in position order. `position` is
 * `COLLATE "C"`, so `ORDER BY` sorts the keys in byte order, the order
 * `createRelationshipPositionBetween` makes them in. A list with no live
 * members answers an empty array, and so does an id that is not a list.
 */
export async function listMembers(
   tx: RlsTx,
   listId: string,
): Promise<MemberRelationshipRow[]> {
   const rows = await tx
      .select()
      .from(relationships)
      .where(
         and(
            eq(relationships.parentId, listId),
            isNull(relationships.deletedAt),
         ),
      )
      .orderBy(relationships.position);

   return rows.map(requireMember);
}
```
```ts
/** A live relationship, with its live members when it is a list */
export interface RelationshipDetailRows {
   relationship: RelationshipRow;
   /** In position order; left out for a solo and for a member */
   members?: MemberRelationshipRow[];
}
```
```ts
/**
 * Reads one live relationship, and for a list its live members in position
 * order. Answers `undefined` for a relationship that is missing, someone
 * else's or a tombstone, so the three look the same.
 */
export async function getLiveRelationshipDetail(
   tx: RlsTx,
   id: string,
): Promise<RelationshipDetailRows | undefined> {
   const relationship = await getRelationship(tx, id);
   if (!relationship || relationship.deletedAt) {
      return undefined;
   }

   return relationship.role === 'list'
      ? { relationship, members: await listMembers(tx, id) }
      : { relationship };
}
```

Under `requireActiveRelationshipType`, the check of one member's target:

```ts
/**
 * Checks the target of a member about to be created: the entity is live and
 * the caller may link it, and a member of a reference list closes no loop.
 * Returns the target's index row, which the member snapshots.
 * Throws SynergyError `not_found`, `locked` or `cycle`.
 */
async function requireLinkableTarget(
   tx: RlsTx,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   const target = await requireLiveEnd(
      tx,
      ends.toId,
      linkableTypes,
      enabledFeatures,
   );

   // Associations may cycle; only a reference can close a loop.
   if (
      relationshipType.kind === 'reference' &&
      (await wouldCloseCycle(tx, ends))
   ) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return target;
}
```

Under `createRelationship`, the list create:

```ts
/** One member of a new list: the member's id and the entity it points to */
export interface NewRelationshipMember {
   /** The member's id, generated by the client */
   id: string;
   /** The entity the member points to */
   toId: string;
}
```
```ts
/** What createRelationshipList needs to create a list with its members */
export interface CreateRelationshipListPayload {
   /** The list's id, generated by the client */
   id: string;
   /** The entity every member starts at */
   fromId: string;
   /** A relationship type's source key; every member gets it too */
   type: string;
   /** Optional text that says what the list answers from the source's view */
   label?: string;
   /** The members, in the order the list keeps them */
   members: ReadonlyArray<NewRelationshipMember>;
   /** Who is creating the list */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```
```ts
/** A list row and its live members in position order */
export interface RelationshipListRows {
   list: RelationshipRow;
   members: MemberRelationshipRow[];
}
```
```ts
/**
 * Creates a list and its members in one transaction. Under the user lock it
 * checks, in this order: the source is live and the caller may link it, the
 * type exists and is active, and then each member's target in request order
 * (requireLinkableTarget). The first failure throws and D268 rolls back
 * every row. It then inserts:
 *
 * 1. The list row: `attached`, no target.
 * 2. The members, each a complete edge with the list's `fromId` and `type`,
 *    its own target and snapshot, and a key from createRelationshipPositions.
 *
 * and records one `relationship.created` per row, the list first.
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`
 * or `id_in_use` (any id of the request is taken): the handler decides
 * beforehand whether a repeated create is a replay.
 */
export const createRelationshipList = withUserLock(
   async function createRelationshipList(
      tx: RlsTx,
      payload: CreateRelationshipListPayload,
   ): Promise<RelationshipListRows> {
      const {
         id,
         fromId,
         type,
         label,
         members,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      await requireLiveEnd(tx, fromId, linkableTypes, enabledFeatures);
      const relationshipType = await requireActiveRelationshipType(tx, type);

      // Each member with the target counters it snapshots
      const checkedMembers: Pick<
         typeof relationships.$inferInsert,
         'id' | 'toId' | 'toVersion' | 'toRevision'
      >[] = [];
      for (const { id: memberId, toId } of members) {
         const target = await requireLinkableTarget(
            tx,
            { fromId, toId },
            relationshipType,
            linkableTypes,
            enabledFeatures,
         );
         checkedMembers.push({
            id: memberId,
            toId,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
         });
      }

      const [list] = await tx
         .insert(relationships)
         .values({
            id,
            role: 'list',
            fromId,
            type,
            label,
            userId: currentUserId,
            attached: true,
            ...toActorColumns(actor),
         })
         .onConflictDoNothing({ target: relationships.id })
         .returning();

      // TIL - `onConflictDoNothing` part in above query will fail silently on conflict of primary key/unique key.
      // all other errors are thrown. this makes the assumption safe that !list is only possible
      // if there was key conflict
      if (!list) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      const positions = createRelationshipPositions(members.length);
      const insertedMembers = await tx
         .insert(relationships)
         .values(
            checkedMembers.map((member, index) => ({
               ...member,
               role: 'member' as const,
               fromId,
               parentId: id,
               // A missing key would fail relationships_member_check
               position: positions[index],
               type,
               userId: currentUserId,
               attached: true,
               ...toActorColumns(actor),
            })),
         )
         .onConflictDoNothing({ target: relationships.id })
         .returning({ id: relationships.id });

      if (insertedMembers.length !== members.length) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      // NOTE: we could have the same data from `insertedMembers` but in principle,
      // INSERT query will follow VALUES but SQL does not promise it. Additional,
      // overhead of SELECT query will ensure that values were stored and we read
      // stored values as opposed to supplied values.
      const storedMembers = await listMembers(tx, id);
      const events: OutboxEvent[] = [list, ...storedMembers].map((row) => ({
         subjectId: row.id,
         actor,
         kind: 'relationship.created',
         payload: { ...toRelationshipEnds(row), type: row.type },
      }));
      await recordEvents(tx, events);

      return { list, members: storedMembers };
   },
);
```

And one more member:

```ts
/** What addListMember needs to add one member to a list */
export interface AddListMemberPayload {
   /** The member's id, generated by the client */
   id: string;
   /** The list to add to */
   parentId: string;
   /** The entity the member points to */
   toId: string;
   /** Where to put it: left out, last; `null`, first; a member's id, right after it */
   after?: string | null;
   /** Who is adding the member */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```
```ts
/**
 * Adds one member to a live list, as a complete edge with the list's `fromId`
 * and `type`. Under the user lock it checks, in this order: the list is live,
 * and a list; the source may be linked; the type is still active; the target
 * (requireLinkableTarget); and `after` is one of the list's live members.
 * It then writes one row, with a key between its two neighbours, and records
 * `relationship.created`. No other member changes.
 * Throws SynergyError `not_found` (also for a deleted list or someone else's),
 * `not_a_list`, `locked`, `deprecated_vocabulary`, `cycle`, `not_a_member`
 * or `id_in_use`: the handler decides beforehand whether a repeated create
 * is a replay.
 */
export const addListMember = withUserLock(async function addListMember(
   tx: RlsTx,
   payload: AddListMemberPayload,
): Promise<MemberRelationshipRow> {
   const { id, parentId, toId, after, actor, linkableTypes, enabledFeatures } =
      payload;

   const list = await requireLiveRelationship(tx, parentId);
   if (list.role !== 'list') {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_LIST);
   }

   const { fromId, type } = list;
   await requireLiveEnd(tx, fromId, linkableTypes, enabledFeatures);
   const relationshipType = await requireActiveRelationshipType(tx, type);
   const target = await requireLinkableTarget(
      tx,
      { fromId, toId },
      relationshipType,
      linkableTypes,
      enabledFeatures,
   );

   const neighbours = findRelationshipNeighbourPositions(
      await listMembers(tx, parentId),
      after,
   );
   if (!neighbours) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   const [row] = await tx
      .insert(relationships)
      .values({
         id,
         role: 'member',
         fromId,
         toId,
         parentId,
         position: createRelationshipPositionBetween(
            neighbours.before,
            neighbours.after,
         ),
         type,
         // What "the target changed since" compares against
         toVersion: target.version,
         toRevision: target.revision,
         userId: currentUserId,
         attached: true,
         ...toActorColumns(actor),
      })
      .onConflictDoNothing({ target: relationships.id })
      .returning();

   if (!row) {
      throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
   }

   await recordEvent(tx, {
      subjectId: id,
      actor,
      kind: 'relationship.created',
      payload: { ...toRelationshipEnds(row), type },
   });

   return requireMember(row);
});
```

**How:**

- The checks run before any write, in this order: the source, the type, then each member's target in request order. The first failure throws, and the error response rolls back every row ([[D268]]).
- The list row is `attached: true`, because `relationships_live_check` needs `attached` or `mentioned`.
- `onConflictDoNothing({ target: relationships.id })` skips only a conflict on the primary key. A CHECK, the FK, the position index and RLS still throw. So a missing list row, or fewer members than asked, can only mean "an id is taken": `id_in_use`.
- The members are read back with `listMembers` after the insert. `RETURNING` does not promise the order of a multi-row insert, and `listMembers` is the one definition of list order, shared with `GET`.
- `addListMember` reads all live members and lets the pure function pick the neighbours. A list is small.

## Step 3.4 — The replay rules

> **What and why:** a repeated create by id answers 201 only when the stored rows are still what this request would create ([[D272]]). The rules are pure, so they get unit tests ([[D276]]).

File: `SYN/src/api/relationship-replay.ts` (new)

```ts
import type { CreateRelationshipRequest } from '../contracts/relationship';
import type { RelationshipRow } from '../repository/relationships';

/** The fields of a stored row that decide whether a repeated create replays */
type StoredRelationship = Pick<
   RelationshipRow,
   | 'role'
   | 'deletedAt'
   | 'attached'
   | 'fromId'
   | 'toId'
   | 'parentId'
   | 'type'
   | 'label'
>;

/** A stored list and its live members in position order */
export interface StoredList {
   list: StoredRelationship;
   members: Pick<RelationshipRow, 'id' | 'toId'>[];
}

/** What a repeated solo create asks for, with the type resolved */
export interface SoloCreate {
   fromId: string;
   toId: string;
   type: string;
   label?: string;
}

/**
 * Whether the row stored under the request's id is what a repeated solo
 * create would make (D272): a live, attached solo with the same ends, type
 * and label. Anything else is `id_in_use`.
 */
export function matchesSoloCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return (
      existing.role === 'solo' &&
      existing.deletedAt === null &&
      existing.attached &&
      existing.fromId === request.fromId &&
      existing.toId === request.toId &&
      existing.type === request.type &&
      existing.label === (request.label ?? null)
   );
}

/**
 * Whether the stored list is what a repeated list create would make (D272):
 * a live, attached list with the same source, type and label, and live
 * members that are the request's members, in the request's order. A list
 * whose members changed since is not a replay.
 */
export function matchesListCreate(
   existing: StoredList,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): boolean {
   const { list, members } = existing;

   return (
      list.role === 'list' &&
      list.deletedAt === null &&
      list.attached &&
      list.fromId === request.fromId &&
      list.type === request.type &&
      list.label === (request.label ?? null) &&
      members.length === request.members.length &&
      members.every(
         (member, index) =>
            member.id === request.members[index]?.id &&
            member.toId === request.members[index]?.toId,
      )
   );
}

/**
 * Whether the row stored under the request's id is what a repeated member
 * create would make (D272): a live member of the same list with the same
 * target. Its place is the server's choice and it may have moved since, so
 * the place is not compared.
 */
export function matchesMemberCreate(
   existing: StoredRelationship,
   request: Extract<CreateRelationshipRequest, { role: 'member' }>,
): boolean {
   return (
      existing.role === 'member' &&
      existing.deletedAt === null &&
      existing.attached &&
      existing.parentId === request.parentId &&
      existing.toId === request.toId
   );
}
```

File: `SYN/src/api/relationship-replay.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import {
   matchesListCreate,
   matchesMemberCreate,
   matchesSoloCreate,
   type StoredList,
} from './relationship-replay';

const solo = {
   role: 'solo' as const,
   deletedAt: null,
   attached: true,
   fromId: 'a',
   toId: 'b',
   parentId: null,
   type: 'cites',
   label: 'why',
};

describe('matchesSoloCreate', () => {
   const request = { fromId: 'a', toId: 'b', type: 'cites', label: 'why' };

   it('matches the solo the request would create', () => {
      expect(matchesSoloCreate(solo, request)).toBe(true);
   });

   it('matches a request with no label to a row with none', () => {
      expect(
         matchesSoloCreate(
            { ...solo, label: null },
            { ...request, label: undefined },
         ),
      ).toBe(true);
   });

   it.each([
      ['another end', { ...solo, toId: 'c' }],
      ['another type', { ...solo, type: 'derived-from' }],
      ['another label', { ...solo, label: null }],
      ['a tombstone', { ...solo, deletedAt: new Date() }],
      ['a detached row', { ...solo, attached: false }],
      ['a member of a list', { ...solo, role: 'member' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesSoloCreate(existing, request)).toBe(false);
   });
});

describe('matchesListCreate', () => {
   const request = {
      role: 'list' as const,
      id: 'list-1',
      fromId: 'a',
      type: 'cites',
      label: 'why',
      members: [
         { id: 'm1', toId: 'x' },
         { id: 'm2', toId: 'y' },
      ],
   };
   const stored: StoredList = {
      list: { ...solo, role: 'list', toId: null },
      members: [
         { id: 'm1', toId: 'x' },
         { id: 'm2', toId: 'y' },
      ],
   };

   it('matches the list and members the request would create', () => {
      expect(matchesListCreate(stored, request)).toBe(true);
   });

   it.each([
      [
         'members in another order',
         { ...stored, members: [...stored.members].reverse() },
      ],
      [
         'a member removed since',
         { ...stored, members: stored.members.slice(1) },
      ],
      [
         'a member added since',
         { ...stored, members: [...stored.members, { id: 'm3', toId: 'z' }] },
      ],
      [
         'a member with another target',
         {
            ...stored,
            members: [
               { id: 'm1', toId: 'x' },
               { id: 'm2', toId: 'q' },
            ],
         },
      ],
      ['another type', { ...stored, list: { ...stored.list, type: 'next' } }],
      [
         'a tombstone',
         { ...stored, list: { ...stored.list, deletedAt: new Date() } },
      ],
      [
         'a solo',
         { ...stored, list: { ...stored.list, role: 'solo' as const } },
      ],
   ])('does not match %s', (_name, existing) => {
      expect(matchesListCreate(existing, request)).toBe(false);
   });
});

describe('matchesMemberCreate', () => {
   const request = {
      role: 'member' as const,
      id: 'm1',
      parentId: 'list-1',
      toId: 'x',
   };
   const member = {
      ...solo,
      role: 'member' as const,
      parentId: 'list-1',
      toId: 'x',
   };

   it('matches a live member of the same list with the same target', () => {
      expect(matchesMemberCreate(member, request)).toBe(true);
   });

   it.each([
      ['another list', { ...member, parentId: 'list-2' }],
      ['another target', { ...member, toId: 'y' }],
      ['a tombstone', { ...member, deletedAt: new Date() }],
      ['a solo', { ...member, role: 'solo' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesMemberCreate(existing, request)).toBe(false);
   });
});
```

**How:** the solo rule now also requires `role === 'solo'`. Before, a member with the same ends and type would replay as a solo create. A list replays only when its live members are the request's members, in the request's order. A member replay does not compare the place: the server chose it, and the member may have moved since.

## Step 3.5 — The create handler

File: `SYN/src/api/relationship.ts`. Add under `toRelationship`:

```ts
/** Maps a list row and its members, in the order given, to the relationship the API returns */
export function toRelationshipWithMembers(
   list: RelationshipRow,
   members: RelationshipRow[],
): RelationshipWithMembers {
   return { ...toRelationship(list), members: members.map(toRelationship) };
}
```

File: `SYN/src/api/create-relationship.ts` (final form; `confirm` in `createSoloOrReplay` comes from segment 5)

```ts
import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import {
   createRelationshipRequestSchema,
   type CreateRelationshipRequest,
   type RelationshipWithMembers,
} from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import type { Actor } from '../repository/actor';
import { SynergyError } from '../repository/errors';
import {
   findStoredResponse,
   saveStoredResponse,
} from '../repository/idempotency';
import {
   addListMember,
   createRelationship,
   createRelationshipList,
   getRelationship,
   listMembers,
} from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { hashRequest, readIdempotencyKey } from './idempotency';
import { toRelationship, toRelationshipWithMembers } from './relationship';
import {
   matchesListCreate,
   matchesMemberCreate,
   matchesSoloCreate,
} from './relationship-replay';

/** The type a relationship has when the client names none: the system's 'untyped' */
const DEFAULT_RELATIONSHIP_TYPE = 'untyped';

/**
 * `POST /api/synergy/relationships`: creates a relationship held outside the text and answers
 * 201 with it. `role` picks what is created: a solo relationship (the default), a
 * list with its first members (answered with its members), or one more member of
 * a list. The route gives it the registry's map of linkable types.
 *
 * With an `Idempotency-Key` header, a retry of the same request replays the
 * stored 201, and the same key with another body answers 422. Only a 201 is
 * stored: an error response rolls the transaction back (D268), key included.
 *
 * Repeat-safe by id too (D272): a repeated id whose relationship is still what
 * this request would create answers 201 with it and writes nothing; any other
 * repeated id answers 409 `id_in_use`. For a list, "still what the request would
 * create" includes its members, in the request's order.
 */
export function createCreateRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler {
   return async function handleCreateRelationship({
      tx,
      req,
      caller,
      readEnabledFeatures,
   }) {
      // create typed request object
      const parsedReq = await parseRequestBody(
         req,
         createRelationshipRequestSchema,
      );
      if (!parsedReq.ok) {
         return parsedReq.response;
      }

      // identify idempotency key, if one is provided
      const idempotencyResult = readIdempotencyKey(req);
      if (!idempotencyResult.ok) {
         return idempotencyResult.response;
      }

      const { key: idempotencyKey } = idempotencyResult;

      // hash current request
      const requestHash = hashRequest(parsedReq.data);

      // `Idempotency-Key` header was found in request
      if (idempotencyKey) {
         const storedResponse = await findStoredResponse(tx, idempotencyKey);

         // found cached response for given idempotence key
         if (storedResponse) {
            // Request hash of cached response is different than current request's hash
            if (storedResponse.requestHash !== requestHash) {
               return createErrorResponse(
                  SYNERGY_ERROR_CODE.IDEMPOTENCY_KEY_REUSED,
                  HTTP_STATUS.UNPROCESSABLE_CONTENT,
               );
            }

            // cached and current request hash match, i.e. cached request was identical
            // to current request and therefore, sending cached response is reasonable decision
            return Response.json(storedResponse.body, {
               status: storedResponse.status,
            });
         }
      }

      // At this point, either `Idempotency-Key` header did not exist
      // OR
      // there was no cached response for given idempotence key.
      // Either way, process the request and save response for future roundtrips
      try {
         const result = await createOrReplayByRole(
            {
               tx,
               actor: identifyActor(caller),
               linkableTypes,
               readEnabledFeatures,
            },
            parsedReq.data,
         );

         if (!result.ok) {
            return createSynergyErrorResponse(
               new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
            );
         }

         if (idempotencyKey) {
            await saveStoredResponse(tx, idempotencyKey, {
               requestHash,
               status: HTTP_STATUS.CREATED,
               body: result.body,
            });
         }

         return Response.json(result.body, { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/** What the creates of every role need */
interface CreateContext {
   tx: RlsTx;
   actor: Actor;
   linkableTypes: LinkableTypes;
   readEnabledFeatures: () => Promise<string[]>;
}

/** What a create answers: the relationship (a list with its members), or a conflict */
type CreateResult = { ok: true; body: RelationshipWithMembers } | { ok: false };

/** Creates what the request's `role` names, or replays it when it was already created */
function createOrReplayByRole(
   context: CreateContext,
   request: CreateRelationshipRequest,
): Promise<CreateResult> {
   switch (request.role) {
      case 'solo':
         return createSoloOrReplay(context, request);
      case 'list':
         return createListOrReplay(context, request);
      case 'member':
         return createMemberOrReplay(context, request);
   }
}

async function createSoloOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'solo' }>,
): Promise<CreateResult> {
   const { id, fromId, toId, label, confirm } = request;
   const type = request.type ?? DEFAULT_RELATIONSHIP_TYPE;

   const result = await createOrReplay({
      find: () => getRelationship(tx, id),
      matches: (existing) =>
         matchesSoloCreate(existing, { fromId, toId, type, label }),
      create: async () =>
         createRelationship(tx, {
            id,
            fromId,
            toId,
            type,
            label,
            confirm,
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   return result.ok ? { ok: true, body: toRelationship(result.row) } : result;
}

async function createListOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): Promise<CreateResult> {
   const result = await createOrReplay({
      find: async () => {
         const list = await getRelationship(tx, request.id);
         return list && { list, members: await listMembers(tx, request.id) };
      },
      matches: (existing) => matchesListCreate(existing, request),
      create: async () =>
         createRelationshipList(tx, {
            id: request.id,
            fromId: request.fromId,
            type: request.type,
            label: request.label,
            members: request.members,
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   return result.ok
      ? {
           ok: true,
           body: toRelationshipWithMembers(result.row.list, result.row.members),
        }
      : result;
}

async function createMemberOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'member' }>,
): Promise<CreateResult> {
   const result = await createOrReplay({
      find: () => getRelationship(tx, request.id),
      matches: (existing) => matchesMemberCreate(existing, request),
      create: async () =>
         addListMember(tx, {
            id: request.id,
            parentId: request.parentId,
            toId: request.toId,
            after: request.after,
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   return result.ok ? { ok: true, body: toRelationship(result.row) } : result;
}
```

**How:** the handler parses the union and `createOrReplayByRole` picks one path per role. Each path has its own find, match and create, and each answers the body for its role. The `Idempotency-Key` path is unchanged: it stores `result.body`, which is a list with its members for a list create.

## Step 3.6 — The read handler and the route

File: `SYN/src/api/read-relationship.ts` (new)

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { getLiveRelationshipDetail } from '../repository/relationships';
import {
   toRelationship,
   toRelationshipWithMembers,
   type RelationshipRouteParams,
} from './relationship';

/**
 * `GET /api/synergy/relationships/:id`: one live relationship. A list comes
 * with its live members in position order; a solo and a member have no
 * `members`. It reads no entity content, so it checks no entitlement. A
 * malformed id, a missing or deleted relationship and another user's id all
 * answer 404 (D282).
 */
export const readRelationshipHandler: ApiHandler<RelationshipRouteParams> =
   async function handleReadRelationship({ tx, params }) {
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

      return Response.json(
         members
            ? toRelationshipWithMembers(relationship, members)
            : toRelationship(relationship),
      );
   };
```

File: `SYN/src/server.ts`. Add at the end:

```ts
export { readRelationshipHandler } from './api/read-relationship';
```

File: `apps/app/src/app/api/synergy/relationships/[id]/route.ts` (final form)

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import {
   createUpdateRelationshipHandler,
   deleteRelationshipHandler,
   readRelationshipHandler,
} from '@sidekick/synergy/server';

/** Reads one relationship; a list comes with its members in order (see readRelationshipHandler) */
export const GET = withApiGuard(readRelationshipHandler);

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

**How:** a read changes nothing, so the route has no `lockUser`, and it reads no entity content, so it checks no entitlement. A malformed, missing, deleted or foreign id answers 404 ([[D282]]).

## Step 3.7 — The tests

File: `SYN/tests/integration/relationship-lists.test.ts` (new). The repository tests. Its head (helpers), the `createRelationshipList` and `addListMember` blocks, and the readers block at the end:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { SYNERGY_ERROR_CODE } from '../../src/contracts/errors';
import type { UpdateRelationshipRequest } from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import {
   addListMember,
   createRelationship,
   createRelationshipList,
   deleteRelationship,
   getLiveRelationshipDetail,
   getRelationship,
   listMembers,
   listOutgoingReferences,
   updateRelationship,
} from '../../src/repository/relationships';

// Proves the repository's list functions as a provider's route calls them:
// through withRLS as app_runtime, with no HTTP layer in between. A thrown
// error rolls the transaction back (D268), so "nothing is written" is read
// back with a second transaction.
const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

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

const owner = randomUUID();
const actor = { kind: 'human', id: owner } as const;

async function newEntity(provider = NOTES, type = 'note'): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor,
      }),
   );
   return id;
}

// A list of `cites` unless the test says another type, from `fromId` to each target
function createList(
   fromId: string,
   toIds: string[],
   options: {
      id?: string;
      type?: string;
      memberIds?: string[];
      enabledFeatures?: string[];
   } = {},
) {
   const { id = randomUUID(), type = 'cites', memberIds = [] } = options;
   return withRLS(owner, (tx) =>
      createRelationshipList(tx, {
         id,
         fromId,
         type,
         members: toIds.map((toId, index) => ({
            id: memberIds[index] ?? randomUUID(),
            toId,
         })),
         actor,
         linkableTypes: LINKABLE_TYPES,
         enabledFeatures: options.enabledFeatures ?? [NOTES, TASKS],
      }),
   );
}

// Adds one member to a list as the owner
function addMember(
   parentId: string,
   toId: string,
   options: {
      id?: string;
      after?: string | null;
      enabledFeatures?: string[];
   } = {},
) {
   return withRLS(owner, (tx) =>
      addListMember(tx, {
         id: options.id ?? randomUUID(),
         parentId,
         toId,
         after: options.after,
         actor,
         linkableTypes: LINKABLE_TYPES,
         enabledFeatures: options.enabledFeatures ?? [NOTES, TASKS],
      }),
   );
}

// The list's members as target ids, in position order
async function readTargets(listId: string): Promise<string[]> {
   const members = await withRLS(owner, (tx) => listMembers(tx, listId));
   return members.map((member) => member.toId);
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'lists-owner@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});
```
```ts
describe('createRelationshipList', () => {
   it('creates a list and its members in order, each a complete edge', async () => {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const id = randomUUID();

      const created = await createList(note, targets, { id });

      expect(created.list).toMatchObject({
         id,
         role: 'list',
         fromId: note,
         toId: null,
         type: 'cites',
         attached: true,
      });
      // The order of the request is the order of the positions
      expect(created.members.map((member) => member.toId)).toEqual(targets);
      expect(created.members).toEqual(
         await withRLS(owner, (tx) => listMembers(tx, id)),
      );
      for (const member of created.members) {
         expect(member).toMatchObject({
            role: 'member',
            fromId: note,
            type: 'cites',
            parentId: id,
            toVersion: 1,
            toRevision: 0,
         });
      }
   });

   it('records one relationship.created per row, the list first', async () => {
      const note = await newEntity();
      const created = await createList(note, [
         await newEntity(),
         await newEntity(),
      ]);

      const events = await testAdminDb`
         SELECT subject_id FROM outbox
         WHERE kind = 'relationship.created'
            AND subject_id IN ${testAdminDb([created.list.id, ...created.members.map((member) => member.id)])}
         ORDER BY id
      `;

      expect(events.map((event) => event.subject_id)).toEqual([
         created.list.id,
         ...created.members.map((member) => member.id),
      ]);
   });

   it('refuses a member whose target would close a loop, and writes nothing', async () => {
      const a = await newEntity();
      const b = await newEntity();
      // b already points at a, so a -> b would close a loop
      await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: b,
            toId: a,
            type: 'cites',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );
      const id = randomUUID();
      const memberId = randomUUID();

      await expect(
         createList(a, [await newEntity(), b], { id, memberIds: [memberId] }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.CYCLE });

      expect(await withRLS(owner, (tx) => getRelationship(tx, id))).toBe(
         undefined,
      );
      expect(await withRLS(owner, (tx) => listMembers(tx, id))).toEqual([]);
   });

   it('lets an association list loop: only a reference closes one', async () => {
      const a = await newEntity();
      const b = await newEntity();
      await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: b,
            toId: a,
            type: 'related-to',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      const created = await createList(a, [b], { type: 'related-to' });

      expect(created.members).toHaveLength(1);
   });

   it('answers locked for a target of a type the caller lacks, and writes nothing', async () => {
      const note = await newEntity();
      const task = await newEntity(TASKS, 'task');
      const id = randomUUID();

      await expect(
         createList(note, [await newEntity(), task], {
            id,
            enabledFeatures: [NOTES],
         }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.LOCKED });

      expect(await withRLS(owner, (tx) => getRelationship(tx, id))).toBe(
         undefined,
      );
   });

   it('answers not_found for a source that does not exist', async () => {
      await expect(
         createList(randomUUID(), [await newEntity()]),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_FOUND });
   });

   it('answers id_in_use when a member id is taken, and writes no list row', async () => {
      const note = await newEntity();
      const first = await createList(note, [await newEntity()]);
      const id = randomUUID();

      await expect(
         createList(note, [await newEntity()], {
            id,
            memberIds: first.members.map((member) => member.id),
         }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.ID_IN_USE });

      expect(await withRLS(owner, (tx) => getRelationship(tx, id))).toBe(
         undefined,
      );
   });
});
```
```ts
describe('addListMember', () => {
   // A list from a note to three targets, which the tests add a fourth to
   async function newList() {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const created = await createList(note, targets);
      return { note, targets, created, listId: created.list.id };
   }

   it('adds a member last when `after` is left out', async () => {
      const { targets, listId } = await newList();
      const added = await newEntity();

      const member = await addMember(listId, added);

      expect(member).toMatchObject({
         role: 'member',
         parentId: listId,
         toId: added,
         type: 'cites',
      });
      expect(await readTargets(listId)).toEqual([...targets, added]);
   });

   it('adds a member right after the member named in `after`', async () => {
      const { targets, created, listId } = await newList();
      const added = await newEntity();
      const [first, second, third] = targets;

      await addMember(listId, added, { after: created.members[0]?.id });

      expect(await readTargets(listId)).toEqual([first, added, second, third]);
   });

   it('adds a member first when `after` is null', async () => {
      const { targets, listId } = await newList();
      const added = await newEntity();

      await addMember(listId, added, { after: null });

      expect(await readTargets(listId)).toEqual([added, ...targets]);
   });

   it('writes one row and leaves the other members as they were', async () => {
      const { created, listId } = await newList();

      const added = await addMember(listId, await newEntity(), {
         after: created.members[0]?.id,
      });

      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      // The others are the rows the list was created with, untouched
      expect(stored.filter((member) => member.id !== added.id)).toEqual(
         created.members,
      );
      const events = await testAdminDb`
         SELECT kind FROM outbox WHERE subject_id = ${added.id}
      `;
      expect(events.map((event) => event.kind)).toEqual([
         'relationship.created',
      ]);
   });

   it('answers not_found for a list that does not exist', async () => {
      await expect(
         addMember(randomUUID(), await newEntity()),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_FOUND });
   });

   it('answers not_a_list when the parent is a member', async () => {
      const { created } = await newList();

      await expect(
         addMember(created.members[0]?.id ?? '', await newEntity()),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_A_LIST });
   });

   it('answers not_a_member when `after` is not a member of this list', async () => {
      const { listId } = await newList();
      const other = await newList();

      for (const after of [randomUUID(), other.created.members[0]?.id]) {
         await expect(
            addMember(listId, await newEntity(), { after }),
         ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_A_MEMBER });
      }
   });

   it('answers cycle for a target that would close a loop', async () => {
      const { note, listId } = await newList();
      const loopTarget = await newEntity();
      await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: loopTarget,
            toId: note,
            type: 'cites',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      await expect(addMember(listId, loopTarget)).rejects.toMatchObject({
         code: SYNERGY_ERROR_CODE.CYCLE,
      });
   });

   it('answers locked for a target of a type the caller lacks', async () => {
      const { listId } = await newList();
      const task = await newEntity(TASKS, 'task');

      await expect(
         addMember(listId, task, { enabledFeatures: [NOTES] }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.LOCKED });
   });

   it('answers id_in_use when the member id is taken', async () => {
      const { created, listId } = await newList();

      await expect(
         addMember(listId, await newEntity(), { id: created.members[0]?.id }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.ID_IN_USE });
   });
});
```
```ts
describe('the readers of outgoing references', () => {
   it('read the members of a reference list, and not the list row', async () => {
      const note = await newEntity();
      const created = await createList(note, [
         await newEntity(),
         await newEntity(),
      ]);

      const references = await withRLS(owner, (tx) =>
         listOutgoingReferences(tx, note),
      );

      // The members of one create share `created_at`, so their order here is
      // by id: compare as sets
      expect(
         references.map(({ relationship }) => relationship.id).sort(),
      ).toEqual(created.members.map((member) => member.id).sort());
   });
});
```

File: `SYN/tests/integration/relationship-list-api.test.ts` (new). The route tests, through the real guard:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
import { createListRelationshipsHandler } from '../../src/api/list-relationships';
import { readRelationshipHandler } from '../../src/api/read-relationship';
import {
   relationshipSchema,
   relationshipsPageSchema,
   relationshipWithMembersSchema,
} from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves the list routes end to end: the real guard, handler and database,
// with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
]);

const owner = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route file
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const GET = withApiGuard(readRelationshipHandler);
const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
const GET_ENTITY_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE_TYPES),
);

function get(id: string) {
   return GET(new Request(`http://localhost/api/synergy/relationships/${id}`), {
      params: Promise.resolve({ id }),
   });
}

function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

function post(body: object, key?: string) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         headers: key === undefined ? {} : { 'Idempotency-Key': key },
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function newNote(): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider: NOTES,
         type: 'note',
         displayName: 'A note',
         actor: { kind: 'human', id: owner },
      }),
   );
   return id;
}

// The body of a list create: a list of `cites` from `fromId` to each target
function listBody(fromId: string, toIds: string[]) {
   return {
      role: 'list',
      id: randomUUID(),
      fromId,
      type: 'cites',
      members: toIds.map((toId) => ({ id: randomUUID(), toId })),
   };
}

async function createListOf(size: number) {
   const body = listBody(
      await newNote(),
      await Promise.all(Array.from({ length: size }, newNote)),
   );
   const response = await post(body);
   expect(response.status).toBe(201);
   return {
      body,
      created: relationshipWithMembersSchema.parse(await response.json()),
   };
}

async function countRows(ids: string[]): Promise<number> {
   const rows = await testAdminDb`
      SELECT id FROM relationships WHERE id IN ${testAdminDb(ids)}
   `;
   return rows.length;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'lists-api-owner@example.com'),
         (${stranger}, 'lists-api-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('POST /api/synergy/relationships with role list', () => {
   it('creates a list and answers 201 with its members in the request order', async () => {
      const { body, created } = await createListOf(3);

      expect(created).toMatchObject({
         id: body.id,
         role: 'list',
         fromId: body.fromId,
         type: 'cites',
      });
      expect(created.members?.map((member) => member.id)).toEqual(
         body.members.map((member) => member.id),
      );
      expect(created.members?.map((member) => member.toId)).toEqual(
         body.members.map((member) => member.toId),
      );
      for (const member of created.members ?? []) {
         expect(member).toMatchObject({
            role: 'member',
            parentId: body.id,
            fromId: body.fromId,
            type: 'cites',
         });
      }
   });

   it('answers 201 again for a repeated create and writes nothing', async () => {
      const { body, created } = await createListOf(2);

      const again = await post(body);

      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(created);
      expect(
         await countRows([body.id, ...body.members.map((member) => member.id)]),
      ).toBe(3);
   });

   it('answers 409 id_in_use for a repeat with its members in another order', async () => {
      const { body } = await createListOf(2);

      const reordered = await post({
         ...body,
         members: [...body.members].reverse(),
      });

      expect(reordered.status).toBe(409);
      expect(await reordered.json()).toEqual({ code: 'id_in_use' });
   });

   it('answers 409 id_in_use for a repeat with another label or fewer members', async () => {
      const { body } = await createListOf(2);

      for (const changed of [
         { ...body, label: 'another label' },
         { ...body, members: body.members.slice(1) },
      ]) {
         const response = await post(changed);
         expect(response.status).toBe(409);
         expect(await response.json()).toEqual({ code: 'id_in_use' });
      }
   });

   it('answers 409 id_in_use when a member id belongs to another relationship', async () => {
      const { body: first } = await createListOf(1);
      const target = await newNote();
      const second = {
         ...listBody(await newNote(), []),
         // The first list's member id, with a target of its own
         members: first.members.map((member) => ({
            id: member.id,
            toId: target,
         })),
      };

      const response = await post(second);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await countRows([second.id])).toBe(0);
   });

   it('answers 400 validation_failed for a list with no members', async () => {
      const response = await post(listBody(await newNote(), []));

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
      });
   });

   it('replays the stored 201 for a repeated Idempotency-Key', async () => {
      const body = listBody(await newNote(), [await newNote()]);
      const key = randomUUID();

      const first = await post(body, key);
      const again = await post(body, key);

      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(await first.json());
   });
});

describe('POST /api/synergy/relationships with role member', () => {
   it('adds a member after the one named in `after` and answers 201 with it', async () => {
      const { body, created } = await createListOf(2);
      const id = randomUUID();

      const response = await post({
         role: 'member',
         id,
         parentId: body.id,
         toId: await newNote(),
         after: created.members?.[0]?.id,
      });

      expect(response.status).toBe(201);
      const member = relationshipSchema.parse(await response.json());
      expect(member).toMatchObject({ id, role: 'member', parentId: body.id });
      const [first, second] = created.members ?? [];
      expect(
         (first?.position ?? '') < (member.position ?? '') &&
            (member.position ?? '') < (second?.position ?? ''),
      ).toBe(true);
   });

   it('answers 201 again for a repeated create and writes nothing', async () => {
      const { body } = await createListOf(1);
      const request = {
         role: 'member',
         id: randomUUID(),
         parentId: body.id,
         toId: await newNote(),
      };
      const first = await post(request);

      const again = await post(request);

      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(await first.json());
      expect(await countRows([request.id])).toBe(1);
   });

   it('answers 409 id_in_use for a repeat that points at another target', async () => {
      const { body } = await createListOf(1);
      const request = {
         role: 'member',
         id: randomUUID(),
         parentId: body.id,
         toId: await newNote(),
      };
      await post(request);

      const other = await post({ ...request, toId: await newNote() });

      expect(other.status).toBe(409);
      expect(await other.json()).toEqual({ code: 'id_in_use' });
   });

   it('answers 422 not_a_list when the parent is a member', async () => {
      const { created } = await createListOf(1);

      const response = await post({
         role: 'member',
         id: randomUUID(),
         parentId: created.members?.[0]?.id,
         toId: await newNote(),
      });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'not_a_list' });
   });

   it('answers 422 not_a_member when `after` is not a member of the list', async () => {
      const { body } = await createListOf(1);

      const response = await post({
         role: 'member',
         id: randomUUID(),
         parentId: body.id,
         toId: await newNote(),
         after: randomUUID(),
      });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'not_a_member' });
   });

   it('answers 404 not_found for a list that does not exist', async () => {
      const response = await post({
         role: 'member',
         id: randomUUID(),
         parentId: randomUUID(),
         toId: await newNote(),
      });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
   });
});

describe('GET /api/synergy/relationships/:id', () => {
   it('reads a list with its members in position order, after an insert', async () => {
      const { body, created } = await createListOf(3);
      const added = randomUUID();
      await post({
         role: 'member',
         id: added,
         parentId: body.id,
         toId: await newNote(),
         after: created.members?.[0]?.id,
      });

      const response = await get(body.id);

      expect(response.status).toBe(200);
      const read = relationshipWithMembersSchema.parse(await response.json());
      const [first, second, third] = body.members.map((member) => member.id);
      expect(read.members?.map((member) => member.id)).toEqual([
         first,
         added,
         second,
         third,
      ]);
   });

   it('reads a solo and a member with no `members`', async () => {
      const { created } = await createListOf(1);
      const soloId = randomUUID();
      await post({
         id: soloId,
         fromId: await newNote(),
         toId: await newNote(),
         type: 'cites',
      });

      for (const id of [soloId, created.members?.[0]?.id ?? '']) {
         const read = relationshipWithMembersSchema.parse(
            await (await get(id)).json(),
         );
         expect(read.id).toBe(id);
         expect(read.members).toBeUndefined();
      }
   });

   it('answers 404 not_found for a malformed id, a missing id and another user’s id', async () => {
      const { body } = await createListOf(1);

      signInAs(stranger);
      const foreign = await get(body.id);
      signInAs(owner);

      for (const response of [
         foreign,
         await get(randomUUID()),
         await get('not-a-uuid'),
      ]) {
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });

   it('answers 404 not_found for a deleted relationship', async () => {
      const id = randomUUID();
      await post({
         id,
         fromId: await newNote(),
         toId: await newNote(),
         type: 'cites',
      });
      expect((await remove(id)).status).toBe(200);

      expect((await get(id)).status).toBe(404);
   });

   it('lists the members, and not the list row, among the source’s relationships', async () => {
      const { body } = await createListOf(2);

      const response = await GET_ENTITY_RELATIONSHIPS(
         new Request(
            `http://localhost/api/synergy/entities/${body.fromId}/relationships`,
         ),
         { params: Promise.resolve({ id: body.fromId }) },
      );

      expect(response.status).toBe(200);
      const page = relationshipsPageSchema.parse(await response.json());
      expect(page.relationships.map((item) => item.id).sort()).toEqual(
         body.members.map((member) => member.id).sort(),
      );
      expect(page.relationships.every((item) => item.role === 'member')).toBe(
         true,
      );
   });
});
```

**How:** the repository tests and the route tests are two files because only the route tests need the Supabase mock. The roll-up's rows are proved at their source, `listOutgoingReferences`; the entity's relationship list is proved over HTTP (the last test of the API file).

## Verify segment 3

```bash
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
```

Expected: **synergy unit 103** (76 + 27: 6 neighbour tests, 21 replay tests). Integration: core 41, **synergy 159** (123 + 36: 18 repository tests, 18 route tests), sandbox-notes 11, sandbox-tasks 11.

Prove the tests:

- Remove the cycle check from `requireLinkableTarget`: only the loop test fails.
- Ignore `after` in `addListMember` (always pass `undefined`): three tests fail.
- Drop the member targets from `matchesListCreate`: one unit test fails.
- Order `listMembers` by `created_at` instead of `position`: three order tests fail.

Undo each change. Run the closing check. Commit and push: `feat(synergy): create a list, add a member and read a list in order`.

---

# Segment 4 — Move and remove members, delete a list

**Goal:** a member moves with one write, and a list delete takes its members with it.

## Step 4.1 — The fixed type code

File: `SYN/src/contracts/errors.ts`. Add `TYPE_FIXED: 'type_fixed'` to `SYNERGY_ERROR_CODE` and `[SYNERGY_ERROR_CODE.TYPE_FIXED]: HTTP_STATUS.UNPROCESSABLE_CONTENT` to `SYNERGY_ERROR_STATUS`. The final file is in step 5.2.

## Step 4.2 — Where a moved member goes

> **What and why:** the pure decision "is it already there?". It answers the member's new key, or its own key when it already sits in the asked place. The plan then sees no change, and a repeated move writes nothing ([[D272]]).

File: `SYN/src/repository/relationship-list-neighbours.ts`. Add at the end:

```ts
/**
 * Finds the key a member has after a move. The member goes right after `insertAfterId`
 * (`null`: first). A member that already sits there keeps its key, so a repeated
 * move writes nothing (D272). Answers `undefined` when `memberId` or
 * `insertAfterId` is not in `members`.
 *
 * @param members - The list's live members, in position order, the moved one included.
 */
export function createMovedRelationshipPosition(
   members: ReadonlyArray<RelationshipMemberPosition>,
   memberId: string,
   insertAfterId: string | null,
): string | undefined {
   const moved = members.find((member) => member.id === memberId);
   if (!moved) {
      return undefined;
   }

   const currentPosition = moved.position;
   // "After itself" is the place it already has
   if (insertAfterId === memberId) {
      return currentPosition;
   }

   const others = members.filter((member) => member.id !== memberId);
   const neighbours = findRelationshipNeighbourPositions(others, insertAfterId);
   if (!neighbours) {
      return undefined;
   }

   const { before, after } = neighbours;

   const [
      isFirstInPosition,
      isLastInPosition,
      isAlreadyPositionedBefore,
      isAlreadyPositionedAfter,
   ] = [
      !before,
      !after,
      !!before && before < currentPosition,
      !!after && after > currentPosition,
   ];
   const isAlreadyInRightPosition =
      (isFirstInPosition || isAlreadyPositionedBefore) &&
      (isLastInPosition || isAlreadyPositionedAfter);

   return isAlreadyInRightPosition
      ? currentPosition
      : createRelationshipPositionBetween(before, after);
}
```

File: `SYN/src/repository/relationship-list-neighbours.test.ts`. Add at the end:

```ts
describe('createMovedRelationshipPosition', () => {
   it('moves a member to the first place', () => {
      const position = createMovedRelationshipPosition(MEMBERS, 'c', null);

      expect(position).toBeDefined();
      expect(position! < 'a0').toBe(true);
   });

   it('moves a member to the last place', () => {
      const position = createMovedRelationshipPosition(MEMBERS, 'a', 'c');

      expect(position! > 'a2').toBe(true);
   });

   it('moves a member between two others', () => {
      const position = createMovedRelationshipPosition(MEMBERS, 'c', 'a');

      expect(position! > 'a0' && position! < 'a1').toBe(true);
   });

   it('keeps the key of a member that is first and moves to first', () => {
      expect(createMovedRelationshipPosition(MEMBERS, 'a', null)).toBe('a0');
   });

   it('keeps the key of a member that already follows `after`', () => {
      expect(createMovedRelationshipPosition(MEMBERS, 'b', 'a')).toBe('a1');
   });

   it('keeps the key of a member moved after itself', () => {
      expect(createMovedRelationshipPosition(MEMBERS, 'b', 'b')).toBe('a1');
   });

   it('answers undefined for a member or an `after` that is not in the list', () => {
      expect(
         createMovedRelationshipPosition(MEMBERS, 'x', null),
      ).toBeUndefined();
      expect(
         createMovedRelationshipPosition(MEMBERS, 'a', 'x'),
      ).toBeUndefined();
   });
});
```

**How:** the moved member is taken out of the list first, then `findRelationshipNeighbourPositions` finds the new neighbours. If the member's key already sorts between them, it keeps its key. `after` equal to the member's own id keeps its place.

## Step 4.3 — The updated fields and the plan

File: `SYN/src/repository/outbox.ts`. Add above `RelationshipEnds`, and type `relationship.updated`'s `fields` with it:

```ts
/** The fields of a relationship whose change records `relationship.updated` */
export const RELATIONSHIP_UPDATED_FIELDS = [
   'label',
   'type',
   'position',
] as const;
```
```ts
/** One of the fields in RELATIONSHIP_UPDATED_FIELDS */
export type RelationshipUpdatedField =
   (typeof RELATIONSHIP_UPDATED_FIELDS)[number];
```
```ts
/**
 * What each kind of event carries in its payload: only the facts a reader
 * needs to act on it. A kind missing here fails the typecheck.
 */
interface OutboxPayloads {
   'entity.created': { provider: string; type: string };
   'entity.content_saved': { contentSeq: number };
   'entity.version_bumped': { version: number };
   'entity.status_changed': { from: EntityStatus; to: EntityStatus };
   'relationship.created': RelationshipEnds & { type: string };
   // Which of the relationship's fields changed. The values stay in the row: a label
   // is user content.
   'relationship.updated': RelationshipEnds & {
      fields: RelationshipUpdatedField[];
   };
   'relationship.attached': RelationshipEnds;
   'relationship.detached': RelationshipEnds;
   'relationship.deleted': RelationshipEnds;
   // The counters before and after, so a reader sees how far the snapshot moved.
   // Counters are not user content.
   'relationship.snapshot_moved': RelationshipEnds & {
      from: Snapshot;
      to: Snapshot;
   };
}
```

File: `SYN/src/repository/relationship-update-plan.ts` (final form; `touchesSupersede` comes from segment 5)

```ts
import type { UpdateRelationshipRequest } from '../contracts/relationship';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from '../contracts/relationship-type';
import type { Actor } from './actor';
import {
   RELATIONSHIP_UPDATED_FIELDS,
   type OutboxEvent,
   type RelationshipEnds,
   type RelationshipUpdatedField,
} from './outbox';
import type { RelationshipRow } from './relationships';

/** What a PATCH will do to one relationship, decided from the row and the request alone */
export interface RelationshipUpdatePlan {
   /** The relationship's fields after the update */
   next: Pick<RelationshipRow, 'label' | 'type' | 'attached' | 'position'>;
   /** Fields that truly changed from its original value in database
    * triggering `relationship.updated` outbox event */
   changedFields: RelationshipUpdatedField[];
   /** `attached` really changes */
   attachedChanges: boolean;
   /** Nothing changes: write nothing, record nothing (D272) */
   changesNothing: boolean;
   /** The only change is a removal, which needs no entitlement */
   onlyRemoves: boolean;
   /** The only change is a member's place in its list, which changes no end */
   onlyMoves: boolean;
   /**
    * The request changes a type that must not change: a list's or a member's
    * (the members copy the list's type), or to or from `superseded-by` (only
    * creating and removing that link moves the source's status)
    */
   retypesFixedType: boolean;
   /** Relationship is soft-deleted (tombstoned) if update succeeds */
   becomesTombstone: boolean;
}

/**
 * Decides what a PATCH does, with no database access.
 *
 * @param movedPosition - The key the member has after the move, from
 * `createMovedRelationshipPosition`; `undefined` when the request does not move it.
 */
export function createRelationshipUpdatePlan(
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
   movedPosition?: string,
): RelationshipUpdatePlan {
   const next = {
      label: changes.label !== undefined ? changes.label : current.label,
      type: changes.type ?? current.type,
      attached: changes.attached ?? current.attached,
      position: movedPosition ?? current.position,
   };
   const changedFields = RELATIONSHIP_UPDATED_FIELDS.filter(
      (field) => next[field] !== current[field],
   );
   const attachedChanges = next.attached !== current.attached;
   const typeChanges = changedFields.includes('type');
   const touchesSupersede = [current.type, next.type].includes(
      SUPERSEDED_BY_RELATIONSHIP_TYPE,
   );

   return {
      next,
      changedFields,
      attachedChanges,
      changesNothing: changedFields.length === 0 && !attachedChanges,
      onlyRemoves: changedFields.length === 0 && !next.attached,
      becomesTombstone: attachedChanges && !next.attached && !current.mentioned,
      onlyMoves:
         changedFields.length === 1 &&
         changedFields[0] === 'position' &&
         !attachedChanges,
      retypesFixedType:
         typeChanges && (current.role !== 'solo' || touchesSupersede),
   };
}

/** Who and what the events of one update are about */
export interface RelationshipEventSubject {
   /** The relationship's id */
   subjectId: string;
   /** Who made the change */
   actor: Actor;
   /** The two entities the relationship joins */
   ends: RelationshipEnds;
}

/**
 * The events one update records, in order: `updated` when the label or type
 * changes, `attached` or `detached` when the flag changes, and `deleted` when
 * the relationship becomes a tombstone.
 */
export function createRelationshipUpdateEvents(
   plan: RelationshipUpdatePlan,
   { subjectId, actor, ends }: RelationshipEventSubject,
): OutboxEvent[] {
   // Each candidate event with the rule that decides whether it happens
   const candidates: ReadonlyArray<[boolean, OutboxEvent]> = [
      [
         plan.changedFields.length > 0,
         {
            subjectId,
            actor,
            kind: 'relationship.updated',
            payload: { ...ends, fields: plan.changedFields },
         },
      ],
      [
         plan.attachedChanges,
         {
            subjectId,
            actor,
            kind: plan.next.attached
               ? 'relationship.attached'
               : 'relationship.detached',
            payload: ends,
         },
      ],
      [
         plan.becomesTombstone,
         { subjectId, actor, kind: 'relationship.deleted', payload: ends },
      ],
   ];

   return candidates.filter(([happens]) => happens).map(([, event]) => event);
}
```

**How:**

- `RELATIONSHIP_UPDATED_FIELDS` is the one source of the fields `relationship.updated` names. The plan's own `UPDATABLE_FIELDS` is gone. It stays in `outbox.ts`: it is the shape of a stored event, not a contract clients send.
- `onlyMoves`: the only change is `position`. A move changes no end, so like a removal it needs no entitlement. A user who lost a feature can still reorder members that point at its entities. The write and the event still happen.
- `retypesFixedType`: a type change on a list or a member. The composite FK would refuse it anyway; the flag gives a clear 422 before the database throws.

File: `SYN/src/repository/relationship-update-plan.test.ts` (final form; the `superseded-by` block comes from segment 5)

```ts
import { describe, expect, it } from 'vitest';

import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
} from './relationship-update-plan';
import type { RelationshipRow } from './relationships';

// Only the fields the plan reads matter; the rest fill the row's type
const current = {
   label: 'old label',
   type: 'violates',
   attached: true,
   mentioned: false,
   role: 'solo',
   position: null,
} as RelationshipRow;

const member = {
   ...current,
   role: 'member',
   position: 'a1',
} as RelationshipRow;

const subject = {
   subjectId: 'relationship-1',
   actor: { kind: 'system' as const },
   ends: { fromId: 'a', toId: 'b' },
};

describe('createRelationshipUpdatePlan', () => {
   it('changes nothing when the request matches the row', () => {
      const plan = createRelationshipUpdatePlan(current, {
         label: 'old label',
         attached: true,
      });

      expect(plan.changesNothing).toBe(true);
      expect(createRelationshipUpdateEvents(plan, subject)).toEqual([]);
   });

   it('clears the label with null and keeps fields left out', () => {
      const plan = createRelationshipUpdatePlan(current, { label: null });

      expect(plan.next).toEqual({
         label: null,
         type: 'violates',
         position: null,
         attached: true,
      });
      expect(plan.changedFields).toEqual(['label']);
      expect(plan.onlyRemoves).toBe(false);
   });

   it('treats a detach as a removal and tombstones an unmentioned relationship', () => {
      const plan = createRelationshipUpdatePlan(current, { attached: false });

      expect(plan.onlyRemoves).toBe(true);
      expect(plan.becomesTombstone).toBe(true);
      expect(
         createRelationshipUpdateEvents(plan, subject).map((e) => e.kind),
      ).toEqual(['relationship.detached', 'relationship.deleted']);
   });

   it('keeps a mentioned relationship alive when it is detached', () => {
      const plan = createRelationshipUpdatePlan(
         { ...current, mentioned: true },
         { attached: false },
      );

      expect(plan.becomesTombstone).toBe(false);
   });

   it('records only attached for a reattach', () => {
      const plan = createRelationshipUpdatePlan(
         { ...current, attached: false, mentioned: true },
         { attached: true },
      );

      expect(plan.onlyRemoves).toBe(false);
      expect(
         createRelationshipUpdateEvents(plan, subject).map((e) => e.kind),
      ).toEqual(['relationship.attached']);
   });

   it('is not a removal when a detach comes with a retype', () => {
      const plan = createRelationshipUpdatePlan(current, {
         type: 'exception-to',
         attached: false,
      });

      expect(plan.onlyRemoves).toBe(false);
      expect(plan.changedFields).toEqual(['type']);
   });
});

describe('createRelationshipUpdatePlan for a member', () => {
   it('records a move as a change of `position` only', () => {
      const plan = createRelationshipUpdatePlan(member, { after: null }, 'a0');

      expect(plan.next.position).toBe('a0');
      expect(plan.changedFields).toEqual(['position']);
      expect(plan.onlyMoves).toBe(true);
      expect(plan.onlyRemoves).toBe(false);
      expect(createRelationshipUpdateEvents(plan, subject)).toEqual([
         expect.objectContaining({
            kind: 'relationship.updated',
            payload: expect.objectContaining({ fields: ['position'] }),
         }),
      ]);
   });

   it('changes nothing when the move keeps the key', () => {
      const plan = createRelationshipUpdatePlan(member, { after: null }, 'a1');

      expect(plan.changesNothing).toBe(true);
      expect(plan.onlyMoves).toBe(false);
   });

   it('is not a move when a label changes too', () => {
      const plan = createRelationshipUpdatePlan(
         member,
         { after: null, label: 'new' },
         'a0',
      );

      expect(plan.changedFields).toEqual(['label', 'position']);
      expect(plan.onlyMoves).toBe(false);
   });

   it('refuses a new type for a member or a list, not for a solo', () => {
      const retype = { type: 'cites' };
      const list = { ...current, role: 'list' } as RelationshipRow;

      expect(
         createRelationshipUpdatePlan(member, retype).retypesFixedType,
      ).toBe(true);
      expect(createRelationshipUpdatePlan(list, retype).retypesFixedType).toBe(
         true,
      );
      expect(
         createRelationshipUpdatePlan(current, retype).retypesFixedType,
      ).toBe(false);
   });
});

describe('createRelationshipUpdatePlan for superseded-by', () => {
   const supersede = { ...current, type: 'superseded-by' } as RelationshipRow;

   it('refuses a retype to or from superseded-by', () => {
      expect(
         createRelationshipUpdatePlan(current, { type: 'superseded-by' })
            .retypesFixedType,
      ).toBe(true);
      expect(
         createRelationshipUpdatePlan(supersede, { type: 'cites' })
            .retypesFixedType,
      ).toBe(true);
   });

   it('lets a superseded-by change its label', () => {
      const plan = createRelationshipUpdatePlan(supersede, { label: 'see v2' });

      expect(plan.retypesFixedType).toBe(false);
      expect(plan.changedFields).toEqual(['label']);
   });
});
```

## Step 4.4 — The repository: move, update, delete

File: `SYN/src/repository/relationships.ts`. A list has no target, so `requireAllowedChange` checks only its source:

```ts
/** What requireAllowedChange confirmed about a change */
interface AllowedChange {
   /** The relationship's target, live and unlocked; a list has none */
   target: EntityIndexRow | undefined;
   /** The new relationship type, when the type changes */
   newType: RelationshipTypeRow | undefined;
}
```
```ts
/**
 * Checks a change that adds or changes something:
 * 1) the new type is active,
 * 2) both ends are live and unlocked, and
 * 3) a new reference closes no loop.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
async function requireAllowedChange(
   tx: RlsTx,
   current: RelationshipRow,
   plan: RelationshipUpdatePlan,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<AllowedChange> {
   // A list has no target: only its source can be checked
   if (!hasTarget(current)) {
      await requireLiveEnd(tx, current.fromId, linkableTypes, enabledFeatures);
      return { target: undefined, newType: undefined };
   }

   const { fromId, toId } = current;
   const typeChanges = plan.changedFields.includes('type');
   const newType = typeChanges
      ? await requireActiveRelationshipType(tx, plan.next.type)
      : undefined;
   const { target } = await requireLiveEnds(
      tx,
      fromId,
      toId,
      linkableTypes,
      enabledFeatures,
   );

   const closesCycle =
      newType?.kind === 'reference' &&
      (await wouldCloseCycle(tx, {
         fromId,
         toId,
      }));
   if (closesCycle) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return { target, newType };
}
```

The moved key, read under the lock:

```ts
/**
 * Reads the key a member has after the move in `changes`, or `undefined` when
 * the request moves nothing. Throws SynergyError `not_a_member` when the row is
 * not a member of a list, or when `after` is not one of that list's live members.
 */
async function readMovedPosition(
   tx: RlsTx,
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
): Promise<string | undefined> {
   if (changes.after === undefined) {
      return undefined;
   }

   const moved =
      current.parentId === null
         ? undefined
         : createMovedRelationshipPosition(
              await listMembers(tx, current.parentId),
              current.id,
              changes.after,
           );
   if (moved === undefined) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   return moved;
}
```

`readMovedSnapshot` moves no snapshot for a row without a target:

```ts
/**
 * Reads the snapshot a change moves the relationship to: the target's current
 * version and revision when the relationship turns from an association into a
 * reference, and `undefined` when the snapshot stays. An association never
 * promised the target stays the same; a reference does, so it starts from
 * the target as it is now.
 */
async function readMovedSnapshot(
   tx: RlsTx,
   current: RelationshipRow,
   allowedChange: AllowedChange | undefined,
): Promise<SnapshotColumns | undefined> {
   if (allowedChange?.newType?.kind !== 'reference' || !allowedChange.target) {
      return undefined;
   }

   const oldType = await getRelationshipType(tx, current.type);
   const wasAssociation = oldType?.kind === 'association';

   return wasAssociation
      ? {
           toVersion: allowedChange.target.version,
           toRevision: allowedChange.target.revision,
        }
      : undefined;
}
```

A list's members follow it into the tombstone, under the list's batch:

```ts
/** What deleteListMembers needs to delete the members of a deleted list */
interface DeleteListMembersPayload {
   /** The list, already a tombstone */
   list: RelationshipRow;
   /** Who deleted the list */
   actor: Actor;
}
```
```ts
/**
 * Tombstones the live members of a deleted list, under the list's own deletion
 * batch (a restore brings back one whole batch), and records one
 * `relationship.deleted` for each. A list with no live members writes nothing.
 * It takes the user lock like every write; the caller holds it already, so
 * taking it again waits for nothing.
 */
const deleteListMembers = withUserLock(async function deleteListMembers(
   tx: RlsTx,
   payload: DeleteListMembersPayload,
): Promise<void> {
   const { list, actor } = payload;
   const deletedMembers = await tx
      .update(relationships)
      .set({
         deletedAt: list.deletedAt,
         deletionBatchId: list.deletionBatchId,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(relationships.parentId, list.id),
            isNull(relationships.deletedAt),
         ),
      )
      .returning();

   await recordEvents(
      tx,
      deletedMembers.map((member) => ({
         subjectId: member.id,
         actor,
         kind: 'relationship.deleted',
         payload: toRelationshipEnds(member),
      })),
   );
});
```

`createUpdateColumns` writes `position` too (the same value when nothing moves):

```ts
/** The columns one update writes, from its plan */
function createUpdateColumns(
   plan: RelationshipUpdatePlan,
   snapshot: SnapshotColumns | undefined,
   actor: Actor,
) {
   return {
      ...plan.next,
      ...snapshot,
      ...(plan.becomesTombstone ? createTombstone() : {}),
      updatedAt: sql`now()`,
      ...toActorColumns(actor),
      reason: null,
   };
}
```

The update (final form; the `markSourceActiveIfLastSupersedeRemoved` call comes from segment 5):

```ts
/** What updateRelationship needs to change a relationship */
export interface UpdateRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** The end state of the fields to change; a field left out stays as it is */
   changes: UpdateRelationshipRequest;
   /** Who is changing the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```
```ts
/**
 * Changes a relationship's label, type, `attached` flag or, for a member, its
 * place in its list to the end state in `changes` (D272). The plan decides what
 * happens; this function only reads, checks, writes and records:
 *
 * 1. A change that matches the row writes nothing.
 * 2. A change that only removes (`attached: false`) or only moves a member needs
 *    no entitlement: neither changes an end.
 * 3. Any other change is checked by requireAllowedChange, and a relationship that
 *    becomes a reference may move its snapshot (readMovedSnapshot).
 * 4. A relationship left with neither `attached` nor `mentioned` becomes a tombstone.
 * 5. When it was its source's last live `superseded-by`, the source is active again.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `not_a_member` or `type_fixed`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, changes, actor, linkableTypes, enabledFeatures } =
         payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const plan = createRelationshipUpdatePlan(
         current,
         changes,
         await readMovedPosition(tx, current, changes),
      );

      if (plan.retypesFixedType) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TYPE_FIXED);
      }
      if (plan.changesNothing) {
         return current;
      }

      const allowedChange =
         plan.onlyRemoves || plan.onlyMoves
            ? undefined
            : await requireAllowedChange(
                 tx,
                 current,
                 plan,
                 linkableTypes,
                 enabledFeatures,
              );
      const snapshot = await readMovedSnapshot(tx, current, allowedChange);

      const updated = requireRow(
         await tx
            .update(relationships)
            .set(createUpdateColumns(plan, snapshot, actor))
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvents(
         tx,
         createRelationshipUpdateEvents(plan, {
            subjectId: relationshipId,
            actor,
            ends: toRelationshipEnds(updated),
         }),
      );

      if (plan.becomesTombstone && updated.role === 'list') {
         await deleteListMembers(tx, { list: updated, actor });
      }

      if (plan.becomesTombstone) {
         await markSourceActiveIfLastSupersedeRemoved(tx, updated, actor);
      }

      return updated;
   },
);
```

The delete (final form; the `markSourceActiveIfLastSupersedeRemoved` call comes from segment 5):

```ts
/** What deleteRelationship needs to delete a relationship */
export interface DeleteRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** Who is deleting the relationship */
   actor: Actor;
}
```
```ts
/**
 * Deletes a relationship: it becomes a tombstone, with attachedandmentioned as they were,
 * so lesson 11 can restore it as it was. A list takes its live members with it, under
 * the same deletion batch (deleteListMembers). Removing needs no entitlement, so neither
 * end is checked. The last live `superseded-by` from an entity marks that entity active
 * again. A relationship that is already a tombstone stays as it is and records
 * nothing (D272).
 *
 * Throws SynergyError `not_found` for a relationship that is missing or someone else's.
 */
export const deleteRelationship = withUserLock(
   async function deleteRelationship(
      tx: RlsTx,
      payload: DeleteRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, actor } = payload;

      const current = await getRelationship(tx, relationshipId);
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      const alreadyDeleted = current.deletedAt !== null;
      if (alreadyDeleted) {
         return current;
      }

      const deleted = requireRow(
         await tx
            .update(relationships)
            .set({
               ...createTombstone(),
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.deleted',
         actor,
         payload: toRelationshipEnds(deleted),
      });

      if (deleted.role === 'list') {
         await deleteListMembers(tx, { list: deleted, actor });
      }

      await markSourceActiveIfLastSupersedeRemoved(tx, deleted, actor);

      return deleted;
   },
);
```

**How:**

- `deleteListMembers` is wrapped in `withUserLock`: lint (`sidekick/require-user-lock`) requires it for every `.update()`. The caller holds the lock already, so taking it again waits for nothing.
- The members take the list's `deleted_at` and `deletion_batch_id`, so a restore of the list (lesson 11) brings back one whole batch. A member removed earlier keeps its own batch and does not come back with the list.
- `DELETE` and `PATCH { attached: false }` on a list both call `deleteListMembers`. Without the `PATCH` path, a detached list would leave live members behind.
- A list with no members stays a list and stays readable.

## Step 4.5 — The tests

File: `SYN/tests/integration/relationship-lists.test.ts`. Add these two blocks after the `addListMember` block:

```ts
describe('updateRelationship on the members of a list', () => {
   // A list from a note to three targets: members[0], members[1], members[2]
   async function newList() {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const created = await createList(note, targets);
      return { note, targets, created, listId: created.list.id };
   }

   // Moves one relationship as the owner
   function updateAsOwner(
      relationshipId: string,
      changes: UpdateRelationshipRequest,
      enabledFeatures: string[] = [NOTES, TASKS],
   ) {
      return withRLS(owner, (tx) =>
         updateRelationship(tx, {
            relationshipId,
            changes,
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures,
         }),
      );
   }

   it('moves a member to the first place', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[2]?.id ?? '', { after: null });

      expect(await readTargets(listId)).toEqual([third, first, second]);
   });

   it('moves a member to the last place', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[0]?.id ?? '', {
         after: created.members[2]?.id,
      });

      expect(await readTargets(listId)).toEqual([second, third, first]);
   });

   it('moves a member between two others', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[2]?.id ?? '', {
         after: created.members[0]?.id,
      });

      expect(await readTargets(listId)).toEqual([first, third, second]);
   });

   it('writes one row and one relationship.updated with fields position', async () => {
      const { created, listId } = await newList();
      const moved = created.members[2]?.id ?? '';

      await updateAsOwner(moved, { after: null });

      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      // The others are the rows the list was created with, untouched
      expect(stored.filter((member) => member.id !== moved)).toEqual(
         created.members.filter((member) => member.id !== moved),
      );
      const events = await testAdminDb`
         SELECT kind, payload FROM outbox
         WHERE subject_id = ${moved} AND kind <> 'relationship.created'
      `;
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
         kind: 'relationship.updated',
         payload: { fields: ['position'] },
      });
   });

   it('answers the same row and records nothing for a move that is already in place', async () => {
      const { created } = await newList();
      const [first, second] = created.members;

      // The first member to the first place, the second right after the first
      const sameFirst = await updateAsOwner(first?.id ?? '', { after: null });
      const sameSecond = await updateAsOwner(second?.id ?? '', {
         after: first?.id,
      });

      expect(sameFirst).toEqual(first);
      expect(sameSecond).toEqual(second);
      const events = await testAdminDb`
         SELECT kind FROM outbox
         WHERE subject_id IN ${testAdminDb([first?.id ?? '', second?.id ?? ''])}
            AND kind = 'relationship.updated'
      `;
      expect(events).toHaveLength(0);
   });

   it('moves a member whose feature the caller lost: a move changes no end', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[2]?.id ?? '', { after: null }, []);

      expect(await readTargets(listId)).toEqual([third, first, second]);
   });

   it('answers not_a_member for an `after` outside the list, or on a row that is no member', async () => {
      const { note, created, listId } = await newList();
      const other = await newList();
      const solo = await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: note,
            toId: other.targets[0] ?? '',
            type: 'cites',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );
      const member = created.members[0]?.id ?? '';

      for (const [id, after] of [
         [member, randomUUID()],
         [member, other.created.members[0]?.id ?? ''],
         [solo.id, null],
         [listId, null],
      ] as const) {
         await expect(updateAsOwner(id, { after })).rejects.toMatchObject({
            code: SYNERGY_ERROR_CODE.NOT_A_MEMBER,
         });
      }
   });

   it('answers type_fixed for a new type on a member or a list', async () => {
      const { created, listId } = await newList();

      for (const id of [created.members[0]?.id ?? '', listId]) {
         await expect(
            updateAsOwner(id, { type: 'violates' }),
         ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.TYPE_FIXED });
      }
   });

   it('changes the label of a list after checking its source, and not its members', async () => {
      const { created, listId } = await newList();

      const changed = await updateAsOwner(listId, { label: 'Sources' });

      expect(changed).toMatchObject({ id: listId, label: 'Sources' });
      await expect(
         updateAsOwner(listId, { label: 'Again' }, []),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.LOCKED });
      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      expect(stored).toEqual(created.members);
   });
});
```
```ts
describe('deleting a list and its members', () => {
   // A list from a note to three targets
   async function newList() {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const created = await createList(note, targets);
      return { targets, created, listId: created.list.id };
   }

   // Deletes one relationship as the owner
   function deleteAsOwner(relationshipId: string) {
      return withRLS(owner, (tx) =>
         deleteRelationship(tx, { relationshipId, actor }),
      );
   }

   it('tombstones the list and every live member under one batch', async () => {
      const { created, listId } = await newList();

      const deleted = await deleteAsOwner(listId);

      const rows = await Promise.all(
         [listId, ...created.members.map((member) => member.id)].map((id) =>
            withRLS(owner, (tx) => getRelationship(tx, id)),
         ),
      );
      expect(deleted.deletionBatchId).not.toBeNull();
      for (const row of rows) {
         expect(row?.deletedAt).not.toBeNull();
         expect(row?.deletionBatchId).toBe(deleted.deletionBatchId);
      }
      expect(await withRLS(owner, (tx) => listMembers(tx, listId))).toEqual([]);
   });

   it('records one relationship.deleted per row, the list first', async () => {
      const { created, listId } = await newList();

      await deleteAsOwner(listId);

      const events = await testAdminDb`
         SELECT subject_id FROM outbox
         WHERE kind = 'relationship.deleted'
            AND subject_id IN ${testAdminDb([listId, ...created.members.map((member) => member.id)])}
         ORDER BY id
      `;
      expect(events.map((event) => event.subject_id)).toEqual([
         listId,
         ...created.members.map((member) => member.id),
      ]);
   });

   it('leaves a member that was removed earlier in its own batch', async () => {
      const { created, listId } = await newList();
      const removed = created.members[0]?.id ?? '';
      const earlier = await deleteAsOwner(removed);

      const deleted = await deleteAsOwner(listId);

      const row = await withRLS(owner, (tx) => getRelationship(tx, removed));
      expect(row?.deletionBatchId).toBe(earlier.deletionBatchId);
      expect(row?.deletionBatchId).not.toBe(deleted.deletionBatchId);
   });

   it('records nothing for a list that is already deleted', async () => {
      const { created, listId } = await newList();
      const ids = [listId, ...created.members.map((member) => member.id)];
      await deleteAsOwner(listId);
      const before = await testAdminDb`
         SELECT count(*)::int AS count FROM outbox
         WHERE subject_id IN ${testAdminDb(ids)}
      `;

      await deleteAsOwner(listId);

      const after = await testAdminDb`
         SELECT count(*)::int AS count FROM outbox
         WHERE subject_id IN ${testAdminDb(ids)}
      `;
      expect(after[0]?.count).toBe(before[0]?.count);
   });

   it('deletes one member with one row and keeps the order of the rest', async () => {
      const { targets, created, listId } = await newList();
      const [first, , third] = targets;

      const deleted = await deleteAsOwner(created.members[1]?.id ?? '');

      expect(deleted.deletedAt).not.toBeNull();
      expect(await readTargets(listId)).toEqual([first, third]);
      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      expect(stored).toEqual([created.members[0], created.members[2]]);
   });

   it('keeps a list readable when its last member is removed', async () => {
      const { created, listId } = await newList();
      for (const member of created.members) {
         await deleteAsOwner(member.id);
      }

      const detail = await withRLS(owner, (tx) =>
         getLiveRelationshipDetail(tx, listId),
      );

      expect(detail?.relationship.deletedAt).toBeNull();
      expect(detail?.members).toEqual([]);
   });

   it('takes the members too when a PATCH detaches the list', async () => {
      const { created, listId } = await newList();

      await withRLS(owner, (tx) =>
         updateRelationship(tx, {
            relationshipId: listId,
            changes: { attached: false },
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      const list = await withRLS(owner, (tx) => getRelationship(tx, listId));
      const member = await withRLS(owner, (tx) =>
         getRelationship(tx, created.members[0]?.id ?? ''),
      );
      expect(list?.deletedAt).not.toBeNull();
      expect(member?.deletionBatchId).toBe(list?.deletionBatchId);
      expect(await readTargets(listId)).toEqual([]);
   });
});
```

**How:** "records nothing for a list that is already deleted" counts only that list's outbox rows: the outbox table is shared with test files that run in parallel. "writes one row" checks `updated_at` of the other members.

## Verify segment 4

```bash
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
```

Expected: **synergy unit 114** (103 + 11: 7 move tests, 4 plan tests). Integration: core 41, **synergy 175** (159 + 16: 9 update tests, 7 delete tests), sandbox-notes 11, sandbox-tasks 11.

Prove the tests:

- Take `plan.onlyMoves` out of the entitlement skip in `updateRelationship`: "a move changes no end" fails.
- Remove the `deleteListMembers` call from `deleteRelationship`: three delete tests fail.

Undo each change. Run the closing check. Commit and push: `feat(synergy): move list members and delete a list with its members`.

---

# Segment 5 — Supersede with confirmation

**Goal:** the first `superseded-by` link asks for confirmation, then marks the old entity; the last removal sets it back; nothing else can break that rule.

## Step 5.1 — Error details in core

> **What and why:** `createErrorResponse` wrote only `{ code }`. The confirmation must carry a count. One optional argument keeps one error path.

File: `packages/foundation/core/src/api/error-response.ts` (final form)

```ts
import type { HttpStatus } from '../http/status';

/** The body of every API error response: a stable code, never words (D201) */
export interface ApiErrorBody<Code extends string = string> {
   /** Which error happened; the client looks up the words */
   code: Code;
}

/**
 * Facts a client needs to act on an error, such as a count to show. Values
 * only, never locale-specific copies (D201).
 */
export type ApiErrorDetails = Readonly<
   Record<string, string | number | boolean>
>;

/**
 * Builds an error response: the error's code, with any details beside it. The
 * code is written last, so a detail can never replace it.
 */
export function createErrorResponse(
   code: string,
   status: HttpStatus,
   details?: ApiErrorDetails,
): Response {
   const body: ApiErrorBody = { ...details, code };
   return Response.json(body, { status });
}
```

File: `packages/foundation/core/src/api/index.ts`. The `./error-response` export becomes:

```ts
export {
   createErrorResponse,
   type ApiErrorBody,
   type ApiErrorDetails,
} from './error-response';
```

File: `packages/foundation/core/src/api/error-response.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import { HTTP_STATUS } from '../http/status';
import { createErrorResponse } from './error-response';

describe('createErrorResponse', () => {
   it('answers a code-only body when there are no details', async () => {
      const response = createErrorResponse('not_found', HTTP_STATUS.NOT_FOUND);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
   });

   it('puts the details beside the code, and keeps the code on a clash', async () => {
      const response = createErrorResponse('cycle', HTTP_STATUS.CONFLICT, {
         code: 'something_else',
         count: 2,
      });

      expect(await response.json()).toEqual({ code: 'cycle', count: 2 });
   });
});
```

**How:** `code` is written last in the object, so a detail named `code` can never replace it. Details are values only (counts, ids, flags), never words ([[D201]]).

## Step 5.2 — Synergy's errors

File: `SYN/src/repository/errors.ts` (final form)

```ts
import type { ApiErrorDetails } from '@sidekick/core/api';

import type { SynergyErrorCode } from '../contracts/errors';

/**
 * An expected failure of a Synergy operation, identified by its code. `details`
 * go into the response body beside the code (`referencedBy` for
 * `confirmation_required`).
 */
export class SynergyError extends Error {
   constructor(
      readonly code: SynergyErrorCode,
      readonly details?: ApiErrorDetails,
   ) {
      super(code);
      this.name = 'SynergyError';
   }
}
```

File: `SYN/src/api/error-response.ts` (final form)

```ts
import { createErrorResponse } from '@sidekick/core/api';

import { SYNERGY_ERROR_STATUS } from '../contracts/errors';
import { SynergyError } from '../repository/errors';

/**
 * Turns a SynergyError into its HTTP response, with the status from the error
 * map and the error's details in the body. Anything else is rethrown, so
 * withApiGuard rolls the transaction back and answers 500.
 */
export function createSynergyErrorResponse(error: unknown): Response {
   if (!(error instanceof SynergyError)) {
      throw error;
   }

   return createErrorResponse(
      error.code,
      SYNERGY_ERROR_STATUS[error.code],
      error.details,
   );
}
```

File: `SYN/src/contracts/errors.ts` (final form, with the codes of segments 3 and 4)

```ts
import { z } from 'zod';

import { HTTP_STATUS, type HttpStatus } from '@sidekick/core/http';

/**
 * Every error Synergy can answer with, by name. Keys only (D201): the client
 * looks up the words, and SYNERGY_ERROR_STATUS gives each one its HTTP status.
 */
export const SYNERGY_ERROR_CODE = Object.freeze({
   NOT_FOUND: 'not_found',
   ID_IN_USE: 'id_in_use',
   STALE_CONTENT: 'stale_content',
   INVALID_CURSOR: 'invalid_cursor',
   CYCLE: 'cycle',
   LOCKED: 'locked',
   DEPRECATED_VOCABULARY: 'deprecated_vocabulary',
   IDEMPOTENCY_KEY_REUSED: 'idempotency_key_reused',
   INVALID_IDEMPOTENCY_KEY: 'invalid_idempotency_key',
   NOT_A_REFERENCE: 'not_a_reference',
   SNAPSHOT_OUTDATED: 'snapshot_outdated',
   NOT_A_LIST: 'not_a_list',
   NOT_A_MEMBER: 'not_a_member',
   TYPE_FIXED: 'type_fixed',
   CONFIRMATION_REQUIRED: 'confirmation_required',
   ENTITY_SUPERSEDED: 'entity_superseded',
});

/** One of Synergy's error codes */
export type SynergyErrorCode =
   (typeof SYNERGY_ERROR_CODE)[keyof typeof SYNERGY_ERROR_CODE];

/**
 * The HTTP status each code answers with (Synergy overview, API). Typed as a
 * Record, so a new code without a status fails the typecheck.
 */
export const SYNERGY_ERROR_STATUS: Readonly<
   Record<SynergyErrorCode, HttpStatus>
> = {
   [SYNERGY_ERROR_CODE.NOT_FOUND]: HTTP_STATUS.NOT_FOUND,
   [SYNERGY_ERROR_CODE.ID_IN_USE]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.STALE_CONTENT]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.INVALID_CURSOR]: HTTP_STATUS.BAD_REQUEST,
   [SYNERGY_ERROR_CODE.CYCLE]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.LOCKED]: HTTP_STATUS.FORBIDDEN,
   [SYNERGY_ERROR_CODE.DEPRECATED_VOCABULARY]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.IDEMPOTENCY_KEY_REUSED]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY]: HTTP_STATUS.BAD_REQUEST,
   [SYNERGY_ERROR_CODE.NOT_A_REFERENCE]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.SNAPSHOT_OUTDATED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.NOT_A_LIST]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.NOT_A_MEMBER]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.TYPE_FIXED]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.ENTITY_SUPERSEDED]: HTTP_STATUS.CONFLICT,
};

/**
 * The body of 409 `confirmation_required`: the first `superseded-by` link
 * waits for the user's confirmation. `referencedBy` is how many entities hold
 * a live reference to the entity about to be superseded.
 */
export const supersedeConfirmationBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED),
   referencedBy: z.int().nonnegative(),
});

/** The body of 409 `confirmation_required` */
export interface SupersedeConfirmationBody extends z.infer<
   typeof supersedeConfirmationBodySchema
> {}
```

File: `SYN/src/contracts/index.ts`. The `./errors` export block:

```ts
export {
   SYNERGY_ERROR_CODE,
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
   supersedeConfirmationBodySchema,
   type SupersedeConfirmationBody,
} from './errors';
```

File: `SYN/src/api/error-response.test.ts` (final form)

```ts
import { describe, expect, it } from 'vitest';

import {
   supersedeConfirmationBodySchema,
   SYNERGY_ERROR_CODE,
   type SynergyErrorCode,
} from '../contracts/errors';
import { SynergyError } from '../repository/errors';
import { createSynergyErrorResponse } from './error-response';

const CASES: [SynergyErrorCode, number][] = [
   [SYNERGY_ERROR_CODE.NOT_FOUND, 404],
   [SYNERGY_ERROR_CODE.STALE_CONTENT, 409],
];

describe('createSynergyErrorResponse', () => {
   it.each(CASES)(
      'answers %s with %i and a code-only body',
      async (code, status) => {
         const response = createSynergyErrorResponse(new SynergyError(code));

         expect(response.status).toBe(status);
         expect(await response.json()).toEqual({ code });
      },
   );

   it('puts the details in the body, beside the code', async () => {
      const response = createSynergyErrorResponse(
         new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
            referencedBy: 3,
         }),
      );

      expect(response.status).toBe(409);
      expect(
         supersedeConfirmationBodySchema.parse(await response.json()),
      ).toEqual({ code: 'confirmation_required', referencedBy: 3 });
   });

   it('rethrows anything that is not a SynergyError', () => {
      const error = new Error('database is down');

      expect(() => createSynergyErrorResponse(error)).toThrow(error);
   });
});
```

**How:** `readonly code` and `readonly details` are parameter properties: they declare and assign the fields. `SynergyError` gets no `status` field; `SYNERGY_ERROR_STATUS` stays the one source.

## Step 5.3 — The type name

File: `SYN/src/contracts/relationship-type.ts`. Add under `RelationshipKind`:

```ts
/**
 * The system relationship type from an old entity to each replacement. The
 * first live one marks its source superseded; it is never part of a list.
 */
export const SUPERSEDED_BY_RELATIONSHIP_TYPE = 'superseded-by';
```

It is not exported from `contracts/index.ts` until a client needs it. Now type the `refine` in `createListRelationshipRequestSchema` and the `confirm` field in `createSoloRelationshipRequestSchema` (step 2.3), and `touchesSupersede` in the plan (step 4.3).

`superseded-by` already exists as a seeded system row in `relationship_types` (kind `reference`, `is_system` true) since lesson 6. No migration.

## Step 5.4 — The status writes

File: `SYN/src/repository/entities.ts`. One private writer, the public `setEntityStatus` on top of it, and the two marks:

```ts
/** What writeEntityStatus needs to move an entity to a status */
interface EntityStatusWrite {
   /** The entity's index row, read under the user lock */
   current: EntityIndexRow;
   /** The status it moves to */
   status: EntityStatus;
   /** Who is changing it */
   actor: Actor;
}
```
```ts
/**
 * Moves an entity to a status and records `entity.status_changed`. A metadata
 * write: no counter moves. The status it already has changes nothing and
 * records nothing.
 */
const writeEntityStatus = withUserLock(async function writeEntityStatus(
   tx: RlsTx,
   { current, status, actor }: EntityStatusWrite,
): Promise<EntityIndexRow> {
   if (current.status === status) {
      return current;
   }

   const updated = requireRow(
      await tx
         .update(entityIndex)
         .set({
            status,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(entityIndex.id, current.id))
         .returning(),
   );

   await recordEvent(tx, {
      kind: 'entity.status_changed',
      subjectId: current.id,
      actor,
      payload: { from: current.status, to: status },
   });

   return updated;
});
```
```ts
/** What setEntityStatus needs to change an entity's status */
export interface SetEntityStatusPayload {
   /** The id of the entity */
   id: string;
   /** The status it moves to */
   status: ExplicitEntityStatus;
   /** Who is changing it */
   actor: Actor;
}
```
```ts
/**
 * Sets an entity's status to active or deprecated, and records the change.
 * Setting the status it already has changes nothing and records nothing.
 * Throws SynergyError `not_found` if the entity is deleted or never existed,
 * and `entity_superseded` while it is superseded: only its `superseded-by`
 * links decide its status then.
 */
export const setEntityStatus = withUserLock(
   async function setEntityStatusMutation(
      tx,
      payload: SetEntityStatusPayload,
   ): Promise<EntityIndexRow> {
      const { id, status, actor } = payload;
      const current = await getEntity(tx, id, { includeDeleted: false });
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      if (current.status === 'superseded') {
         throw new SynergyError(SYNERGY_ERROR_CODE.ENTITY_SUPERSEDED);
      }

      return writeEntityStatus(tx, { current, status, actor });
   },
);
```
```ts
/** What markEntitySuperseded and markEntityActive need */
export interface MarkEntityStatusPayload {
   /** The id of the entity */
   id: string;
   /** Who made the change that moves the status */
   actor: Actor;
}
```
```ts
/**
 * Moves an entity to a status that its `superseded-by` links decide. A
 * tombstone is moved too, so a restore (lesson 11) brings back a status that
 * matches its links. Throws SynergyError `not_found` for an id the user has no
 * entity with.
 */
async function markEntityStatus(
   tx: RlsTx,
   { id, actor }: MarkEntityStatusPayload,
   status: EntityStatus,
): Promise<EntityIndexRow> {
   const current = await getEntity(tx, id, { includeDeleted: true });
   if (!current) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return writeEntityStatus(tx, { current, status, actor });
}
```
```ts
/**
 * Marks an entity superseded. Only the first live `superseded-by` link from
 * it calls this, in the link's own transaction.
 */
export function markEntitySuperseded(
   tx: RlsTx,
   payload: MarkEntityStatusPayload,
): Promise<EntityIndexRow> {
   return markEntityStatus(tx, payload, 'superseded');
}
```
```ts
/**
 * Marks an entity active again. Only the removal of its last live
 * `superseded-by` link calls this, in the removal's own transaction.
 */
export function markEntityActive(
   tx: RlsTx,
   payload: MarkEntityStatusPayload,
): Promise<EntityIndexRow> {
   return markEntityStatus(tx, payload, 'active');
}
```

**How:**

- `writeEntityStatus` is the only writer of `entity_index.status`. It skips a status the entity already has, so a repeat records nothing.
- `setEntityStatus` (the status `PATCH`) refuses a superseded entity with `entity_superseded` (409). Only its `superseded-by` links decide its status then.
- `markEntitySuperseded` and `markEntityActive` fix the status by their names, so a caller cannot pass the wrong one. They also move a tombstone, so a restore in lesson 11 brings back a status that matches the links.

## Step 5.5 — The supersede in the relationship writes

File: `SYN/src/repository/relationships.ts`. The count of referencers, under `requireLinkableTarget`:

```ts
/**
 * How many entities hold a live reference to an entity: the entities that
 * superseding it would mark `urgent` (lesson 7). Associations are left out,
 * and an entity with several references to it counts once.
 */
async function countReferencers(tx: RlsTx, entityId: string): Promise<number> {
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

The create (final form):

```ts
/** What createRelationship needs to create a relationship */
export interface CreateRelationshipPayload {
   /** The relationship's id, generated by the client */
   id: string;
   /** The entity the relationship starts at */
   fromId: string;
   /** The entity the relationship points to */
   toId: string;
   /** A relationship type's source key, such as `violates` */
   type: string;
   /** Optional text that says what the target answers from the source's view */
   label?: string;
   /** For `superseded-by`: the user has seen how many entities reference the source */
   confirm?: boolean;
   /** Who is creating the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```
```ts
/**
 * Creates a relationship, held outside the text (`attached`). Under the user lock it
 * checks, in this order: both ends are live and the caller may link them,
 * the type exists and is active, and a reference does not close a loop. It
 * then snapshots the target's version and revision and records the event.
 *
 * The first `superseded-by` from an entity that is not superseded yet waits for
 * `confirm`, then marks that entity superseded in the same transaction.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `confirmation_required` (with `referencedBy`) or `id_in_use` (the id is
 * taken, by any relationship of any user): the handler decides beforehand
 * whether a repeated create is a replay.
 */
export const createRelationship = withUserLock(
   async function createRelationship(
      tx: RlsTx,
      payload: CreateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const {
         id,
         fromId,
         toId,
         type,
         label,
         confirm,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      const { source, target } = await requireLiveEnds(
         tx,
         fromId,
         toId,
         linkableTypes,
         enabledFeatures,
      );

      const relationshipType = await requireActiveRelationshipType(tx, type);

      // Associations may cycle; only a reference can close a loop.
      if (
         relationshipType.kind === 'reference' &&
         (await wouldCloseCycle(tx, { fromId, toId }))
      ) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
      }

      const startsSupersede =
         type === SUPERSEDED_BY_RELATIONSHIP_TYPE &&
         source.status !== 'superseded';
      if (startsSupersede && !confirm) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
            referencedBy: await countReferencers(tx, fromId),
         });
      }

      const [createdRow] = await tx
         .insert(relationships)
         .values({
            id,
            fromId,
            toId,
            type,
            label,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
            userId: currentUserId,
            attached: true,
            ...toActorColumns(actor),
         })
         .onConflictDoNothing({ target: relationships.id })
         .returning();

      if (!createdRow) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      await recordEvent(tx, {
         subjectId: id,
         actor,
         kind: 'relationship.created',
         payload: {
            ...toRelationshipEnds(createdRow),
            type: createdRow.type,
         },
      });

      if (startsSupersede) {
         await markEntitySuperseded(tx, { id: fromId, actor });
      }

      return createdRow;
   },
);
```

After a removal, under `deleteListMembers`:

```ts
/**
 * Runs after a relationship becomes a tombstone. When it was its source's last
 * live `superseded-by`, marks the source active again (decision 8); anything
 * else changes nothing.
 */
async function markSourceActiveIfLastSupersedeRemoved(
   tx: RlsTx,
   removed: RelationshipRow,
   actor: Actor,
): Promise<void> {
   if (removed.type !== SUPERSEDED_BY_RELATIONSHIP_TYPE) {
      return;
   }

   const [liveSupersede] = await tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, removed.fromId),
            eq(relationships.type, SUPERSEDED_BY_RELATIONSHIP_TYPE),
            isNull(relationships.deletedAt),
         ),
      )
      .limit(1);

   if (!liveSupersede) {
      await markEntityActive(tx, { id: removed.fromId, actor });
   }
}
```

Then type the calls to it in `updateRelationship` and `deleteRelationship` (step 4.4).

**How:**

- `startsSupersede`: the type is `superseded-by` and the source is not superseded yet. Only then is a confirmation needed. A second successor needs none.
- The checks (ends, type, cycle) run before the confirmation, so a loop answers `cycle`, never `confirmation_required`.
- `referencedBy` counts distinct entities with a live reference into the old entity. An association does not count, and an entity with two references counts once. These are the entities that lesson 7 will show an `urgent` dot.
- The status change runs in the link's transaction, under the same lock. The outbox gets `relationship.created` and `entity.status_changed` in one transaction.
- The supersede is always stored from the old entity: "B supersedes A" from B's page sends `{ fromId: A, toId: B, type: 'superseded-by' }`. `supersedes` is only the inverse label; `type: 'supersedes'` is 404.

## Step 5.6 — The tests

File: `SYN/tests/integration/supersede.test.ts` (new)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
import { supersedeConfirmationBodySchema } from '../../src/contracts/errors';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { getEntity, registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves supersede end to end: the real guard, handler and database, with
// only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
]);

const owner = randomUUID();

const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
function patch(id: string, body: object) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
   );
}

const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

// The same guard options as apps/app's route file
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
function post(body: object) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

// A solo relationship of `type` from `fromId` to `toId`
function link(fromId: string, toId: string, type: string, confirm?: boolean) {
   return post({ id: randomUUID(), fromId, toId, type, confirm });
}

function supersede(oldId: string, newId: string, confirm?: boolean) {
   return link(oldId, newId, 'superseded-by', confirm);
}

async function newNote(): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider: NOTES,
         type: 'note',
         displayName: 'A note',
         actor: { kind: 'human', id: owner },
      }),
   );
   return id;
}

// A confirmed superseded-by link; returns its id. `confirm` is ignored once
// the old entity is superseded, so every link can send it.
async function createSupersede(oldId: string, newId: string): Promise<string> {
   const response = await supersede(oldId, newId, true);
   expect(response.status).toBe(201);
   return (await response.json()).id;
}

async function statusOf(id: string) {
   const entity = await withRLS(owner, (tx) =>
      getEntity(tx, id, { includeDeleted: true }),
   );
   return entity?.status;
}

async function countLinksFrom(id: string): Promise<number> {
   const rows = await testAdminDb`
      SELECT id FROM relationships WHERE from_id = ${id}
   `;
   return rows.length;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'supersede-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('the first superseded-by link', () => {
   it('asks for confirmation with the number of entities that reference the old one, and writes nothing', async () => {
      const [oldNote, replacement, a, b, c, d] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
         newNote(),
         newNote(),
         newNote(),
      ]);
      // Counted: a (twice, counts once) and b. Not counted: c's association
      // and d's deleted reference.
      await link(a, oldNote, 'cites');
      await link(a, oldNote, 'derived-from');
      await link(b, oldNote, 'cites');
      await link(c, oldNote, 'violates');
      await link(d, oldNote, 'cites');
      await testAdminDb`
         UPDATE relationships SET deleted_at = now(), deletion_batch_id = gen_random_uuid()
         WHERE from_id = ${d}
      `;

      const response = await supersede(oldNote, replacement);

      expect(response.status).toBe(409);
      expect(
         supersedeConfirmationBodySchema.parse(await response.json()),
      ).toEqual({ code: 'confirmation_required', referencedBy: 2 });
      expect(await countLinksFrom(oldNote)).toBe(0);
      expect(await statusOf(oldNote)).toBe('active');
   });

   it('asks for an entity nobody references, with referencedBy 0', async () => {
      const response = await supersede(await newNote(), await newNote());

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
         code: 'confirmation_required',
         referencedBy: 0,
      });
   });

   it('creates the link with confirm and marks the old entity superseded, in one transaction', async () => {
      const [oldNote, replacement] = await Promise.all([newNote(), newNote()]);

      const response = await supersede(oldNote, replacement, true);
      const { id } = await response.json();

      expect(response.status).toBe(201);
      expect(await statusOf(oldNote)).toBe('superseded');
      const events = await testAdminDb`
         SELECT kind, xact_id FROM outbox
         WHERE subject_id IN (${id}, ${oldNote}) AND kind <> 'entity.created'
         ORDER BY xact_id, id
      `;
      expect(events.map((event) => event.kind)).toEqual([
         'relationship.created',
         'entity.status_changed',
      ]);
      expect(events[0]?.xact_id).toBe(events[1]?.xact_id);
   });
});

describe('a later superseded-by link', () => {
   it('needs no confirmation and records no second status change', async () => {
      const [oldNote, first, second] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
      ]);
      await createSupersede(oldNote, first);

      const response = await supersede(oldNote, second);

      expect(response.status).toBe(201);
      expect(await statusOf(oldNote)).toBe('superseded');
      const statusChanges = await testAdminDb`
         SELECT id FROM outbox
         WHERE subject_id = ${oldNote} AND kind = 'entity.status_changed'
      `;
      expect(statusChanges).toHaveLength(1);
   });
});

describe('a superseded-by list', () => {
   it('is refused before anything is read: supersede is solo only', async () => {
      const [oldNote, replacement] = await Promise.all([newNote(), newNote()]);

      const response = await post({
         role: 'list',
         id: randomUUID(),
         fromId: oldNote,
         type: 'superseded-by',
         members: [{ id: randomUUID(), toId: replacement }],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
      });
   });
});

describe('removing a superseded-by link', () => {
   it('keeps the entity superseded while another link is live, and marks it active with the last', async () => {
      const [oldNote, first, second] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
      ]);
      const firstLink = await createSupersede(oldNote, first);
      const secondLink = await createSupersede(oldNote, second);

      await remove(firstLink);
      const afterFirst = await statusOf(oldNote);
      await remove(secondLink);

      expect(afterFirst).toBe('superseded');
      expect(await statusOf(oldNote)).toBe('active');
   });

   it('marks the entity active when the last link is detached by PATCH, in one transaction', async () => {
      const [oldNote, replacement] = await Promise.all([newNote(), newNote()]);
      const supersedeLink = await createSupersede(oldNote, replacement);

      const response = await patch(supersedeLink, { attached: false });

      expect(response.status).toBe(200);
      expect(await statusOf(oldNote)).toBe('active');
      const events = await testAdminDb`
         SELECT xact_id FROM outbox
         WHERE (subject_id = ${supersedeLink} AND kind = 'relationship.deleted')
            OR (
               subject_id = ${oldNote}
               AND kind = 'entity.status_changed'
               AND payload->>'to' = 'active'
            )
      `;
      expect(events).toHaveLength(2);
      expect(events[0]?.xact_id).toBe(events[1]?.xact_id);
   });
});

describe('retyping', () => {
   it('refuses a retype to or from superseded-by with type_fixed, and allows a label', async () => {
      const [oldNote, replacement, other] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
      ]);
      const supersedeLink = await createSupersede(oldNote, replacement);
      const cites = await (await link(other, replacement, 'cites')).json();

      const toSupersede = await patch(cites.id, { type: 'superseded-by' });
      const fromSupersede = await patch(supersedeLink, { type: 'cites' });
      const label = await patch(supersedeLink, { label: 'see v2' });

      expect([toSupersede.status, fromSupersede.status, label.status]).toEqual([
         422, 422, 200,
      ]);
      expect(await toSupersede.json()).toEqual({ code: 'type_fixed' });
      expect(await statusOf(other)).toBe('active');
      expect(await statusOf(oldNote)).toBe('superseded');
   });
});

describe('a supersede loop', () => {
   it('is refused with cycle, before any confirmation is asked', async () => {
      const [noteA, noteB] = await Promise.all([newNote(), newNote()]);
      await createSupersede(noteA, noteB);

      const unconfirmed = await supersede(noteB, noteA);
      const confirmed = await supersede(noteB, noteA, true);

      expect([unconfirmed.status, confirmed.status]).toEqual([409, 409]);
      expect(await unconfirmed.json()).toEqual({ code: 'cycle' });
      expect(await confirmed.json()).toEqual({ code: 'cycle' });
      expect(await statusOf(noteB)).toBe('active');
   });
});
```

File: `SYN/tests/integration/entity-status.test.ts`. Import `markEntityActive` and `markEntitySuperseded` beside `registerEntity`, add these helpers above the first `describe`:

```ts
// Move the status the way a superseded-by link will, without a link
async function markSuperseded(id: string) {
   await withRLS(owner, (tx) =>
      markEntitySuperseded(tx, { id, actor: { kind: 'human', id: owner } }),
   );
}
```
```ts
async function markActive(id: string) {
   await withRLS(owner, (tx) =>
      markEntityActive(tx, { id, actor: { kind: 'human', id: owner } }),
   );
}
```
```ts
async function statusEvents(id: string) {
   return testAdminDb`
      SELECT payload FROM outbox
      WHERE subject_id = ${id} AND kind = 'entity.status_changed'
      ORDER BY xact_id, id
   `;
}
```

and this block at the end:

```ts
describe('markEntitySuperseded and markEntityActive', () => {
   it('marks an entity superseded and active again, recording each change once', async () => {
      signInAs(owner);
      const id = await newEntity();

      await markSuperseded(id);
      await markSuperseded(id);
      const superseded = await (await read(id)).json();
      await markActive(id);
      const active = await (await read(id)).json();

      expect([superseded.status, active.status]).toEqual([
         'superseded',
         'active',
      ]);
      // The repeated mark changed nothing and recorded nothing
      expect((await statusEvents(id)).map((event) => event.payload)).toEqual([
         { from: 'active', to: 'superseded' },
         { from: 'superseded', to: 'active' },
      ]);
   });

   it('refuses a status PATCH on a superseded entity with entity_superseded', async () => {
      signInAs(owner);
      const id = await newEntity();
      await markSuperseded(id);

      const deprecate = await setStatus(id, 'deprecated');
      const activate = await setStatus(id, 'active');

      expect([deprecate.status, activate.status]).toEqual([409, 409]);
      expect(await deprecate.json()).toEqual({ code: 'entity_superseded' });
      expect(await (await read(id)).json()).toMatchObject({
         status: 'superseded',
      });
   });
});
```

## Verify segment 5

```bash
pnpm turbo test --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
```

Expected: unit **core 43** (41 + 2), **synergy 117** (114 + 3). Integration: core 41, **synergy 186** (175 + 11: 9 supersede tests, 2 status tests), sandbox-notes 11, sandbox-tasks 11.

Prove the tests:

- Remove the `markEntitySuperseded` call from `createRelationship`: two supersede tests fail.
- Remove the `markSourceActiveIfLastSupersedeRemoved` call from `updateRelationship`: the `PATCH` test fails.

Undo each change. Run the closing check. Commit and push: `feat(synergy): supersede with confirmation`.

---

# Segment 6 — The scenario tests and the exit check

**Goal:** one file that tells the lesson's scenarios from a reader's view, then the code PR. The coach wrote this file at Pratik's request. No production code changed.

## Step 6.1 — The scenario file

File: `SYN/tests/integration/lists-and-supersede.test.ts` (new)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
import { createListRelationshipsHandler } from '../../src/api/list-relationships';
import { createReadEntityHandler } from '../../src/api/read-entity';
import { readRelationshipHandler } from '../../src/api/read-relationship';
import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
import { entityReadSchema } from '../../src/contracts/entity';
import {
   relationshipsPageSchema,
   relationshipWithMembersSchema,
} from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// The lesson's rules from a reader's view: a note keeps an ordered list of
// sources, and a task is replaced by two others. Every call goes through the
// real guard, handlers and database; only the Supabase session is faked (see
// signInAs). The route files hold the edge cases; relationship-lists-schema
// proves that the database refuses a member with another parent, `from` or
// `type`.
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

// The same guard options as apps/app's route files
const CREATE = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
const READ_RELATIONSHIP = withApiGuard(readRelationshipHandler);
const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));

async function registerNewEntity(provider: typeof NOTES | typeof TASKS) {
   const id = randomUUID();
   await withRLS(owner, (tx) => {
      return registerEntity(tx, {
         id,
         provider,
         type: provider === NOTES ? 'note' : 'task',
         displayName: 'an entity',
         actor: { kind: 'human', id: owner },
      });
   });
   return id;
}

function post(body: object) {
   return CREATE(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function createList(fromId: string, toIds: string[]) {
   const response = await post({
      role: 'list',
      id: randomUUID(),
      fromId,
      type: 'cites',
      members: toIds.map((toId) => ({ id: randomUUID(), toId })),
   });
   expect(response.status).toBe(201);
   return relationshipWithMembersSchema.parse(await response.json());
}

async function addMember(parentId: string, toId: string, after?: string) {
   const id = randomUUID();
   const response = await post({
      role: 'member',
      id,
      parentId,
      toId,
      ...(after === undefined ? {} : { after }),
   });
   expect(response.status).toBe(201);
   return id;
}

async function moveMember(id: string, after: string | null) {
   const response = await UPDATE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify({ after }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

/** The ids of a list's members, in the order a reader sees them */
async function readMemberIds(listId: string) {
   const response = await READ_RELATIONSHIP(
      new Request(`http://localhost/api/synergy/relationships/${listId}`),
      { params: Promise.resolve({ id: listId }) },
   );
   expect(response.status).toBe(200);
   const list = relationshipWithMembersSchema.parse(await response.json());
   return (list.members ?? []).map((member) => member.id);
}

function supersede(fromId: string, toId: string, confirm?: true) {
   return post({
      id: randomUUID(),
      fromId,
      toId,
      type: 'superseded-by',
      ...(confirm === undefined ? {} : { confirm }),
   });
}

async function removeRelationship(id: string) {
   const response = await DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

async function readStatus(id: string) {
   const response = await READ_ENTITY(
      new Request(`http://localhost/api/synergy/entities/${id}`),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
   return entityReadSchema.parse(await response.json()).status;
}

/** What the author sees on the note: the title dot and each link's dot */
async function viewNote(noteId: string) {
   const readResponse = await READ_ENTITY(
      new Request(`http://localhost/api/synergy/entities/${noteId}`),
      { params: Promise.resolve({ id: noteId }) },
   );
   const listResponse = await LIST(
      new Request(
         `http://localhost/api/synergy/entities/${noteId}/relationships?direction=out`,
      ),
      { params: Promise.resolve({ id: noteId }) },
   );
   expect(readResponse.status).toBe(200);
   expect(listResponse.status).toBe(200);

   const { rollUp } = entityReadSchema.parse(await readResponse.json());
   const { relationships: links } = relationshipsPageSchema.parse(
      await listResponse.json(),
   );
   return { rollUp, links };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'lists-and-supersede-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES}), (${owner}, ${TASKS})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a note keeps an ordered list of sources', () => {
   it('keeps its order through an insert and two moves', async () => {
      const note = await registerNewEntity(NOTES);
      const [a, b, c] = await Promise.all([
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
      ]);
      const list = await createList(note, [a, b]);
      const [first, second] = await readMemberIds(list.id);
      expect(first).toBeDefined();
      expect(second).toBeDefined();

      // The new source goes between the two
      const inserted = await addMember(list.id, c, first);
      expect(await readMemberIds(list.id)).toEqual([first, inserted, second]);

      // The last one moves to the top, then the first one to the end
      await moveMember(second!, null);
      expect(await readMemberIds(list.id)).toEqual([second, first, inserted]);
      await moveMember(second!, inserted);
      expect(await readMemberIds(list.id)).toEqual([first, inserted, second]);
   });
});

describe('a task is replaced by two others', () => {
   it('asks first, then marks the task and shows the note an urgent dot', async () => {
      const note = await registerNewEntity(NOTES);
      const [oldTask, newTaskA, newTaskB] = await Promise.all([
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
      ]);
      const cite = randomUUID();
      expect(
         (await post({ id: cite, fromId: note, toId: oldTask, type: 'cites' }))
            .status,
      ).toBe(201);
      expect((await viewNote(note)).rollUp).toEqual({ relationshipIds: [] });

      const asked = await supersede(oldTask, newTaskA);
      expect(asked.status).toBe(409);
      expect(await asked.json()).toEqual({
         code: 'confirmation_required',
         referencedBy: 1,
      });
      expect(await readStatus(oldTask)).toBe('active');

      const first = await supersede(oldTask, newTaskA, true);
      expect(first.status).toBe(201);
      const firstLink = relationshipWithMembersSchema.parse(await first.json());
      expect(await readStatus(oldTask)).toBe('superseded');

      // A second successor needs no confirmation
      const second = await supersede(oldTask, newTaskB);
      expect(second.status).toBe(201);
      const secondLink = relationshipWithMembersSchema.parse(
         await second.json(),
      );

      const { rollUp, links } = await viewNote(note);
      expect(links).toMatchObject([{ id: cite, attention: 'urgent' }]);
      expect(rollUp).toEqual({ attention: 'urgent', relationshipIds: [cite] });

      // One successor link goes: the task stays superseded. The last goes:
      // the task is active again and the note's link has no dot.
      await removeRelationship(firstLink.id);
      expect(await readStatus(oldTask)).toBe('superseded');
      await removeRelationship(secondLink.id);
      expect(await readStatus(oldTask)).toBe('active');

      const after = await viewNote(note);
      expect(after.links[0]?.attention).toBeUndefined();
      expect(after.rollUp).toEqual({ relationshipIds: [] });
   });

   it('refuses a supersede loop with cycle', async () => {
      const [taskA, taskB] = await Promise.all([
         registerNewEntity(TASKS),
         registerNewEntity(TASKS),
      ]);
      expect((await supersede(taskA, taskB, true)).status).toBe(201);

      const loop = await supersede(taskB, taskA, true);

      expect(loop.status).toBe(409);
      expect(await loop.json()).toEqual({ code: 'cycle' });
      expect(await readStatus(taskB)).toBe('active');
   });
});
```

**How:** every scenario goes through the real guard and handlers. `viewNote` reads the roll-up from `GET /entities/:id` and the note's links from `GET .../relationships`. The database refusals (a member of a member, another `from` or `type`) stay in `relationship-lists-schema.test.ts` and are named in a comment, not repeated. The earlier files keep the edge cases.

## Step 6.2 — The backlog items

File: `content/docs/04-phases/backlogged-unplanned.md`. Add B27 and B28 at the end:

```md
### B27 — Retype a list

### B28 — The status a removed supersede returns to
```

Each item has three paragraphs (What, Why deferred, When to implement); copy them from the file.

## Verify segment 6

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 189** (186 + 3), sandbox-notes 11, sandbox-tasks 11.

Run the closing check. Then push the branch and open the code PR `feat(synergy): list relationships and supersede`. Its `checks` job green in CI is the exit check.

---

# After the lesson

1. The squash-merged PR is [sidekick#90](https://github.com/mehtapratik/sidekick/pull/90). With lesson 5, it proves the Phase 3 exit criterion "deprecate and supersede work".
2. The dev database is migrated through Synergy `0019`. Tests: integration core 41, synergy 189, sandbox-notes 11, sandbox-tasks 11; unit core 43, synergy 117.
3. What stays open:
   - **Two brainstorms before lesson 9** (in the [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief|lesson 9 brief]]'s Handover): how users link lists, and workflow-only relationship types such as `superseded-by`.
   - **B27** (retype a list), **B28** (the status a removed supersede returns to), **B29** (`Relationship` as a discriminated union on `role`), **B30** (a read that lists the referencers), **B31** (delete a list but keep its members) in [[backlogged-unplanned]].
   - **`parseRouteId`:** the `z.uuid()` path-id check now sits in eight handlers.
   - **`LINKABLE_TYPES` is copied into the integration test files** (now eleven). Move it to a shared test helper.
