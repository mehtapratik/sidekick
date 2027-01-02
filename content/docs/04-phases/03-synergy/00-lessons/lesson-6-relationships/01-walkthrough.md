---
publish: true
id: build.phase-3.lesson-6
title: "Synergy Lesson 6 Walkthrough: Relationships, Relationship Types and Cycles"
created: 2026-12-09
updated: 2027-01-01
kind: guidance
version: 1.0.3
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - database
   - postgresql
   - rls
   - api
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-6-relationships/00-brief]]"
---

> **Post note (2026-12-25):** [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/01-walkthrough|Lesson 11]] made `untyped` an association ([[D325]]; migration `0023`), where this lesson seeds it as a reference. It also moved `requireLiveEnd` to `repository/entities.ts` as `requireLiveEntity`, and renamed `listRelationships` to `getEntityRelationships`. The code below shows the lesson as it was merged.

> **Post note (2026-12-30):** [sidekick#116](https://github.com/mehtapratik/sidekick/pull/116) renamed `RelationshipState` to `EntityAvailability`, `RELATIONSHIP_STATES` to `ENTITY_AVAILABILITIES` and `decideRelationshipState` to `decideEntityAvailability`, because the value describes the entity at the other end and not the link. In the JSON of `GET /api/synergy/entities/:id/relationships`, the field `state` is now `relatedEntity.availability`. The later lessons use the old names too.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

<span id="synergy-lesson-6-walkthrough--relationships-relationship-types-and-cycles"></span>

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-6-relationships/00-brief|lesson 6]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Synergy gets the stored connection between two entities. You build: the vocabulary of relationship types; the `relationships` table; the registration that tells Synergy which feature gates a type; the cycle check that refuses a reference loop; idempotency keys; the routes to create, change, delete and list relationships; and, last, a rule that a repeated id never answers 500. It implements the [[03-system-design/functional-design/04-synergy/00-overview|Synergy overview]] (Type registration, Tables, Write path, API), [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]], [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]] and [[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]].

It shipped as [sidekick#80](https://github.com/mehtapratik/sidekick/pull/80), one squash-merged PR from the branch `feat/synergy/links`, built in seven segments. What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-6-relationships/02-notes|the notes]].

Run everything from the Sidekick repo root unless a step says otherwise.

## How to read this page

- **Each file appears once, in its final form, at the step that first needs it.** A file that later segments extend (such as `relationships.ts`) is shown one function at a time. Where a part belongs to a later segment, the text says so. Type it now or later, but type it as shown.
- **Imports.** Add the imports your editor offers, and remove the ones the linter calls unused. Prettier sorts them. The final import blocks of the two biggest files are in step 7.6.
- **Names.** The code uses the final names: `relationship`, `relationship_types`, `attached`. Pratik first typed `relation_types` and `cited`, and renamed them in two migrations (`0015`, `0017`). If you start from the final names, you do not need those two renames. [History of the two renames](#history-the-two-renames) shows the merged SQL, and your migrations are numbered `0013` to `0015`, not `0013` to `0017`. The end schema is the same.
- **Hand-written SQL.** `pnpm db:generate` writes the tables. Some SQL cannot be generated (seed rows, `FORCE ROW LEVEL SECURITY`, triggers, grants), so you append it to the generated file by hand. Never regenerate or squash a migration afterwards ([[D280]]).
- **Commands that read `.env.local`** (`db:migrate`) run from the repo root. `pnpm db:generate` asks no question except for a rename; if drizzle-kit asks, answer in a real terminal (Turbo does not pass arrow keys to a prompt).
- **Who typed what.** Pratik typed the lesson's code. Three parts came from the coach: the three small PRs of step 5.8 (guard, `requireRow`, lint rule) and the tasks provider of step 7.4 (the same pattern as notes, written at Pratik's request). The cycle check (step 4.1) is Pratik's own.

## Where the build differs from the brief

- **Both ends must be live** for a create (the brief checked only the target). The API takes `fromId` from the body, so an entitlement revoked while a tab was open would otherwise still write from a locked type ([[D281]]).
- **`createRelationship` owns the rules**, not the handler. It checks under the user lock: type, both ends, cycle, then inserts. The handler does HTTP and idempotency only.
- **`cited` became `attached`** (it clashed with the relationship type `cites`), and **"link" became "relationship" in code** ([[D277]]). The routes are `/api/synergy/relationships`. The vocabulary table is `relationship_types`.
- **A removal needs no entitlement.** `DELETE` and `PATCH { attached: false }` work through a locked end ([[D281]]).
- **The update is a pure plan plus a thin shell** ([[D276]]).
- **A repeated delete answers 200** with no new event, and a repeated create id replays or answers 409 `id_in_use` ([[D272]]).
- **Segment 7 was added in segment 4**: a repeated id never answers 500, for notes, tasks and relationships.
- **Three small PRs went into the lesson branch** (#75 the guard, #76 `noUncheckedIndexedAccess` with `requireRow`, #77 the lint rule `no-barrel-imports`). Step 5.8 covers them.
- **The words for the types' labels are not stored yet.** Synergy returns keys only ([[D201]]); lesson I1 adds the catalog.

## Before you start

The branch comes from `main` after lesson 5 (outbox) merged, with the dev database migrated through Synergy `0012`.

```bash
git switch main && git pull
git switch -c feat/synergy/links
pnpm install
pnpm test:integration --output-logs=errors-only
```

Expected: green. Write down the integration test counts per package. At this point: **core 35, synergy 39, sandbox-notes 6, sandbox-tasks 6**.

---

## Segment 1 — relationship types

**Goal:** the seeded vocabulary every relationship's type points at, and `GET /api/synergy/relationship-types`.

Three decisions come first. Write down the answers; the code follows them.

1. **Keys only.** The table stores keys. The words for their labels wait for lesson I1 (Synergy's own catalog, [[D201]]). Nothing in Phase 3a draws a type's name.
2. **A global table.** The vocabulary is the same for every user, so the table has no `user_id`. `app_runtime` may only read it: RLS forced, a `SELECT` policy `USING (true)`, no write grants. Rows come only from migrations. It is never deleted from (a type is deprecated by status).
3. **A symmetric type has the same key on both sides** (`related-to` reads `related-to` from either end).

### Step 1.1 — the table

> **What and why:** one row per type. `source_key` is the identity: how the source reads the relationship ("cites"). `target_key` is how the target reads it ("cited-by"). `kind` says whether the source relies on the target (reference: it goes stale, blocks deletes, cannot cycle) or only connects (association).

`packages/platform/synergy/src/contracts/relationship-type.ts` holds the closed sets the schema uses:

```ts
import { z } from 'zod';

/** A reference points at its target; an association only relates the two. */
export const RELATIONSHIP_KINDS = ['reference', 'association'] as const;

/** Whether a relationship is a reference or an association */
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/** A deprecated type stays on existing relationships but is refused on new ones. */
export const RELATIONSHIP_TYPE_STATUSES = ['active', 'deprecated'] as const;

/** Whether a relationship type can be chosen for new relationships */
export type RelationshipTypeStatus =
   (typeof RELATIONSHIP_TYPE_STATUSES)[number];

/**
 * A relationship type as Synergy's API returns it. Keys only (D201): the words
 * for each key come from Synergy's catalog.
 */
export const relationshipTypeSchema = z.object({
   // The name the relationship's source gives the relation: 'violates'
   sourceKey: z.string(),
   // The name the target gives it back: 'violated-by'
   targetKey: z.string(),
   kind: z.enum(RELATIONSHIP_KINDS),
   status: z.enum(RELATIONSHIP_TYPE_STATUSES),
   isSystem: z.boolean(),
});

/** A relationship type as Synergy's API returns it */
export interface RelationshipType extends z.infer<
   typeof relationshipTypeSchema
> {}
```

`packages/platform/synergy/src/db/schema/relationship-types.ts`:

```ts
import { sql } from 'drizzle-orm';
import { boolean, check, pgPolicy, pgTable, text } from 'drizzle-orm/pg-core';

import { timestamps } from '@sidekick/core/db/columns';

import {
   RELATIONSHIP_KINDS,
   RELATIONSHIP_TYPE_STATUSES,
} from '../../contracts/relationship-type';
import { createInListCheck, toSqlList } from './columns';

/**
 * The vocabulary every relationship's type points at. Keys only (D201): the words
 * for each key arrive with Synergy's own catalog (lesson I1).
 *
 * Global: the same for every user, with no user_id. app_runtime may only read
 * it; rows come from migrations. A symmetric type (related-to) has the same
 * key on both sides.
 *
 * Delete model: hard delete. A type is deprecated by status, never deleted.
 */
export const relationshipTypes = pgTable(
   'relationship_types',
   {
      // The name the relationship's source gives the relation ("violates").
      sourceKey: text('source_key').primaryKey(),
      // The name the target gives it back ("violated-by").
      targetKey: text('target_key').notNull(),
      kind: text('kind', { enum: RELATIONSHIP_KINDS }).notNull(),
      status: text('status', { enum: RELATIONSHIP_TYPE_STATUSES })
         .notNull()
         .default('active'),
      // System rows (untyped, superseded-by) are Synergy's own, not vocabulary.
      isSystem: boolean('is_system').notNull().default(false),
      ...timestamps,
   },
   (self) => [
      check(
         'relationship_types_kind_check',
         createInListCheck(self.kind, RELATIONSHIP_KINDS),
      ),
      check(
         'relationship_types_status_check',
         sql`${self.status} IN 
        (${toSqlList(RELATIONSHIP_TYPE_STATUSES)})`,
      ),
      // Every user reads the same rows. No write policy: with RLS on, no
      // policy means no write, and the migration revokes the grants as well.
      pgPolicy('relationship_types_read_all', {
         for: 'select',
         using: sql`true`,
      }),
   ],
);
```

Export both. In `packages/platform/synergy/src/db/schema/index.ts` add:

```ts
export * from './relationship-types';
```

In `packages/platform/synergy/src/contracts/index.ts` add:

```ts
export {
   RELATIONSHIP_KINDS,
   type RelationshipKind,
   RELATIONSHIP_TYPE_STATUSES,
   type RelationshipTypeStatus,
   relationshipTypeSchema,
   type RelationshipType,
} from './relationship-type';
```

> **How:** the CHECKs are generated from the constants (D266: text plus CHECK, never a Postgres enum). The policy `USING (true)` is declared in the schema, so drizzle-kit writes it.

### Step 1.2 — the migration and the seed

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=relationship_types
```

This writes `packages/platform/synergy/src/db/migrations/0013_relationship_types.sql`, its snapshot and a journal entry (the three move together). Open the `.sql` file. Append the seed and the two walls to the **end** of it, after the generated statements:

```sql
-- The starter vocabulary (relationships PRD) and the two system rows.
-- Seeded BEFORE the FORCE below: FORCE makes the table owner obey RLS too,
-- and there is no INSERT policy, so after it not even this migration could write.
INSERT INTO "relationship_types" ("source_key", "target_key", "kind", "is_system") VALUES
	-- References: the source points at the target.
	('derived-from', 'source-of', 'reference', false),
	('cites', 'cited-by', 'reference', false),
	('supported-by', 'evidence-for', 'reference', false),
	('explained-by', 'explains', 'reference', false),
	('exception-to', 'has-exception', 'reference', false),
	-- Associations: the two entities are only related. May form loops.
	('inspired-by', 'inspiration-for', 'association', false),
	('next', 'previous', 'association', false),
	('related-to', 'related-to', 'association', false),
	('contradicts', 'contradicts', 'association', false),
	('defined-by', 'defines', 'association', false),
	('violates', 'violated-by', 'association', false),
	-- System rows: Synergy's own, not part of the vocabulary users pick from.
	('untyped', 'untyped', 'reference', true),
	('superseded-by', 'supersedes', 'reference', true);
--> statement-breakpoint

-- Two walls, as for the outbox (0009). The policy limits WHICH rows are
-- visible; this REVOKE limits WHICH operations app_runtime may run. Core's
-- default privileges gave it all four; it keeps SELECT only.
ALTER TABLE "relationship_types" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON "relationship_types" FROM app_runtime;
```

Then apply it to the dev database:

```bash
pnpm db:migrate
```

> **What and why:** the 13 rows are the starter vocabulary from the [[02-prd/03-features/01-synergy/02.prd.features.synergy.relationships|relationships PRD]] plus two system rows: `untyped` (the default) and `superseded-by` (used in lesson 8). The seed comes **before** `FORCE ROW LEVEL SECURITY`: `FORCE` makes the table owner obey RLS, there is no insert policy, so a later insert in the same migration would fail. The `REVOKE` is the second wall: the policy limits which rows are visible, the grant limits which operations `app_runtime` may run.
>
> **Gotcha:** a later migration that changes a `relationship_types` row must run `ALTER TABLE relationship_types NO FORCE ROW LEVEL SECURITY` first and `FORCE` again after, or it runs as a role that bypasses RLS ([[D280]]).

### Step 1.3 — the repository

`packages/platform/synergy/src/repository/relationship-types.ts`:

```ts
import { asc, eq, type InferSelectModel } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { relationshipTypes } from '../db/schema/relationship-types';

/** A row of relationship_types, exactly as Drizzle returns it */
export interface RelationshipTypeRow extends InferSelectModel<
   typeof relationshipTypes
> {}

/** Every relationship type, in a fixed order so the API answer is stable. */
export async function listRelationshipTypes(
   tx: RlsTx,
): Promise<RelationshipTypeRow[]> {
   return tx
      .select()
      .from(relationshipTypes)
      .orderBy(asc(relationshipTypes.sourceKey));
}

/**
 * One relationship type by its source key, or undefined when there is none.
 * Segment 4's relationship create uses it to refuse an unknown or deprecated type.
 */
export async function getRelationshipType(
   tx: RlsTx,
   sourceKey: string,
): Promise<RelationshipTypeRow | undefined> {
   const [row] = await tx
      .select()
      .from(relationshipTypes)
      .where(eq(relationshipTypes.sourceKey, sourceKey))
      .limit(1);

   return row;
}
```

> **What and why:** `listRelationshipTypes` serves the route. `getRelationshipType` returns the row or `undefined`; the create and update paths in segments 4 and 5 use it to refuse an unknown or deprecated type.

### Step 1.4 — the handler and the route

`packages/platform/synergy/src/api/list-relationship-types.ts`:

```ts
import type { ApiHandler } from '@sidekick/core/api';

import type { RelationshipType } from '../contracts/relationship-type';
import {
   listRelationshipTypes,
   type RelationshipTypeRow,
} from '../repository/relationship-types';

/** Maps a relationship_types row to the RelationshipType the API returns */
export function toRelationshipType(row: RelationshipTypeRow): RelationshipType {
   return row;
}

/**
 * `GET /api/synergy/relationship-types`: the whole vocabulary, system rows
 * included. The table is small and the same for every user, so there is
 * no paging.
 */
export const listRelationshipTypesHandler: ApiHandler =
   async function listRelationshipTypesHandler({ tx }) {
      const rows = await listRelationshipTypes(tx);
      const body: RelationshipType[] = rows.map(toRelationshipType);
      return Response.json(body);
   };
```

In `packages/platform/synergy/src/server.ts` add the export:

```ts
export { listRelationshipTypesHandler } from './api/list-relationship-types';
```

`apps/app/src/app/api/synergy/relationship-types/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { listRelationshipTypesHandler } from '@sidekick/synergy/server';

/** Lists the relationship-type vocabulary (see listRelationshipTypesHandler) */
export const GET = withApiGuard(listRelationshipTypesHandler);
```

> **Gotchas:** a handler with no route segments is typed `ApiHandler<unknown>`, not `ApiHandler<never>`: Next calls every route with `{ params }`, and `never` fails `next build` (segment 4 fixed this). The file must be named exactly `route.ts`, and tests `*.test.ts`, or lint and Vitest skip them. The repo's TypeScript `lib` has no `toSorted`; use `.sort()` on a copy.

### Step 1.5 — tell the catalog test about the table

In `packages/foundation/core/tests/integration/catalog.test.ts`, add one entry to `TABLES`:

```ts
   relationship_types: 'hard delete',
```

> **What and why:** the catalog test checks every table's RLS and triggers against its delete model ([[D267]]). A hard-delete table needs RLS forced and no soft-delete triggers.

### Step 1.6 — the test

`packages/platform/synergy/tests/integration/relationship-types.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { listRelationshipTypesHandler } from '../../src/api/list-relationship-types';
import {
   relationshipTypeSchema,
   type RelationshipType,
} from '../../src/contracts/relationship-type';
import { relationshipTypes } from '../../src/db/schema/relationship-types';
import { signInAs } from '../helpers';

// Proves GET /api/synergy/relationship-types end to end: the real guard, handler
// and database, with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();

const user = randomUUID();

// The same guard options as apps/app's route file: none
const GET = withApiGuard(listRelationshipTypesHandler);

async function list(): Promise<RelationshipType[]> {
   const response = await GET(
      new Request('http://localhost/api/synergy/relationship-types'),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(200);
   return relationshipTypeSchema.array().parse(await response.json());
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${user}, 'user@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
});

describe('GET /api/synergy/relationship-types', () => {
   it('returns the 13 seeded types with their kinds, sorted by source key', async () => {
      signInAs(user);
      const types = await list();

      expect(types).toHaveLength(13);
      expect(types.map(({ sourceKey }) => sourceKey)).toEqual(
         types.map(({ sourceKey }) => sourceKey).sort(),
      );
      expect(types.filter(({ kind }) => kind === 'reference')).toHaveLength(7);
      expect(types.filter(({ kind }) => kind === 'association')).toHaveLength(
         6,
      );
      expect(types.find(({ sourceKey }) => sourceKey === 'violates')).toEqual({
         sourceKey: 'violates',
         targetKey: 'violated-by',
         kind: 'association',
         status: 'active',
         isSystem: false,
      });
   });

   it('marks untyped and superseded-by as the only system rows', async () => {
      signInAs(user);
      const system = (await list())
         .filter(({ isSystem }) => isSystem)
         .map(({ sourceKey }) => sourceKey);

      expect(system.sort()).toEqual(['superseded-by', 'untyped']);
   });
});

describe('relationship_types as app_runtime', () => {
   it.each([
      [
         'insert',
         (tx: Parameters<Parameters<typeof withRLS>[1]>[0]) =>
            tx.insert(relationshipTypes).values({
               sourceKey: 'made-up',
               targetKey: 'made-up-by',
               kind: 'reference',
            }),
      ],
      [
         'update',
         (tx: Parameters<Parameters<typeof withRLS>[1]>[0]) =>
            tx.update(relationshipTypes).set({ status: 'deprecated' }),
      ],
      [
         'delete',
         (tx: Parameters<Parameters<typeof withRLS>[1]>[0]) =>
            tx.delete(relationshipTypes),
      ],
   ])('cannot %s a row', async (_operation, write) => {
      await expect(withRLS(user, write)).rejects.toMatchObject({
         cause: expect.objectContaining({
            message: 'permission denied for table relationship_types',
         }),
      });
   });
});
```

### Verify segment 1

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
pnpm prettier:check
```

Expected: all pass. Integration counts: **core 37** (the catalog test adds two checks for the table), **synergy 44** (5 new: 13 sorted types, 2 system rows, `app_runtime` cannot insert, update or delete), notes 6, tasks 6. Always run `build`: `next build` catches route typing that `typecheck` misses.

Commit and push to `feat/synergy/links`.

---

## Segment 2 — the relationships table and its events

**Goal:** the `relationships` table for solo links, with RLS, triggers and indexes, and the outbox kinds its writes record.

Decisions (as recommended): the columns for lesson 8's lists and lesson 10's anchors come **later**, each with its writer (a column with no writer is a foundation with no use). The outbox kind `relationship.restored` comes in lesson 11.

### Step 2.1 — outbox kinds first

The `outbox.kind` CHECK is generated from `OUTBOX_EVENT_KINDS`, so add the kinds before you generate. In `packages/platform/synergy/src/db/schema/outbox.ts`, the list becomes:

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
   'relationship.created',
   'relationship.updated',
   'relationship.attached',
   'relationship.detached',
   'relationship.deleted',
] as const;
```

In `packages/platform/synergy/src/repository/outbox.ts`, the payload map and the helper interface (the typecheck fails until both exist for each kind):

```ts
/** The two entities a relationship joins, so a reader needn't look the relationship up */
interface RelationshipEnds {
   fromId: string;
   toId: string;
}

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
      fields: ('label' | 'type')[];
   };
   'relationship.attached': RelationshipEnds;
   'relationship.detached': RelationshipEnds;
   'relationship.deleted': RelationshipEnds;
}
```

> **How:** payloads never carry the label (user content). Every relationship event carries both ends, so a reader can filter by entity without reading `relationships`.

### Step 2.2 — the table

`packages/platform/synergy/src/db/schema/relationships.ts`:

```ts
import { sql } from 'drizzle-orm';
import {
   boolean,
   check,
   index,
   integer,
   pgTable,
   text,
   uuid,
} from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { createProvenanceChecks, provenance } from './columns';
import { entityIndex } from './entity-index';
import { createOwnRowsPolicy } from './policies';
import { relationshipTypes } from './relationship-types';

/**
 * One row per relationship between two entities. A relationship is polymorphic: both ends are
 * entity_index ids, whichever provider owns the entity. Only solo relationships
 * exist so far; lesson 8 adds lists and their members.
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
      // Widened to list and member in lesson 8.
      role: text('role').notNull().default('solo'),
      // Never changes after creation.
      fromId: uuid('from_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      toId: uuid('to_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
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
      toVersion: integer('to_version').notNull(),
      toRevision: integer('to_revision').notNull(),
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
      check('relationships_role_check', sql`${self.role} = 'solo'`),
      check(
         'relationships_snapshot_check',
         sql`${self.toVersion} > 0 AND ${self.toRevision} >= 0`,
      ),
      // A live relationship needs a reason to live: a mention of one of the two kinds.
      check(
         'relationships_live_check',
         sql`${self.deletedAt} IS NOT NULL OR ${self.attached} OR ${self.mentioned}`,
      ),
      ...createProvenanceChecks('relationships', self),
      createOwnRowsPolicy('relationships', self),
   ],
);
```

Export it from `packages/platform/synergy/src/db/schema/index.ts`:

```ts
export * from './relationships';
```

> **What and why:** `to_version` and `to_revision` are the snapshot: what the target looked like when the relationship was made, so lesson 7 can tell when the target moved on. They have no default; the repository writes the target's current counters. `attached` and `mentioned` are two independent flags: `attached` means the relationship is held outside the content (a field, a panel or the API); `mentioned` means the source's text mentions the target (set by saves, lesson 9). The live-row CHECK says a live row needs one of them. There is no unique index on `(from_id, to_id, type)`: the PRD allows the same pair twice with different labels.

### Step 2.3 — the migration and the hand-written part

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=relationships
```

Append to the **end** of the generated `0014_relationships.sql`:

```sql
-- Tombstones visible (D66), as for entity_index (0003): the policy above
-- compares only user_id, and these triggers hold the soft-delete rules for
-- every writer. FORCE makes the policy bind the table owner too.
ALTER TABLE relationships FORCE ROW LEVEL SECURITY;

-- Soft delete only: a DELETE is refused unless its transaction opts in with
-- SET LOCAL app.allow_hard_delete = 'true' (erasure). Core's shared function.
CREATE TRIGGER no_hard_delete_relationships
   BEFORE DELETE ON relationships
   FOR EACH ROW EXECUTE FUNCTION enforce_soft_delete();

-- A tombstone can be restored, but not otherwise updated. Synergy's own
-- function (0000), not core's block_update_on_deleted, which refuses restores.
CREATE TRIGGER no_update_deleted_relationships
   BEFORE UPDATE ON relationships
   FOR EACH ROW EXECUTE FUNCTION synergy_block_update_on_deleted();
```

```bash
pnpm db:migrate
```

> **What and why:** the policy compares only `user_id`, so the two triggers hold the soft-delete rules for every writer (D66, as `entity_index` in `0003`). `no_hard_delete_relationships` uses core's shared `enforce_soft_delete()`. `no_update_deleted_relationships` uses Synergy's own `synergy_block_update_on_deleted()` from `0000`, not core's version, which would refuse a restore.
>
> **Gotcha for lesson 11:** a tombstone written with `attached` and `mentioned` both false cannot be restored by the strict trigger, because clearing `deleted_at` alone leaves a live row with no reason to live, and `relationships_live_check` refuses it. This lesson's delete leaves the flags as they were, so a restore stays possible.

### Step 2.4 — the catalog test

In `packages/foundation/core/tests/integration/catalog.test.ts`, add to `TABLES`:

```ts
   relationships: 'tombstones visible',
```

### Verify segment 2

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
```

Expected: pass. Counts: **core 39** (the catalog test adds RLS-forced and delete-model checks for `relationships`), synergy 44, notes 6, tasks 6. The table's behaviour is proven through the routes in segments 4 to 6.

---

## Segment 3 — registration (server half) and relationship state

**Goal:** Synergy receives a map of linkable types as data, and decides a relationship's state from it, without importing a provider ([[D200]]).

Decision: state precedence is `unknown` (no registration for the target's provider and type), then `locked` (the caller lacks the type's entitlement), then `deleted`. A locked target must not reveal that it was deleted. A target with no index row is `unknown`.

### Step 3.1 — the registration types

`packages/platform/synergy/src/registration/linkable-type.ts`:

```ts
/**
 * The server half of a linkable type's registration (D200). The package that
 * provides the type writes one; the features registry collects them into a
 * map and hands it to Synergy as data, so Synergy never imports a provider.
 * `resolve` arrives in part 3b and `addAnchor` in lesson 10.
 */
export interface LinkableTypeServer {
   /** The registering package's key, as in `entity_index.provider`: 'sandbox-notes' */
   readonly provider: string;
   /** The entity type, as in `entity_index.type`: 'note' */
   readonly type: string;
   /** The feature key whose entitlement gates relationships to this type */
   readonly entitlement: string;
}

/** Every registered linkable type, keyed by `buildLinkableTypeKey` */
export type LinkableTypes = ReadonlyMap<string, LinkableTypeServer>;

/**
 * The key a registration is stored under: a type is scoped to its provider
 * (D200), so two providers may both register 'note'.
 */
export function buildLinkableTypeKey(provider: string, type: string): string {
   return `${provider}/${type}`;
}
```

> **What and why:** a provider hands Synergy a `LinkableTypeServer`: which provider and type it registers, and which feature key gates it. `resolve` arrives in phase 3b and `addAnchor` in lesson 10. The map is keyed by `provider/type`. It lives in `registration/`, not in `contracts/`: it is server-only and never crosses the API boundary.

### Step 3.2 — the state as a pure function

`packages/platform/synergy/src/contracts/relationship-state.ts`:

```ts
/**
 * What a relationship's target looks like to the caller, decided on the server before
 * any resolver runs: `live` (shown in full), `unknown` (no provider
 * registered the target's type; shown like locked), `locked` (the caller
 * lacks the type's entitlement) or `deleted`.
 */
export const RELATIONSHIP_STATES = [
   'live',
   'unknown',
   'locked',
   'deleted',
] as const;

/** A relationship's state. One of `RELATIONSHIP_STATES` values. */
export type RelationshipState = (typeof RELATIONSHIP_STATES)[number];
```

`packages/platform/synergy/src/api/relationship-state.ts`:

```ts
import type { RelationshipState } from '../contracts/relationship-state';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../registration/linkable-type';
import type { EntityIndexRow } from '../repository/entities';

/** What `decideRelationshipState` reads from the target's index row */
export interface RelationshipTarget extends Pick<
   EntityIndexRow,
   'provider' | 'type' | 'deletedAt'
> {}

/**
 * Decides a relationship's state from the target's index row, the registered types
 * and the caller's enabled features. Pure: no database, no provider.
 *
 * The order matters: `unknown`, then `locked`, then `deleted`. A caller who
 * lacks the entitlement must not learn whether the target was deleted, so a
 * locked target never reaches the deleted check.
 * @param target The target's index row, or undefined when it has none
 * @param linkableTypes The registry's map of linkable types
 * @param enabledFeatures The caller's enabled feature keys
 */
export function decideRelationshipState(
   target: RelationshipTarget | undefined,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipState {
   // No row at all. A deleted entity keeps its tombstone row, so this is not
   // a delete: only an erasure removes the row, and it removes the relationships too.
   // Without a provider and type there is nothing to show, so claim nothing.
   if (!target) {
      return 'unknown';
   }

   // find valid registration for target
   const registration = linkableTypes.get(
      buildLinkableTypeKey(target.provider, target.type),
   );

   // couldn't find valid registration from registry for given target
   if (!registration) {
      return 'unknown';
   }

   // feature is not enabled - not provisioned
   if (!enabledFeatures.includes(registration.entitlement)) {
      return 'locked';
   }

   return target.deletedAt ? 'deleted' : 'live';
}
```

`packages/platform/synergy/src/api/relationship-state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../registration/linkable-type';
import {
   decideRelationshipState,
   type RelationshipTarget,
} from './relationship-state';

const linkableTypes: LinkableTypes = new Map([
   [
      buildLinkableTypeKey('sandbox-notes', 'note'),
      {
         provider: 'sandbox-notes',
         type: 'note',
         entitlement: 'sandbox-notes',
      },
   ],
]);

const note: RelationshipTarget = {
   provider: 'sandbox-notes',
   type: 'note',
   deletedAt: null,
};

describe('decideRelationshipState', () => {
   it('is live for a registered, entitled, live target', () => {
      expect(
         decideRelationshipState(note, linkableTypes, ['sandbox-notes']),
      ).toBe('live');
   });

   it('is unknown when no provider registered the target type', () => {
      expect(
         decideRelationshipState(
            { ...note, provider: 'sandbox-tasks', type: 'task' },
            linkableTypes,
            ['sandbox-notes'],
         ),
      ).toBe('unknown');
   });

   it('is locked when the caller lacks the type entitlement', () => {
      expect(
         decideRelationshipState(note, linkableTypes, ['sandbox-tasks']),
      ).toBe('locked');
   });

   it('is deleted for a tombstoned target the caller may see', () => {
      expect(
         decideRelationshipState(
            { ...note, deletedAt: new Date() },
            linkableTypes,
            ['sandbox-notes'],
         ),
      ).toBe('deleted');
   });

   it('is unknown when the target has no index row', () => {
      expect(
         decideRelationshipState(undefined, linkableTypes, ['sandbox-notes']),
      ).toBe('unknown');
   });

   it('puts unknown before locked', () => {
      expect(
         decideRelationshipState(undefined, linkableTypes, ['sandbox-tasks']),
      ).toBe('unknown');
   });

   it('puts locked before deleted, so a locked caller never learns of a delete', () => {
      expect(
         decideRelationshipState(
            { ...note, deletedAt: new Date() },
            linkableTypes,
            ['sandbox-tasks'],
         ),
      ).toBe('locked');
   });
});
```

Export from `packages/platform/synergy/src/contracts/index.ts`:

```ts
export {
   RELATIONSHIP_STATES,
   type RelationshipState,
} from './relationship-state';
```

> **What and why:** the decision is a pure function of the target's index row, the registry map and the caller's enabled features, so one unit test per state and per precedence rule proves it. `RelationshipTarget` picks three fields from `EntityIndexRow`, so the row passes in as it is.

### Step 3.3 — each sandbox provider registers its type

In `packages/features/_sandbox/notes/src/server.ts` (notes), add:

```ts
/**
 * The linkable types this package registers with Synergy (D200). The features
 * registry collects them into the map Synergy receives.
 */
export const LINKABLE_TYPES: ReadonlyArray<LinkableTypeServer> = [
   {
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.NOTE,
      entitlement: FEATURE_KEY,
   },
];
```

In `packages/features/_sandbox/tasks/src/server.ts` (tasks), add:

```ts
/**
 * The linkable types this package registers with Synergy (D200). The features
 * registry collects them into the map Synergy receives.
 */
export const LINKABLE_TYPES: ReadonlyArray<LinkableTypeServer> = [
   {
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.TASK,
      entitlement: FEATURE_KEY,
   },
];
```

Add the `LinkableTypeServer` type import from `@sidekick/synergy` in each (your editor offers it).

### Step 3.4 — the registry builds the map

Core exports the entitlements reader. In `packages/foundation/core/package.json`, the `exports` get one more line:

```diff
@@ -16,5 +16,6 @@
       "./db/columns": "./src/db/columns.ts",
       "./db/schema": "./src/db/schema/index.ts",
-      "./http": "./src/http/status.ts"
+      "./http": "./src/http/status.ts",
+      "./features": "./src/features/entitlements.ts"
    },
    "scripts": {
```

`packages/foundation/core/src/features/entitlements.ts` already exports `getEnabledFeatures`; this makes it importable as `@sidekick/core/features`.

Now the registry. `packages/features-registry/src/server.ts`:

```ts
import 'server-only';

import { LINKABLE_TYPES as SANDBOX_NOTES } from '@sidekick/sandbox-notes/server';
import { LINKABLE_TYPES as SANDBOX_TASKS } from '@sidekick/sandbox-tasks/server';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

/**
 * Collects registrations into the map Synergy receives (D200). Throws on two
 * registrations for the same provider and type: the second would silently
 * replace the first.
 * @param registrations Every package's linkable types
 */
export function buildLinkableTypes(
   registrations: ReadonlyArray<LinkableTypeServer>,
): LinkableTypes {
   const map = new Map<string, LinkableTypeServer>();

   for (const reg of registrations) {
      const key = buildLinkableTypeKey(reg.provider, reg.type);
      if (map.has(key)) {
         throw new Error(`Duplicate linkable type: ${key}`);
      }
      map.set(key, reg);
   }

   return map;
}

/** Every linkable type in the system, for Synergy's handlers */
export const LINKABLE_TYPES: LinkableTypes = buildLinkableTypes([
   ...SANDBOX_NOTES,
   ...SANDBOX_TASKS,
]);
```

The registry's package changes (a server-only module needs a test setup):

```diff
@@ -6,5 +6,6 @@
    "type": "module",
    "exports": {
-      ".": "./src/index.ts"
+      ".": "./src/index.ts",
+      "./server": "./src/server.ts"
    },
    "scripts": {
@@ -16,7 +17,10 @@
    "dependencies": {
       "@sidekick/sandbox-notes": "workspace:*",
-      "@sidekick/sandbox-tasks": "workspace:*"
+      "@sidekick/sandbox-tasks": "workspace:*",
+      "@sidekick/synergy": "workspace:*",
+      "server-only": "^0.0.1"
    },
    "devDependencies": {
+      "@types/node": "^24.19.2",
       "vitest": "^5.1.2"
    }
```

```diff
@@ -3,6 +3,6 @@
    "compilerOptions": {
       "outDir": "dist",
-      "rootDir": "src"
+      "types": ["node"]
    },
-   "include": ["src"]
+   "include": ["src", "tests", "vitest.config.ts"]
 }
```

`packages/features-registry/vitest.config.ts`:

```ts
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
   resolve: {
      alias: {
         'server-only': fileURLToPath(
            new URL('./tests/stubs/server-only.ts', import.meta.url),
         ),
      },
   },
});
```

`packages/features-registry/tests/stubs/server-only.ts`:

```ts
// Test-only stand-in for the `server-only` package. The real package throws
// unless it's resolved with Next.js's "react-server" condition, which a test
// runner doesn't use. vitest.config.ts points `server-only` here instead.
export {};
```

`packages/features-registry/src/server.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { buildLinkableTypeKey } from '@sidekick/synergy/server';

import { ALL_FEATURES } from './index';
import { buildLinkableTypes, LINKABLE_TYPES } from './server';

describe('LINKABLE_TYPES', () => {
   it('has one entry per sandbox type', () => {
      expect([...LINKABLE_TYPES.keys()].sort()).toEqual(
         [
            buildLinkableTypeKey('sandbox-notes', 'note'),
            buildLinkableTypeKey('sandbox-tasks', 'task'),
         ].sort(),
      );
   });

   it('gates each type by a feature that exists', () => {
      const featureKeys = ALL_FEATURES.map((feature) => feature.key);
      for (const registration of LINKABLE_TYPES.values()) {
         expect(featureKeys).toContain(registration.entitlement);
      }
   });
});

describe('buildLinkableTypes', () => {
   it('throws on a duplicate provider and type', () => {
      const registration = {
         provider: 'sandbox-notes',
         type: 'note',
         entitlement: 'sandbox-notes',
      };
      expect(() => buildLinkableTypes([registration, registration])).toThrow(
         'Duplicate linkable type: sandbox-notes/note',
      );
   });
});
```

Then:

```bash
pnpm install --prefer-offline
```

> **How:** `buildLinkableTypes` throws on a duplicate key, so two features cannot claim one type. `server-only` makes the module throw if a client bundle imports it; the Vitest alias to a stub lets the unit test import it. `pnpm install --offline` fails on an unrelated Astro package, so use `--prefer-offline`.

### Verify segment 3

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm lint --force
pnpm prettier:check
```

Expected: pass. The database did not change, so integration counts stay (core 39, synergy 44, notes 6, tasks 6). Unit tests: synergy 24 (7 new in `relationship-state.test.ts`), features-registry 6 (3 new). The boundaries lint rule accepts every new import: Synergy imports no provider, the registry imports the sandboxes.

---

## Segment 4 — the cycle check and creating relationships

**Goal:** `POST /api/synergy/relationships` creates an attached relationship, refuses a reference that would close a loop, and is safe to retry.

Decisions:

1. **Idempotency.** An optional `Idempotency-Key` header. The table `idempotency_keys` stores `user_id`, `key`, request hash, response status and body; the primary key is `(user_id, key)`. The same key and body replays the stored response; the same key with another body answers 422.
2. **Statuses.** `cycle` 409, `locked` 403, `deprecated_vocabulary` 422, `idempotency_key_reused` 422, `invalid_idempotency_key` 400.
3. **The hash** is the SHA-256 of `JSON.stringify(parsed.data)`, so whitespace and key order in the client's JSON do not change it.
4. **Only 201 responses are stored.** The guard rolls back every error response ([[D268]]), so a stored key would not survive one anyway.
5. **The flags.** A create sets `attached = true`, `mentioned = false`. A relationship starts as the author's choice outside the text; `mentioned` is set by saves (lesson 9).
6. **No `relationship.mentioned` or `.omitted` events**: nothing writes `mentioned` before lesson 9.

### Step 4.1 — the cycle check (Pratik writes this)

Why a cycle matters: lesson 7 follows "who relies on me" backwards from a changed entity. A loop of references would make an entity both above and below another, and deleting either would stay blocked forever. Only `reference` relationships are walked; associations may cycle.

A **recursive CTE** is a query that refers to itself: a start set, then a step that adds rows from the previous result until nothing new appears. The `CYCLE` clause marks a row that revisits a node, so the walk stops on an existing loop.

`packages/platform/synergy/src/repository/cycle-check.ts`:

```ts
import { sql } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

/** The two ends of a reference about to be created or retyped */
export interface ReferenceEnds {
   /** The entity the reference starts at */
   fromId: string;
   /** The entity the reference points to */
   toId: string;
}

/**
 * True when the new reference would close a loop: a path of live references
 * already leads from its target back to its source. Associations are never
 * walked, so they may cycle.
 */
export async function wouldCloseCycle(
   tx: RlsTx,
   ends: ReferenceEnds,
): Promise<boolean> {
   const { fromId, toId } = ends;

   // The walk starts from the edges leaving the target, so it can't see that
   // an entity linked to itself is already a loop
   if (fromId === toId) {
      return true;
   }

   const [firstRow] = await tx.execute<{ forms_cycle: boolean }>(sql`
        WITH RECURSIVE relationship_cycle_traversal AS 
        (
                SELECT 
                    relationships.from_id, 
                    relationships.to_id
                FROM  
                    relationships
                JOIN 
                    relationship_types ON relationship_types.source_key = relationships.type
                WHERE 
                    relationships.from_id = ${toId}::uuid AND 
                    relationships.deleted_at IS NULL AND 
                    relationship_types.kind = 'reference'

            UNION ALL

                SELECT 
                    r2.from_id, 
                    r2.to_id
                FROM 
                    relationships r2 
                JOIN 
                    relationship_types t ON t.source_key = r2.type
                JOIN 
                    relationship_cycle_traversal r1 ON r2.from_id = r1.to_id
                WHERE 
                    r2.deleted_at IS NULL AND 
                    t.kind = 'reference'
        ) CYCLE from_id SET is_cycle USING path

        SELECT EXISTS (
            SELECT 1
            FROM relationship_cycle_traversal
            WHERE to_id = ${fromId}::uuid
        ) AS forms_cycle;
    `);

   return firstRow?.forms_cycle ?? false;
}
```

> **What and why:** the question is "does a path of live references already lead from the new relationship's target back to its source?" If it does, the new edge closes a loop. An entity linked to itself returns `true` before the query runs. The walk joins `relationship_types` and keeps `kind = 'reference'`, so different reference types still form one cycle (`explained-by` one way, `exception-to` back). Pratik's first version had four faults, found by running it against a planted graph: `deletedAt` for `deleted_at`, `firstRow[0]` instead of `firstRow?.forms_cycle` (always false), no join to the types (associations walked), and no self rule.

### Step 4.2 — the idempotency table

`packages/platform/synergy/src/db/schema/idempotency-keys.ts`:

```ts
import {
   integer,
   jsonb,
   pgTable,
   primaryKey,
   text,
   uuid,
} from 'drizzle-orm/pg-core';

import { toUtcTimestamp } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { createOwnRowsPolicy } from './policies';

/**
 * One row per create that came with an Idempotency-Key: what the client sent
 * (as a hash) and what we answered, so a retry gets the same answer instead of
 * a second create. Only successful responses are stored; an error response
 * rolls its transaction back (D268), and a retry should run again.
 *
 * Delete model: hard delete. Non-syncable: no device reads it, and a pruning
 * job will delete old keys (it arrives with the first pruning job).
 */
export const idempotencyKeys = pgTable(
   'idempotency_keys',
   {
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      // The client's Idempotency-Key header, scoped to the user.
      key: text('key').notNull(),
      // SHA-256 of the parsed request body: the same key with another body is
      // a mistake, not a retry.
      requestHash: text('request_hash').notNull(),
      responseStatus: integer('response_status').notNull(),
      responseBody: jsonb('response_body').notNull(),
      createdAt: toUtcTimestamp('created_at').notNull().defaultNow(),
   },
   (self) => [
      primaryKey({ columns: [self.userId, self.key] }),
      createOwnRowsPolicy('idempotency_keys', self),
   ],
);
```

Export it from `packages/platform/synergy/src/db/schema/index.ts`:

```ts
export * from './idempotency-keys';
```

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=idempotency_keys
```

Append to the **end** of the generated `0015_idempotency_keys.sql`:

```sql
-- Hard delete, non-syncable (as the outbox, 0009): no soft-delete triggers, so
-- a pruning job can delete old keys. FORCE makes the policy bind the table
-- owner too (see 0003).
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
```

```bash
pnpm db:migrate
```

In `packages/foundation/core/tests/integration/catalog.test.ts`, add to `TABLES`:

```ts
   idempotency_keys: 'hard delete',
```

> **What and why:** the table is hard-delete and not syncable (like the outbox), with no soft-delete triggers, so a pruning job can delete old keys. It has no `updated_at` and no provenance: it is written once and holds no user content. Pruning waits for the first pruning job.

### Step 4.3 — the idempotency repository

`packages/platform/synergy/src/repository/idempotency.ts`:

```ts
import { eq } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { idempotencyKeys } from '../db/schema/idempotency-keys';
import { currentUserId } from './actor';

export interface StoredResponse {
   /** Hash of the request body that came with the key */
   requestHash: string;
   status: number;
   body: unknown;
}

/**
 * The response stored for this user's key, or undefined when the key is new.
 * RLS already limits the read to the caller's rows; the user_id in the
 * primary key is why two users can use the same key.
 */
export async function findStoredResponse(
   tx: RlsTx,
   key: string,
): Promise<StoredResponse | undefined> {
   const [result] = await tx
      .select({
         requestHash: idempotencyKeys.requestHash,
         status: idempotencyKeys.responseStatus,
         body: idempotencyKeys.responseBody,
      })
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, key))
      .limit(1);

   return result;
}

/**
 * Stores the response for this user's key, in the same transaction as the
 * create it answers: the relationship and its key commit or roll back together.
 */
export const saveStoredResponse = withUserLock(
   async function saveStoredResponse(
      tx,
      key: string,
      response: StoredResponse,
   ): Promise<void> {
      await tx.insert(idempotencyKeys).values({
         userId: currentUserId,
         key,
         requestHash: response.requestHash,
         responseStatus: response.status,
         responseBody: response.body,
      });
   },
);
```

### Step 4.4 — error codes and the contract

`packages/platform/synergy/src/contracts/errors.ts`:

```ts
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
};
```

> `ID_IN_USE` is segment 7's. Type it now so the file stays whole.

`packages/platform/synergy/src/contracts/relationship.ts` holds the request and response shapes. Write these now (the update and list shapes come in segments 5 and 6):

```ts
/** The longest label a relationship may carry: free text, but not a document */
export const RELATIONSHIP_LABEL_MAX_LENGTH = 500;

/** The body of `POST /api/synergy/relationships` */
export const createRelationshipRequestSchema = z.object({
   // Client-generated, so a retry names the same relationship
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relationship type's source key. Left out, the relationship is 'untyped'.
   type: z.string().min(1).optional(),
   label: z.string().min(1).max(RELATIONSHIP_LABEL_MAX_LENGTH).optional(),
});

/** The body of `POST /api/synergy/relationships` */
export interface CreateRelationshipRequest extends z.infer<
   typeof createRelationshipRequestSchema
> {}

/**
 * A relationship as Synergy's API returns it: its fields, never its owner or
 * provenance. Timestamps are ISO 8601 strings.
 */
export const relationshipSchema = z.object({
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relationship type's source key: 'untyped', 'violates'
   type: z.string(),
   label: z.string().optional(),
   // The target's version and revision when the relationship was made or last
   // confirmed
   toVersion: z.int(),
   toRevision: z.int(),
   attached: z.boolean(),
   mentioned: z.boolean(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});

/** A relationship as Synergy's API returns it */
export interface Relationship extends z.infer<typeof relationshipSchema> {}
```

Export from `packages/platform/synergy/src/contracts/index.ts`:

```ts
export {
   RELATIONSHIP_LABEL_MAX_LENGTH,
   createRelationshipRequestSchema,
   type CreateRelationshipRequest,
   relationshipSchema,
   type Relationship,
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

### Step 4.5 — the repository: `createRelationship`

In `packages/platform/synergy/src/repository/relationships.ts`, write these (the file grows in segments 5 and 6):

```ts
/** A row of relationships, exactly as Drizzle returns it */
export interface RelationshipRow extends InferSelectModel<
   typeof relationships
> {}

/**
 * Reads one end of a relationship and checks the caller may link it. Throws
 * SynergyError `locked` when the caller lacks the end's entitlement, and
 * `not_found` for an end that is missing, someone else's, deleted or of a
 * type nobody registered.
 */
async function requireLiveEnd(
   tx: RlsTx,
   id: string,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   const entity = await getEntity(tx, id, { includeDeleted: true });
   const relationshipState = decideRelationshipState(
      entity,
      linkableTypes,
      enabledFeatures,
   );

   if (relationshipState === 'locked') {
      throw new SynergyError(SYNERGY_ERROR_CODE.LOCKED);
   }

   if (relationshipState !== 'live' || !entity) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return entity;
}

async function requireLiveEnds(
   tx: RlsTx,
   fromId: string,
   toId: string,
   types: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
) {
   const source = await requireLiveEnd(tx, fromId, types, enabledFeatures);
   const target = await requireLiveEnd(tx, toId, types, enabledFeatures);

   return {
      source,
      target,
   };
}

/**
 * Reads a relationship type a relationship may use. Throws SynergyError `not_found` for a
 * key that is not in the vocabulary and `deprecated_vocabulary` for one that
 * is deprecated.
 */
async function requireActiveRelationshipType(
   tx: RlsTx,
   sourceKey: string,
): Promise<RelationshipTypeRow> {
   const relationshipType = await getRelationshipType(tx, sourceKey);

   if (!relationshipType) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (relationshipType.status === 'deprecated') {
      throw new SynergyError(SYNERGY_ERROR_CODE.DEPRECATED_VOCABULARY);
   }

   return relationshipType;
}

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
   /** Who is creating the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Creates a relationship, held outside the text (`attached`). Under the user lock it
 * checks, in this order: both ends are live and the caller may link them,
 * the type exists and is active, and a reference does not close a loop. It
 * then snapshots the target's version and revision and records the event.
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`
 * or `id_in_use` (the id is taken, by any relationship of any user): the
 * handler decides beforehand whether a repeated create is a replay.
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
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      const { target } = await requireLiveEnds(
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
            fromId: createdRow.fromId,
            toId: createdRow.toId,
            type: createdRow.type,
         },
      });

      return createdRow;
   },
);
```

> **What and why:** all rules live here, under `withUserLock`, in this order: type exists and is active (the vocabulary is global, so nothing private leaks); both ends are live and unlocked; the cycle query, only for a reference type; the insert with `attached = true` and the target's version and revision; the event. `locked` on either end answers 403. A missing, foreign, deleted or `unknown` end answers `not_found`. An unknown type key answers `not_found`; `deprecated_vocabulary` is only for a deprecated type. The cycle query runs only for a reference: an association's answer would be thrown away, and the `&&` order keeps the recursive walk from running.
>
> **The two bugs caught in review:** `tx.user.id` instead of `currentUserId`, and an import of Synergy's own `server.ts` from inside `repository/` (a cycle once `server.ts` exports `createCreateRelationshipHandler`). Inside a package, import the file that defines the thing ([[D275]]).

### Step 4.6 — the handler

`packages/platform/synergy/src/api/relationship.ts` (the list mapper comes in segment 6):

```ts
/** Maps a relationships row to the Relationship the API returns */
export function toRelationship(row: RelationshipRow): Relationship {
   return {
      id: row.id,
      fromId: row.fromId,
      toId: row.toId,
      type: row.type,
      label: row.label ?? undefined,
      toVersion: row.toVersion,
      toRevision: row.toRevision,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}
```

`packages/platform/synergy/src/api/idempotency.ts`:

```ts
import { createHash } from 'node:crypto';

import { createErrorResponse } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';

/** The header a client sends to make a create safe to retry */
const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Longest key we store: a UUID is 36 characters, so this is generous */
const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

export interface IdempotencyKeyResultOK {
   ok: true;
   /** The client's key, or undefined when the request has none */
   key: string | undefined;
}

export interface IdempotencyKeyResultNotOK {
   ok: false;
   /** The 400 to send back */
   response: Response;
}

/** The outcome of reading a request's Idempotency-Key header */
export type IdempotencyKeyResult =
   IdempotencyKeyResultOK | IdempotencyKeyResultNotOK;

/**
 * Reads the optional Idempotency-Key header. A request with no header has no
 * key and is not stored; an empty or oversized one is refused.
 */
export function readIdempotencyKey(req: Request): IdempotencyKeyResult {
   const key = req.headers.get(IDEMPOTENCY_KEY_HEADER);
   if (key === null) {
      return { ok: true, key: undefined };
   }

   if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return {
         ok: false,
         response: createErrorResponse(
            SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY,
            HTTP_STATUS.BAD_REQUEST,
         ),
      };
   }

   return { ok: true, key };
}

/**
 * The hash a stored key is compared with: SHA-256 of the parsed request, so
 * whitespace and key order in the client's JSON don't change it.
 */
export function hashRequest(data: unknown): string {
   return createHash('sha256').update(JSON.stringify(data)).digest('base64url');
}
```

`packages/platform/synergy/src/api/create-relationship.ts` (final form; segment 7 explains the `createOrReplay` part):

```ts
import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { createRelationshipRequestSchema } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { SynergyError } from '../repository/errors';
import {
   findStoredResponse,
   saveStoredResponse,
} from '../repository/idempotency';
import {
   createRelationship,
   getRelationship,
} from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { hashRequest, readIdempotencyKey } from './idempotency';
import { toRelationship } from './relationship';

/** The type a relationship has when the client names none: the system's 'untyped' */
const DEFAULT_RELATIONSHIP_TYPE = 'untyped';

/**
 * `POST /api/synergy/relationships`: creates a relationship held outside the text and answers
 * 201 with it. The route gives it the registry's map of linkable types.
 *
 * With an `Idempotency-Key` header, a retry of the same request replays the
 * stored 201, and the same key with another body answers 422. Only a 201 is
 * stored: an error response rolls the transaction back (D268), key included.
 *
 * Repeat-safe by id too (D272): a repeated id whose relationship is still what
 * this request would create answers 201 with it and writes nothing; any other
 * repeated id answers 409 `id_in_use`.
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
      const { id, fromId, toId, label } = parsedReq.data;
      const type = parsedReq.data.type ?? DEFAULT_RELATIONSHIP_TYPE;

      try {
         const result = await createOrReplay({
            find: () => getRelationship(tx, id),
            // A create makes a live, attached relationship, so the stored one
            // must still be exactly that to count as this request's result
            matches: (existing) =>
               existing.deletedAt === null &&
               existing.attached &&
               existing.fromId === fromId &&
               existing.toId === toId &&
               existing.type === type &&
               existing.label === (label ?? null),
            create: async () =>
               createRelationship(tx, {
                  id,
                  fromId,
                  toId,
                  type,
                  label,
                  actor: identifyActor(caller),
                  linkableTypes,
                  enabledFeatures: await readEnabledFeatures(),
               }),
         });

         if (!result.ok) {
            return createSynergyErrorResponse(
               new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
            );
         }

         const relationship = toRelationship(result.row);

         if (idempotencyKey) {
            await saveStoredResponse(tx, idempotencyKey, {
               requestHash,
               status: HTTP_STATUS.CREATED,
               body: relationship,
            });
         }

         return Response.json(relationship, { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

Export from `packages/platform/synergy/src/server.ts`:

```ts
export { createCreateRelationshipHandler } from './api/create-relationship';
```

> **How:** `createCreateRelationshipHandler(linkableTypes)` returns the route handler, because the app passes in the registry's map. (D273: a `create*` function builds a value.) The handler reads the key, replays a stored response, or runs `createRelationship`, stores the 201 and answers.

### Step 4.7 — the route

`apps/app/package.json` needs the registry:

```diff
@@ -18,4 +18,5 @@
       "@sidekick/copy": "workspace:*",
       "@sidekick/core": "workspace:*",
+      "@sidekick/features-registry": "workspace:*",
       "@sidekick/sandbox-notes": "workspace:*",
       "@sidekick/sandbox-tasks": "workspace:*",
```

```bash
pnpm install --prefer-offline
```

`apps/app/src/app/api/synergy/relationships/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createCreateRelationshipHandler } from '@sidekick/synergy/server';

export const POST = withApiGuard(
   createCreateRelationshipHandler(LINKABLE_TYPES),
   {
      lockUser: true,
   },
);
```

> **Gotcha:** the route is `apps/app/src/app/api/synergy/relationships/route.ts`. Pratik first put it in `api/links` and imported `LINKABLE_TYPES` from one sandbox package (an array) instead of the registry (the map).

### Step 4.8 — the test

`packages/platform/synergy/tests/integration/create-relationship.test.ts`. This is the file as merged, up to its thirteenth case. Segment 7 adds six more cases at the end (step 7.5), so close the `describe` with `});` for now:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { relationshipSchema } from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves POST /api/synergy/relationships end to end: the real guard, handler and
// database, with only the Supabase session faked (see signInAs).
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
const noTasks = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route file
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});

interface RelationshipBody {
   id?: string;
   fromId: string;
   toId: string;
   type?: string;
   label?: string;
}

function create(body: RelationshipBody, key?: string) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         headers: key === undefined ? {} : { 'Idempotency-Key': key },
         body: JSON.stringify({ id: randomUUID(), ...body }),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function newEntity(
   user: string,
   provider = NOTES,
   type = 'note',
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function relationshipRows(id: string) {
   return testAdminDb`SELECT * FROM relationships WHERE id = ${id}`;
}

async function relationshipEvents(id: string) {
   return testAdminDb`SELECT kind, payload FROM outbox WHERE subject_id = ${id}`;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${noTasks}, 'no-tasks@example.com'),
         (${stranger}, 'stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${noTasks}, ${NOTES}),
         (${noTasks}, ${TASKS}),
         (${stranger}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('POST /api/synergy/relationships', () => {
   it('links a note to a task with a label and a type, snapshotting the target', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = randomUUID();

      const response = await create({
         id,
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
      });

      expect(response.status).toBe(201);
      const relationship = relationshipSchema.parse(await response.json());
      expect(relationship).toMatchObject({
         id,
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
         toVersion: 1,
         toRevision: 0,
         attached: true,
         mentioned: false,
      });
      expect(await relationshipEvents(id)).toEqual([
         {
            kind: 'relationship.created',
            payload: { fromId: note, toId: task, type: 'violates' },
         },
      ]);
   });

   it('makes an untyped relationship when the request names no type', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');

      const response = await create({ fromId: note, toId: task });

      expect(response.status).toBe(201);
      expect(relationshipSchema.parse(await response.json())).toMatchObject({
         type: 'untyped',
      });
   });

   it('replays the stored relationship when a key is retried, writing one row and one event', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      const key = randomUUID();

      const first = await create(body, key);
      const retry = await create(body, key);

      expect(first.status).toBe(201);
      expect(retry.status).toBe(201);
      expect(await retry.json()).toEqual(await first.json());
      expect(await relationshipRows(body.id)).toHaveLength(1);
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('refuses a key reused with another body, and writes nothing for it', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const key = randomUUID();
      await create({ fromId: note, toId: task }, key);
      const other = randomUUID();

      const response = await create(
         { id: other, fromId: note, toId: task, label: 'Different' },
         key,
      );

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
         code: 'idempotency_key_reused',
      });
      expect(await relationshipRows(other)).toHaveLength(0);
   });

   it('refuses an empty or oversized key', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');

      const empty = await create({ fromId: note, toId: task }, '');
      const oversized = await create(
         { fromId: note, toId: task },
         'k'.repeat(256),
      );

      expect(empty.status).toBe(400);
      expect(oversized.status).toBe(400);
   });

   it('refuses a reference that would close a loop, whatever the two types', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      expect(
         (await create({ fromId: note, toId: task, type: 'explained-by' }))
            .status,
      ).toBe(201);

      const back = await create({
         fromId: task,
         toId: note,
         type: 'exception-to',
      });

      expect(back.status).toBe(409);
      expect(await back.json()).toEqual({ code: 'cycle' });
   });

   it('allows an association back along a reference, and a loop of associations', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      await create({ fromId: note, toId: task, type: 'explained-by' });

      const back = await create({
         fromId: task,
         toId: note,
         type: 'related-to',
      });
      const again = await create({
         fromId: note,
         toId: task,
         type: 'related-to',
      });

      expect(back.status).toBe(201);
      expect(again.status).toBe(201);
   });

   it('refuses a reference from an entity to itself', async () => {
      signInAs(owner);
      const note = await newEntity(owner);

      const response = await create({
         fromId: note,
         toId: note,
         type: 'cites',
      });

      expect(response.status).toBe(409);
   });

   it('refuses a deprecated type', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      // postgres bypasses RLS and the grants: the only way to change vocabulary
      await testAdminDb`UPDATE relationship_types SET status = 'deprecated' WHERE source_key = 'inspired-by'`;

      try {
         const response = await create({
            fromId: note,
            toId: task,
            type: 'inspired-by',
         });

         expect(response.status).toBe(422);
         expect(await response.json()).toEqual({
            code: 'deprecated_vocabulary',
         });
      } finally {
         await testAdminDb`UPDATE relationship_types SET status = 'active' WHERE source_key = 'inspired-by'`;
      }
   });

   it('answers not_found for a type that does not exist', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');

      const response = await create({
         fromId: note,
         toId: task,
         type: 'no-such-type',
      });

      expect(response.status).toBe(404);
   });

   it('answers locked when the caller lacks the target type’s entitlement', async () => {
      signInAs(noTasks);
      const note = await newEntity(noTasks);
      const task = await newEntity(noTasks, TASKS, 'task');
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${noTasks} AND feature_key = ${TASKS}`;

      const toLocked = await create({ fromId: note, toId: task });
      const fromLocked = await create({ fromId: task, toId: note });

      expect(toLocked.status).toBe(403);
      expect(await toLocked.json()).toEqual({ code: 'locked' });
      expect(fromLocked.status).toBe(403);
   });

   it('answers not_found for another user’s entity, a missing one and a deleted one', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const foreign = await newEntity(stranger);
      const deleted = await newEntity(owner);
      await testAdminDb`
         UPDATE entity_index SET deleted_at = now() WHERE id = ${deleted}
      `;

      const responses = await Promise.all([
         create({ fromId: note, toId: foreign }),
         create({ fromId: foreign, toId: note }),
         create({ fromId: note, toId: randomUUID() }),
         create({ fromId: note, toId: deleted }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([
         404, 404, 404, 404,
      ]);
   });

   it('answers 400 for a body that is not valid', async () => {
      signInAs(owner);

      const response = await create({
         fromId: 'not-a-uuid',
         toId: randomUUID(),
      });

      expect(response.status).toBe(400);
   });
```

```ts
});
```

### Step 4.9 — the rename `cited` to `attached` (history)

Pratik first named the flag `cited`. It clashed with the relationship type `cites`, so it became `attached` before segment 4 ended. You write `attached` from the start (the schema above already does). The SQL he ran is in [History: the two renames](#history-the-two-renames).

### Verify segment 4

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
pnpm prettier:check
```

Expected at the end of segment 4: **core 41** (two checks for `idempotency_keys`), **synergy 57** (13 create cases), notes 6, tasks 6. (Pratik's version had a 14th case, a repeated id without a key that answered 500, so his count was 58. Segment 7 replaces it.) The 13 cases: relationship with label, type and snapshot; untyped default; key replay (one row, one event); key reused with another body is 422; empty or oversized key is 400; a reference cycle across two types is 409; an association back along a reference, and an association loop, are created; a self reference is 409; a deprecated type is 422 (set through the admin client, restored in `finally`); an unknown type is 404; `locked` on either end is 403; another user's, missing and deleted entities are 404; and an invalid body is 400.

---

## Segment 5 — changing and deleting relationships

**Goal:** a relationship's label, type and `attached` change in place; a retype is checked like a create; a delete leaves a tombstone.

Decisions (record them as [[D272]], [[D276]], [[D279]] and [[D281]]):

1. **Removal rule.** A write that adds or changes a relationship needs both ends live and unlocked; a write that only removes (`DELETE`, `PATCH` with only `attached: false`) needs no entitlement and reads no end. Reads stay open and report `locked`.
2. **PATCH states the end state.** `label: null` clears; a field left out stays. A repeat that changes nothing writes nothing. PATCH on a tombstone is `not_found`. A repeated DELETE of your own tombstone answers 200 with no event. A delete leaves `attached` and `mentioned` as they were. Only association to reference moves the snapshot. A detach that leaves neither flag tombstones the relationship in the same `UPDATE` (events `detached`, then `deleted`). A non-UUID path id answers 404.
3. **Decide in a pure function, act in a thin shell.** `createRelationshipUpdatePlan` decides; `updateRelationship` reads, checks, writes and records. Rules are data (`filter` and `map`); no `let`, no `push`, no FP library; a generic helper only by the rule of three.
4. **Never cache authorization across requests.** An entitlement is one cheap query inside the open transaction.

### Step 5.1 — the pure update plan

`packages/platform/synergy/src/contracts/relationship.ts` gets the update request:

```ts
/**
 * The body of `PATCH /api/synergy/relationships/:id`: the end state of the fields the
 * client wants to change (D272), never a step. A field left out stays as it
 * is. `label: null` clears the label. `fromId` and `toId` can't change.
 */
export const updateRelationshipRequestSchema = z
   .object({
      label: z.string().min(1).max(RELATIONSHIP_LABEL_MAX_LENGTH).nullable(),
      // A relationship type's source key
      type: z.string().min(1),
      attached: z.boolean(),
   })
   .partial()
   // No message: the issue's key is `common.validation.custom` (D252)
   .refine((body) => Object.keys(body).length > 0);

/** The body of `PATCH /api/synergy/relationships/:id` */
export interface UpdateRelationshipRequest extends z.infer<
   typeof updateRelationshipRequestSchema
> {}
```

`packages/platform/synergy/src/repository/relationship-update-plan.ts`:

```ts
import type { UpdateRelationshipRequest } from '../contracts/relationship';
import type { Actor } from './actor';
import type { OutboxEvent } from './outbox';
import type { RelationshipRow } from './relationships';

const UPDATABLE_FIELDS = ['label', 'type'] as const;

/** A field whose change records `relationship.updated` */
type UpdatableField = (typeof UPDATABLE_FIELDS)[number];

/** What a PATCH will do to one relationship, decided from the row and the request alone */
export interface RelationshipUpdatePlan {
   /** The relationship's fields after the update */
   next: Pick<RelationshipRow, 'label' | 'type' | 'attached'>;
   /** Fields that truly changed from its original value in database
    * triggering `relationship.updated` outbox event */
   changedFields: UpdatableField[];
   /** `attached` really changes */
   attachedChanges: boolean;
   /** Nothing changes: write nothing, record nothing (D272) */
   changesNothing: boolean;
   /** The only change is a removal, which needs no entitlement */
   onlyRemoves: boolean;
   /** Relationship is soft-deleted (tombstoned) if update succeeds */
   becomesTombstone: boolean;
}

/** Decides what a PATCH does, with no database access */
export function createRelationshipUpdatePlan(
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
): RelationshipUpdatePlan {
   const next = {
      label: changes.label !== undefined ? changes.label : current.label,
      type: changes.type ?? current.type,
      attached: changes.attached ?? current.attached,
   };
   const changedFields = UPDATABLE_FIELDS.filter(
      (field) => next[field] !== current[field],
   );
   const attachedChanges = next.attached !== current.attached;

   return {
      next,
      changedFields,
      attachedChanges,
      changesNothing: changedFields.length === 0 && !attachedChanges,
      onlyRemoves: changedFields.length === 0 && !next.attached,
      becomesTombstone: attachedChanges && !next.attached && !current.mentioned,
   };
}

/** Who and what the events of one update are about */
export interface RelationshipEventSubject {
   /** The relationship's id */
   subjectId: string;
   /** Who made the change */
   actor: Actor;
   /** The two entities the relationship joins */
   ends: { fromId: string; toId: string };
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

`packages/platform/synergy/src/repository/relationship-update-plan.test.ts`:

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
```

> **What and why:** the plan takes the current row and the requested change and returns the next row, the changed fields, the flag changes and three verdicts: `changesNothing`, `onlyRemoves`, `becomesTombstone`. It touches no database, so six unit cases prove the rules. `createRelationshipUpdateEvents` returns the events as rules-as-data.

### Step 5.2 — record many events in order

In `packages/platform/synergy/src/repository/outbox.ts`, add `recordEvents` next to `recordEvent`. It records a list of events in order, so a detach that also tombstones writes `detached`, then `deleted`:

```ts
/**
 * Writes several events in order, in the caller's transaction. One at a
 * time, not in parallel: readers see them in the order they happened.
 */
export async function recordEvents(
   tx: RlsTx,
   events: ReadonlyArray<OutboxEvent>,
): Promise<void> {
   for (const event of events) {
      await recordEvent(tx, event);
   }
}
```

### Step 5.3 — the repository shell

In `packages/platform/synergy/src/repository/relationships.ts`, add:

```ts
/**
 * Reads one relationship by id, live or tombstone, or `undefined` if the user has
 * none with that id. Row-level security hides other users' relationships, so a
 * foreign id and a missing id look the same.
 */
export async function getRelationship(
   tx: RlsTx,
   id: string,
): Promise<RelationshipRow | undefined> {
   const [relationship] = await tx
      .select()
      .from(relationships)
      .where(eq(relationships.id, id));

   return relationship;
}

/**
 * Reads one live relationship. Throws SynergyError `not_found` for a relationship that is
 * missing, someone else's or a tombstone: a deleted relationship can't change until
 * lesson 11 restores it.
 */
async function requireLiveRelationship(
   tx: RlsTx,
   relationshipId: string,
): Promise<RelationshipRow> {
   const relationship = await getRelationship(tx, relationshipId);

   if (!relationship || relationship.deletedAt) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return relationship;
}

/** The target's counters a reference compares against (lesson 7) */
type SnapshotColumns = Pick<RelationshipRow, 'toVersion' | 'toRevision'>;

/** What requireAllowedChange confirmed about a change */
interface AllowedChange {
   /** The relationship's target, live and unlocked */
   target: EntityIndexRow;
   /** The new relationship type, when the type changes */
   newType: RelationshipTypeRow | undefined;
}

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
   const typeChanges = plan.changedFields.includes('type');
   const newType = typeChanges
      ? await requireActiveRelationshipType(tx, plan.next.type)
      : undefined;
   const { target } = await requireLiveEnds(
      tx,
      current.fromId,
      current.toId,
      linkableTypes,
      enabledFeatures,
   );

   const closesCycle =
      newType?.kind === 'reference' &&
      (await wouldCloseCycle(tx, {
         fromId: current.fromId,
         toId: current.toId,
      }));
   if (closesCycle) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return { target, newType };
}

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
   if (allowedChange?.newType?.kind !== 'reference') {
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

/**
 * The columns that turn a live relationship into a tombstone: when it was deleted,
 * and the batch it belongs to (a restore brings back one whole batch).
 */
function createTombstone() {
   return {
      deletedAt: sql`now()`,
      deletionBatchId: randomUUID(),
   };
}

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

/**
 * Changes a relationship's label, type or `attached` flag to the end state in
 * `changes` (D272). The plan decides what happens; this function only reads,
 * checks, writes and records:
 *
 * 1. A change that matches the row writes nothing.
 * 2. A change that only removes (`attached: false`) needs no entitlement.
 * 3. Any other change is checked by requireAllowedChange, and a relationship that
 *    becomes a reference may move its snapshot (readMovedSnapshot).
 * 4. A relationship left with neither `attached` nor `mentioned` becomes a tombstone.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, changes, actor, linkableTypes, enabledFeatures } =
         payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const plan = createRelationshipUpdatePlan(current, changes);

      if (plan.changesNothing) {
         return current;
      }

      const allowedChange = plan.onlyRemoves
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
            ends: { fromId: updated.fromId, toId: updated.toId },
         }),
      );

      return updated;
   },
);

/** What deleteRelationship needs to delete a relationship */
export interface DeleteRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** Who is deleting the relationship */
   actor: Actor;
}

/**
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as
 * they were, so lesson 11 can restore it as it was. Removing needs no
 * entitlement, so neither end is checked. A relationship that is already a tombstone
 * stays as it is and records nothing (D272).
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
         payload: { fromId: deleted.fromId, toId: deleted.toId },
      });

      return deleted;
   },
);
```

> **How:** `requireAllowedChange` applies decision 1: a removal returns early, an add or change checks the ends and the new type (active; reference runs the cycle check). `readMovedSnapshot` reads the target's current counters only for association to reference. A `require*` function only checks and throws; what the caller needs afterwards comes from a `read*` function.

### Step 5.4 — the handlers

`packages/platform/synergy/src/api/relationship.ts` gets the route params type:

```ts
/** The dynamic segments of `/api/synergy/relationships/[id]` */
export interface RelationshipRouteParams {
   id: string;
}
```

`packages/platform/synergy/src/api/update-relationship.ts`:

```ts
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { updateRelationshipRequestSchema } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { updateRelationship } from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { toRelationship, type RelationshipRouteParams } from './relationship';

/**
 * `PATCH /api/synergy/relationships/:id` with the end state of `label`, `type` or
 * `attached` (D272): answers 200 with the relationship after the change. A repeat
 * that changes nothing answers the same relationship and writes nothing. Another
 * user's id, a deleted relationship and an id that never existed all answer 404.
 * The route gives it the registry's map of linkable types.
 */
export function createUpdateRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleUpdateRelationship({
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

      const parsed = await parseRequestBody(
         req,
         updateRelationshipRequestSchema,
      );
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const row = await updateRelationship(tx, {
            relationshipId: id,
            changes: parsed.data,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         });

         return Response.json(toRelationship(row));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

`packages/platform/synergy/src/api/delete-relationship.ts`:

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { deleteRelationship } from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import type { RelationshipRouteParams } from './relationship';

/**
 * `DELETE /api/synergy/relationships/:id`: makes the relationship a tombstone and answers 200
 * with no body. Deleting a relationship that is already deleted answers 200 again and
 * changes nothing (D272). Removing needs no entitlement. Another user's id and
 * an id that never existed answer 404.
 */
export const deleteRelationshipHandler: ApiHandler<RelationshipRouteParams> =
   async function handleDeleteRelationship({ tx, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await deleteRelationship(tx, {
            relationshipId: id,
            actor: identifyActor(caller),
         });

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
```

Export from `packages/platform/synergy/src/server.ts`:

```ts
export { createUpdateRelationshipHandler } from './api/update-relationship';
```

```ts
export { deleteRelationshipHandler } from './api/delete-relationship';
```

### Step 5.5 — the route

`apps/app/src/app/api/synergy/relationships/[id]/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import {
   createUpdateRelationshipHandler,
   deleteRelationshipHandler,
} from '@sidekick/synergy/server';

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

### Step 5.6 — the tests

`packages/platform/synergy/tests/integration/update-relationship.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { requireRow, withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
import { relationshipSchema } from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves PATCH /api/synergy/relationships/:id end to end: the real guard, handler and
// database, with only the Supabase session faked (see signInAs).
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
const revoked = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});

interface RelationshipBody {
   fromId: string;
   toId: string;
   type?: string;
   label?: string;
}

/** Creates a relationship through the real route and answers its id */
async function createRelationshipThroughApi(
   body: RelationshipBody,
): Promise<string> {
   const id = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, ...body }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
   return id;
}

function update(id: string, body: unknown) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
   );
}

async function newEntity(
   user: string,
   provider = NOTES,
   type = 'note',
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function relationshipRow(id: string) {
   return requireRow(
      await testAdminDb`SELECT * FROM relationships WHERE id = ${id}`,
   );
}

async function relationshipEventKinds(id: string) {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${id} ORDER BY xact_id, id
   `;
   return rows.map((row) => row.kind);
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'update-owner@example.com'),
         (${revoked}, 'update-revoked@example.com'),
         (${stranger}, 'update-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS}),
         (${stranger}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('PATCH /api/synergy/relationships/:id', () => {
   it('retypes an association to a reference, keeping the id and moving the snapshot', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'violates',
      });
      // The task moves on after the relationship was made
      await testAdminDb`UPDATE entity_index SET version = 3, revision = 2 WHERE id = ${task}`;

      const first = await update(id, { type: 'exception-to' });
      const repeat = await update(id, { type: 'exception-to' });

      expect(first.status).toBe(200);
      expect(relationshipSchema.parse(await first.json())).toMatchObject({
         id,
         type: 'exception-to',
         toVersion: 3,
         toRevision: 2,
      });
      expect(repeat.status).toBe(200);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.updated',
      ]);
   });

   it('keeps the snapshot when only the label changes', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'exception-to',
      });
      await testAdminDb`UPDATE entity_index SET version = 4 WHERE id = ${task}`;

      const response = await update(id, { label: 'Still an exception' });

      expect(relationshipSchema.parse(await response.json())).toMatchObject({
         label: 'Still an exception',
         toVersion: 1,
      });
   });

   it('refuses a retype that would close a reference loop', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      await createRelationshipThroughApi({
         fromId: task,
         toId: note,
         type: 'explained-by',
      });
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'violates',
      });

      const response = await update(id, { type: 'exception-to' });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'cycle' });
      expect((await relationshipRow(id)).type).toBe('violates');
   });

   it('refuses a deprecated new type', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      // postgres bypasses RLS and the grants: the only way to change vocabulary
      await testAdminDb`UPDATE relationship_types SET status = 'deprecated' WHERE source_key = 'inspired-by'`;

      try {
         const response = await update(id, { type: 'inspired-by' });

         expect(response.status).toBe(422);
         expect(await response.json()).toEqual({
            code: 'deprecated_vocabulary',
         });
      } finally {
         await testAdminDb`UPDATE relationship_types SET status = 'active' WHERE source_key = 'inspired-by'`;
      }
   });

   it('sets and clears a label, and a repeat writes nothing', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      await update(id, { label: 'Why it matters' });
      const cleared = await update(id, { label: null });
      const before = await relationshipRow(id);
      const repeat = await update(id, { label: null });

      expect(
         relationshipSchema.parse(await cleared.json()).label,
      ).toBeUndefined();
      expect(repeat.status).toBe(200);
      expect((await relationshipRow(id)).updated_at).toEqual(before.updated_at);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.updated',
         'relationship.updated',
      ]);
   });

   it('tombstones a relationship that only an attachment held, and a repeat is not_found', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      const first = await update(id, { attached: false });
      const repeat = await update(id, { attached: false });

      expect(first.status).toBe(200);
      const row = await relationshipRow(id);
      expect(row.deleted_at).not.toBeNull();
      expect(row.deletion_batch_id).not.toBeNull();
      expect(repeat.status).toBe(404);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.detached',
         'relationship.deleted',
      ]);
   });

   it('keeps a mentioned relationship alive when it is detached, and attaches it again', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      // Nothing writes `mentioned` before lesson 9
      await testAdminDb`UPDATE relationships SET mentioned = true WHERE id = ${id}`;

      await update(id, { attached: false });
      const reattached = await update(id, { attached: true });

      expect((await relationshipRow(id)).deleted_at).toBeNull();
      expect(relationshipSchema.parse(await reattached.json()).attached).toBe(
         true,
      );
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.detached',
         'relationship.attached',
      ]);
   });

   it('lets a removal through a locked end, and refuses any other change', async () => {
      signInAs(revoked);
      const note = await newEntity(revoked);
      const task = await newEntity(revoked, TASKS, 'task');
      const labelled = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      const detached = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const change = await update(labelled, { label: 'New label' });
      const removal = await update(detached, { attached: false });

      expect(change.status).toBe(403);
      expect(await change.json()).toEqual({ code: 'locked' });
      expect(removal.status).toBe(200);
   });

   it('answers not_found for another user’s relationship and an id that is not a uuid', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      signInAs(stranger);
      const foreign = await update(id, { label: 'Not mine' });
      const malformed = await update('not-a-uuid', { label: 'x' });

      expect(foreign.status).toBe(404);
      expect(malformed.status).toBe(404);
   });

   it('answers 400 for an empty body', async () => {
      signInAs(owner);

      const response = await update(randomUUID(), {});

      expect(response.status).toBe(400);
   });
});
```

`packages/platform/synergy/tests/integration/delete-relationship.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { requireRow, withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves DELETE /api/synergy/relationships/:id end to end: the real guard, handler and
// database, with only the Supabase session faked (see signInAs).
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
const revoked = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });

interface RelationshipBody {
   fromId: string;
   toId: string;
   type?: string;
   label?: string;
}

/** Creates a relationship through the real route and answers its id */
async function createRelationshipThroughApi(
   body: RelationshipBody,
): Promise<string> {
   const id = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, ...body }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
   return id;
}

function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

async function newEntity(
   user: string,
   provider = NOTES,
   type = 'note',
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function relationshipRow(id: string) {
   return requireRow(
      await testAdminDb`SELECT * FROM relationships WHERE id = ${id}`,
   );
}

async function relationshipEventKinds(id: string) {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${id} ORDER BY xact_id, id
   `;
   return rows.map((row) => row.kind);
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'delete-owner@example.com'),
         (${revoked}, 'delete-revoked@example.com'),
         (${stranger}, 'delete-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS}),
         (${stranger}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('DELETE /api/synergy/relationships/:id', () => {
   it('tombstones the relationship and records one event, and a repeat answers 200 with no second event', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      const first = await remove(id);
      const deletedAt = (await relationshipRow(id)).deleted_at;
      const repeat = await remove(id);

      expect(first.status).toBe(200);
      expect(await first.text()).toBe('');
      expect(repeat.status).toBe(200);
      const row = await relationshipRow(id);
      expect(row.deleted_at).toEqual(deletedAt);
      expect(row.deletion_batch_id).not.toBeNull();
      // The flags stay as they were, so lesson 11 can restore the relationship
      expect(row.attached).toBe(true);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.deleted',
      ]);
   });

   it('deletes a relationship through a locked end', async () => {
      signInAs(revoked);
      const note = await newEntity(revoked);
      const task = await newEntity(revoked, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const response = await remove(id);

      expect(response.status).toBe(200);
      expect((await relationshipRow(id)).deleted_at).not.toBeNull();
   });

   it('deletes a relationship whose target was deleted', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${task}`;

      const response = await remove(id);

      expect(response.status).toBe(200);
   });

   it('answers not_found for another user’s relationship, a missing id and an id that is not a uuid', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
      });

      signInAs(stranger);
      const responses = await Promise.all([
         remove(id),
         remove(randomUUID()),
         remove('not-a-uuid'),
      ]);

      expect(responses.map((response) => response.status)).toEqual([
         404, 404, 404,
      ]);
      expect((await relationshipRow(id)).deleted_at).toBeNull();
   });
});
```

### Verify segment 5

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
pnpm prettier:check
```

Expected: integration core 41, **synergy 71** (10 update cases, 4 delete cases), notes 6, tasks 6; unit: synergy gains 6. (Pratik's count was 72, because of his 14th create case.)

### Step 5.7 — the rename "link" to "relationship" (history)

After segment 5, one commit renamed the API side's "link" to "relationship" ([[D277]]): routes, files, types and tests. The code in this page already uses the final names. The renamed files: `api/create-relationship.ts`, `update-relationship.ts`, `delete-relationship.ts`, `relationship.ts`, `relationship-state.ts`, `contracts/relationship.ts`, `contracts/relationship-state.ts` and the three `*-relationship.test.ts`. "Linkable" (`LinkableTypeServer`, `LINKABLE_TYPES`) stays: it is a verb form and the overview's name.

### Step 5.8 — three small PRs merged into the branch

These came from the coach, reviewed by Pratik, and were merged into `feat/synergy/links` (#75, #76, #77) before segment 6. Each is a standing rule now.

**#75 — handlers take plain params, and the guard gives a per-request entitlements reader** (the `params` promise is awaited once, in the guard; `readEnabledFeatures()` queries at most once per request). The guard's change:

```diff
@@ -1,5 +1,5 @@
 import 'server-only';
 
-import { withRLS, type RlsTx } from '../db';
+import { withRLS, type RlsTx } from '../db/rls';
 import { getEnabledFeatures } from '../features/entitlements';
 import { HTTP_STATUS } from '../http/status';
@@ -21,6 +21,17 @@ export interface GuardOptions {
 }
 
+/** A route with no dynamic segments */
+export type NoRouteParams = Record<string, never>;
+
+/**
+ * Next.js's second route-handler argument. A route with dynamic segments gets
+ * them as a promise; a route with none gets no `params` at all.
+ */
+export interface RouteContext<Params> {
+   params?: Promise<Params>;
+}
+
 /** What withApiGuard hands a route handler */
-export interface ApiHandlerArgs<Ctx> {
+export interface ApiHandlerArgs<Params> {
    /** The RLS transaction opened for the caller */
    tx: RlsTx;
@@ -29,10 +40,14 @@ export interface ApiHandlerArgs<Ctx> {
    /** The incoming request */
    req: Request;
-   /** Next.js's second route-handler argument (e.g. `{ params }`), passed through untouched */
-   ctx: Ctx;
+   /** The route's dynamic segments, already awaited, such as `{ id }` */
+   params: Params;
+   /** Reads the caller's enabled feature keys; the query runs at most once per request */
+   readEnabledFeatures: () => Promise<string[]>;
 }
 
 /** A route handler that runs inside withApiGuard */
-export type ApiHandler<Ctx> = (args: ApiHandlerArgs<Ctx>) => Promise<Response>;
+export type ApiHandler<Params = NoRouteParams> = (
+   args: ApiHandlerArgs<Params>,
+) => Promise<Response>;
 
 /** The error-shape table from contracts.md: one place maps a code to its status and message */
@@ -81,14 +96,26 @@ class ErrorResponseRollback extends Error {
 }
 
+/**
+ * Builds a reader of the caller's enabled features that queries once and then
+ * answers from the first result. It lives for one transaction only: never cache
+ * authorization across requests, because a revoked feature must stop at once.
+ */
+function createEnabledFeaturesReader(tx: RlsTx): () => Promise<string[]> {
+   // The one mutable value: the first call's promise, shared by every later call
+   let enabledFeatures: Promise<string[]> | undefined;
+
+   return () => (enabledFeatures ??= getEnabledFeatures(tx));
+}
+
 /**
  * The auth, scope and feature checks, then the handler. Decides and never logs:
  * withApiGuard logs what it returns, and what it throws.
  */
-async function authorizeAndHandle<Ctx>(
+async function authorizeAndHandle<Params>(
    caller: ApiCaller | undefined,
-   handler: ApiHandler<Ctx>,
+   handler: ApiHandler<Params>,
    opts: GuardOptions,
    req: Request,
-   ctx: Ctx,
+   ctx: RouteContext<Params>,
 ): Promise<Response | GuardDenial> {
    // No caller: nobody signed in, or an API key we can't look up yet (Phase 9)
@@ -102,16 +129,29 @@ async function authorizeAndHandle<Ctx>(
    }
 
+   // Awaited before the transaction, so no pooled connection waits on it.
+   // Next.js sends no params only to a route with no dynamic segments, whose
+   // handler takes NoRouteParams, and `{}` is that value.
+   const params = ((await ctx.params) ?? {}) as Params;
+
    try {
       return await withRLS(
          caller.userId,
          async (tx) => {
+            const readEnabledFeatures = createEnabledFeaturesReader(tx);
+
             if (
                opts.feature &&
-               !(await getEnabledFeatures(tx)).includes(opts.feature)
+               !(await readEnabledFeatures()).includes(opts.feature)
             ) {
                return { code: 'FEATURE_DISABLED', feature: opts.feature };
             }
 
-            const response = await handler({ tx, caller, req, ctx });
+            const response = await handler({
+               tx,
+               caller,
+               req,
+               params,
+               readEnabledFeatures,
+            });
 
             // An error response undoes everything the handler wrote (D268),
@@ -146,8 +186,8 @@ async function authorizeAndHandle<Ctx>(
  * - It is the one place that logs: api.denied, api.error, then api.request for every request
  */
-export function withApiGuard<Ctx = unknown>(
-   handler: ApiHandler<Ctx>,
+export function withApiGuard<Params = NoRouteParams>(
+   handler: ApiHandler<Params>,
    opts: GuardOptions = {},
-): (req: Request, ctx: Ctx) => Promise<Response> {
+): (req: Request, ctx: RouteContext<Params>) => Promise<Response> {
    return async function apiGuard(req, ctx) {
       const startedAt = performance.now();
```

`packages/test-utils/src/http.ts` gains the context a route with no params receives:

```diff
@@ -3,2 +3,5 @@ export function createMockHttpRequest(headers?: HeadersInit): Request {
    return new Request('http://localhost/api/test', { headers });
 }
+
+/** The second argument Next.js sends a route with no dynamic segments: no params */
+export const NO_ROUTE_CONTEXT = {};
```

**#76 — `noUncheckedIndexedAccess` and `requireRow`** ([[D274]]). In `tsconfig.base.json`:

```diff
@@ -5,4 +5,5 @@
       "moduleResolution": "bundler",
       "strict": true,
+      "noUncheckedIndexedAccess": true,
       "skipLibCheck": true,
       "esModuleInterop": true,
```

`packages/foundation/core/src/db/rows.ts`:

```ts
/** Return the first row of a query result, or throw when the query returned none. */
export function requireRow<Row>(rows: readonly Row[]): Row {
   const [row] = rows;
   if (row === undefined) {
      throw new Error(
         'Expected the query to return a row, but it returned none.',
      );
   }
   return row;
}
```

`packages/foundation/core/src/db/rows.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { requireRow } from './rows';

describe('requireRow', () => {
   it('returns the first row', () => {
      expect(requireRow([{ id: 'a' }, { id: 'b' }])).toEqual({ id: 'a' });
   });

   it('throws when there are no rows', () => {
      expect(() => requireRow([])).toThrow('returned none');
   });
});
```

Export it from `packages/foundation/core/src/db/index.ts`:

```ts
export { requireRow } from './rows';
```

Turning the option on fails 58 places in 14 files, mostly `const [row] = await …returning()`. Find them with `pnpm typecheck`, and write `const row = requireRow(await tx.insert(…).returning())` where a row must exist.

**#77 — import the defining file, never a barrel, inside a package** ([[D275]]). The lint rule `@sidekick/eslint-plugin-sidekick/src/rules/no-barrel-imports.ts`:

```ts
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import type { Rule } from 'eslint';

const EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs'];

/** Finds the `index` file a relative import resolves to, if any */
function findIndexFile(
   importerDir: string,
   source: string,
): string | undefined {
   const target = resolve(importerDir, source);

   if (existsSync(target) && statSync(target).isDirectory()) {
      return EXTENSIONS.map((extension) =>
         join(target, `index${extension}`),
      ).find((candidate) => existsSync(candidate));
   }

   if (basename(target) !== 'index') {
      return undefined;
   }

   return EXTENSIONS.map((extension) => `${target}${extension}`).find(
      (candidate) => existsSync(candidate),
   );
}

/** True when a file holds nothing but `export ... from` statements and comments */
function isBarrelFile(filePath: string): boolean {
   const withoutComments = readFileSync(filePath, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
   const withoutReExports = withoutComments.replace(
      /export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"][^'"]+['"]\s*;?/g,
      '',
   );

   return withoutComments.includes('export') && withoutReExports.trim() === '';
}

/**
 * Disallows relative imports of a barrel (an `index` file that only re-exports).
 *
 * Inside a package, import the file that defines the name. A barrel exists for
 * what leaves the package, so it hides which file a name lives in, widens
 * the import graph and invites cycles when two files in one folder import each
 * other through it. Imports of a package by name (`@sidekick/core/db`) are not
 * relative, so this rule does not touch them.
 *
 * Flagged: `import { x } from '../db'` when `../db/index.ts` only re-exports.
 * Allowed: `import { x } from '../db/rls'`, and an `index.ts` that defines code.
 */
export const noBarrelImports: Rule.RuleModule = {
   meta: {
      type: 'problem',
      docs: {
         description:
            'Disallow relative imports of a barrel (an index file that only re-exports). Import the defining file.',
      },
      messages: {
         noBarrelImport:
            "'{{source}}' is a barrel. Import the file that defines the name; a barrel is for what leaves the package.",
      },
      schema: [],
   },
   create(context): Rule.RuleListener {
      const importerDir = dirname(context.filename);

      return {
         ImportDeclaration(node) {
            const source = node.source.value;

            if (typeof source !== 'string' || !source.startsWith('.')) {
               return;
            }

            const indexFile = findIndexFile(importerDir, source);

            if (indexFile && isBarrelFile(indexFile)) {
               context.report({
                  node: node.source,
                  messageId: 'noBarrelImport',
                  data: { source },
               });
            }
         },
      };
   },
};
```

Its test, `packages/eslint-plugin-sidekick/src/rules/no-barrel-imports.test.ts`:

```ts
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';

import { noBarrelImports } from './no-barrel-imports';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const root = mkdtempSync(join(tmpdir(), 'no-barrel-imports-'));

afterAll(() => rmSync(root, { recursive: true, force: true }));

const write = (path: string, content: string) => {
   mkdirSync(join(root, path, '..'), { recursive: true });
   writeFileSync(join(root, path), content);
};

write(
   'db/index.ts',
   "/** barrel */\nexport { withRLS, type RlsTx } from './rls';\n",
);
write('db/rls.ts', 'export const withRLS = 1;\n');
write('schema/index.ts', "export * from './a';\nexport * as b from './b';\n");
write('multi/index.ts', "export {\n   one,\n   type Two,\n} from './one';\n");
write(
   'entry/index.ts',
   "export const KEY = 'k';\nexport { other } from './other';\n",
);
write('src/consumer.ts', '');

const file = join(root, 'src/consumer.ts');
const ruleTester = new RuleTester({
   languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

ruleTester.run('no-barrel-imports', noBarrelImports, {
   valid: [
      // The defining file
      { code: "import { withRLS } from '../db/rls';", filename: file },
      // A package imported by name is not relative
      { code: "import { withRLS } from '@sidekick/core/db';", filename: file },
      // An index file that defines code is not a barrel
      { code: "import { KEY } from '../entry';", filename: file },
      // A missing target is not this rule's business
      { code: "import { x } from '../missing';", filename: file },
   ],
   invalid: [
      {
         code: "import { withRLS } from '../db';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport', data: { source: '../db' } }],
      },
      {
         code: "import { withRLS } from '../db/index';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport' }],
      },
      {
         code: "import * as schema from '../schema';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport' }],
      },
      {
         code: "import { one } from '../multi';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport' }],
      },
   ],
});
```

Register it in the plugin and turn it on:

```diff
@@ -1,3 +1,4 @@
 import { noBarrelExports } from './rules/no-barrel-exports';
+import { noBarrelImports } from './rules/no-barrel-imports';
 import { noDefaultExport } from './rules/no-default-export';
 import { noInlineStyles } from './rules/no-inline-styles';
@@ -10,4 +11,5 @@ export default {
    rules: {
       'no-barrel-exports': noBarrelExports,
+      'no-barrel-imports': noBarrelImports,
       'no-default-export': noDefaultExport,
       'no-inline-styles': noInlineStyles,
```

```diff
@@ -348,4 +348,13 @@ export default defineConfig(
       },
    },
+   {
+      // Inside a package, import the file that defines a name, not a barrel
+      // (an index file that only re-exports). Barrels are for what leaves the package.
+      files: ['packages/**/*.{ts,tsx}', 'apps/**/*.{ts,tsx}'],
+      plugins: { sidekick: sidekickPlugin },
+      rules: {
+         'sidekick/no-barrel-imports': 'error',
+      },
+   },
    {
       // Every App Router route handler must be wrapped in withApiGuard: the proxy
```

Then change every relative import that points at a barrel (`from '../contracts'`) to the defining file (`from '../contracts/entity'`). `pnpm lint` lists them.

---

## Segment 6 — listing relationships, and the exit check

**Goal:** an entity's relationships in either direction, filtered by type, paged, each with its state; then the whole exit check green.

Decisions: page size 20, newest first, ties broken by `id`. `direction` is an enum (`out`, `in`); a `both` value waits until a screen needs one merged list. The code says "relationship" and "relationship type" everywhere ([[D277]]); Pratik renamed `relation type` before this segment (step 6.7).

### Step 6.1 — `parseQueryParams` in core

A bad `direction` needs the same 400 as a bad body. Core's `packages/foundation/core/src/api/validation.ts` gets one private `parseInput` that both parsers call, and a new `parseQueryParams`:

```ts
/** Checks any input against a schema: the typed data, or the 400 to send back */
function parseInput<Schema extends z.ZodType>(
   schema: Schema,
   input: unknown,
): ParsedBody<z.output<Schema>> {
   const result = schema.safeParse(input);

   return result.success
      ? { ok: true, data: result.data }
      : { ok: false, response: validationFailedResponse(result.error) };
}

/**
 * Parses a request's JSON body against a schema. A body that isn't JSON
 * fails validation like any other bad input, instead of throwing.
 */
export async function parseRequestBody<Schema extends z.ZodType>(
   req: Request,
   schema: Schema,
): Promise<ParsedBody<z.output<Schema>>> {
   const json: unknown = await req.json().catch(() => undefined);

   return parseInput(schema, json);
}

/**
 * Parses a request's query string against a schema. Every value arrives as a
 * string, so the schema decides what a missing or unknown value means (a
 * default, or a failure). A key repeated in the query keeps its last value.
 */
export function parseQueryParams<Schema extends z.ZodType>(
   req: Request,
   schema: Schema,
): ParsedBody<z.output<Schema>> {
   const query = Object.fromEntries(new URL(req.url).searchParams);

   return parseInput(schema, query);
}
```

Export it:

```diff
@@ -7,4 +7,6 @@ export {
    type ApiHandlerArgs,
    type GuardOptions,
+   type NoRouteParams,
+   type RouteContext,
    withApiGuard,
 } from './guard';
@@ -13,4 +15,5 @@ export { createErrorResponse, type ApiErrorBody } from './error-response';
 export {
    parseRequestBody,
+   parseQueryParams,
    type ValidBody,
    type InvalidBody,
@@ -20,2 +23,7 @@ export {
    type ValidationMessage,
 } from './validation';
+export {
+   createOrReplay,
+   type CreateOrReplayOptions,
+   type CreateOrReplayResult,
+} from './create-or-replay';
```

The tests, `packages/foundation/core/src/api/validation.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseQueryParams, parseRequestBody } from './validation';

const schema = z.object({ title: z.string().min(1) });

function jsonRequest(body: string): Request {
   return new Request('http://localhost/api/test', { method: 'POST', body });
}

describe('parseRequestBody', () => {
   it('returns the parsed data for a valid body', async () => {
      const parsed = await parseRequestBody(
         jsonRequest('{"title":"Hello"}'),
         schema,
      );

      expect(parsed).toEqual({ ok: true, data: { title: 'Hello' } });
   });

   it('answers 400 with one keyed issue per problem', async () => {
      const parsed = await parseRequestBody(
         jsonRequest('{"title":""}'),
         schema,
      );
      if (parsed.ok) throw new Error('expected a validation failure');

      expect(parsed.response.status).toBe(400);
      const body = await parsed.response.json();
      expect(body).toEqual({
         code: 'validation_failed',
         issues: [
            {
               path: ['title'],
               message: {
                  key: 'common.validation.too_small',
                  values: expect.objectContaining({ minimum: 1 }),
               },
            },
         ],
      });
      // Never echoes what the user sent
      expect(body.issues[0].message.values).not.toHaveProperty('input');
   });

   it('answers 400, instead of throwing, when the body is not JSON', async () => {
      const parsed = await parseRequestBody(jsonRequest('not json'), schema);
      if (parsed.ok) throw new Error('expected a validation failure');

      expect(parsed.response.status).toBe(400);
   });
});

describe('parseQueryParams', () => {
   const querySchema = z.object({
      direction: z.enum(['out', 'in']).default('out'),
      type: z.string().min(1).optional(),
   });

   function getRequest(query: string): Request {
      return new Request(`http://localhost/api/test${query}`);
   }

   it('returns the parsed data, with defaults for what is left out', () => {
      expect(parseQueryParams(getRequest(''), querySchema)).toEqual({
         ok: true,
         data: { direction: 'out' },
      });

      expect(
         parseQueryParams(
            getRequest('?direction=in&type=violates'),
            querySchema,
         ),
      ).toEqual({ ok: true, data: { direction: 'in', type: 'violates' } });
   });

   it('answers 400 with a keyed issue for a value the schema refuses', async () => {
      const parsed = parseQueryParams(
         getRequest('?direction=sideways'),
         querySchema,
      );
      if (parsed.ok) throw new Error('expected a validation failure');

      expect(parsed.response.status).toBe(400);
      expect(await parsed.response.json()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['direction'] }],
      });
   });
});
```

### Step 6.2 — the paging helper

The versions list (lesson 5) is the first paged list; this is the second. The rule of three has two real cases now, so the shared pieces move into one file: the opaque cursor, the `limit + 1` read, the `{ items, nextCursor }` page. Each list keeps its own page size.

`packages/platform/synergy/src/api/paging.ts`:

```ts
import type { z } from 'zod';

/** One page of a list. `nextCursor` is null on the last page. */
export interface Page<Row> {
   items: Row[];
   nextCursor: string | null;
}

/**
 * A cursor for the next page: the position the previous page ended on. Opaque
 * on purpose (base64url JSON), so clients pass it back as it is and never
 * build one; what it holds can change without breaking them.
 */
export function encodeCursor(position: object): string {
   return Buffer.from(JSON.stringify(position)).toString('base64url');
}

/**
 * The position a cursor holds, or `undefined` if the cursor is not one this
 * API made, or one of another list: the schema is the list's own.
 */
export function decodeCursor<Position>(
   cursor: string,
   schema: z.ZodType<Position>,
): Position | undefined {
   try {
      const json: unknown = JSON.parse(
         Buffer.from(cursor, 'base64url').toString('utf8'),
      );

      return schema.safeParse(json).data;
   } catch {
      return undefined;
   }
}

/**
 * How many rows to read for a page: one more than the page holds. If that
 * extra row comes back, there is a next page.
 */
export function toFetchLimit(pageSize: number): number {
   return pageSize + 1;
}

/**
 * Cuts the rows read with `toFetchLimit` down to one page. The cursor comes
 * from the last row kept, and only when the extra row proved there is more.
 */
export function createPage<Row>(
   rows: readonly Row[],
   pageSize: number,
   toCursor: (lastRow: Row) => string,
): Page<Row> {
   const items = rows.slice(0, pageSize);
   const last = items.at(-1);
   const hasMore = rows.length > pageSize;

   return {
      items,
      nextCursor: hasMore && last !== undefined ? toCursor(last) : null,
   };
}
```

`packages/platform/synergy/src/api/paging.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPage, decodeCursor, encodeCursor, toFetchLimit } from './paging';

const positionSchema = z.object({ before: z.int().positive() });

describe('cursor', () => {
   it('decodes what it encodes', () => {
      expect(decodeCursor(encodeCursor({ before: 7 }), positionSchema)).toEqual(
         { before: 7 },
      );
   });

   it.each([
      ['not base64url JSON', 'not-a-cursor'],
      ['JSON of the wrong shape', encodeCursor({ v: 7 })],
      ['a position below 1', encodeCursor({ before: 0 })],
      ['a fractional position', encodeCursor({ before: 2.5 })],
      ['an empty string', ''],
   ])('refuses %s', (_, cursor) => {
      expect(decodeCursor(cursor, positionSchema)).toBeUndefined();
   });
});

describe('page', () => {
   const toCursor = (row: number) => `after-${row}`;

   it('reads one row more than the page holds', () => {
      expect(toFetchLimit(20)).toBe(21);
   });

   it('has no next page when fewer rows than the page come back', () => {
      expect(createPage([1, 2], 3, toCursor)).toEqual({
         items: [1, 2],
         nextCursor: null,
      });
   });

   it('has no next page when exactly the page comes back', () => {
      expect(createPage([1, 2, 3], 3, toCursor)).toEqual({
         items: [1, 2, 3],
         nextCursor: null,
      });
   });

   it('cuts the extra row and points the cursor at the last row kept', () => {
      expect(createPage([1, 2, 3, 4], 3, toCursor)).toEqual({
         items: [1, 2, 3],
         nextCursor: 'after-3',
      });
   });

   it('answers an empty page for no rows', () => {
      expect(createPage([], 3, toCursor)).toEqual({
         items: [],
         nextCursor: null,
      });
   });
});
```

Move the versions list onto it. `packages/platform/synergy/src/api/list-versions.ts` becomes:

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { Version, VersionsPage } from '../contracts/version';
import { getEntity } from '../repository/entities';
import { listVersions, type VersionLogRow } from '../repository/versions';
import type { EntityRouteParams } from './entity';
import { createPage, decodeCursor, encodeCursor, toFetchLimit } from './paging';

/** How many versions one page holds */
const PAGE_SIZE = 20;

// What a versions cursor holds: the version number the previous page ended on
const versionCursorSchema = z.object({ before: z.int().positive() });

/** Maps a version_log row to the Version the API returns */
function toVersion(row: VersionLogRow): Version {
   return {
      version: row.version,
      changeNote: row.changeNote ?? undefined,
      createdAt: row.createdAt.toISOString(),
   };
}

/**
 * `GET /api/synergy/entities/:id/versions[?cursor=…]`: one page of the
 * entity's versions, newest first, with the cursor for the next page.
 * Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); a cursor this API didn't make answers 400.
 */
export const listEntityVersions: ApiHandler<EntityRouteParams> =
   async function listEntityVersions({ tx, req, params }) {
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

      const entity = await getEntity(tx, id, { includeDeleted: false });
      if (!entity) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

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
   };
```

Delete the two files the helper replaces:

```bash
git rm packages/platform/synergy/src/api/version-cursor.ts packages/platform/synergy/src/api/version-cursor.test.ts
```

The versions integration tests stay green, unchanged.

### Step 6.3 — the list contract

In `packages/platform/synergy/src/contracts/relationship.ts` add:

```ts
/** Which end of an entity's relationships a list reads: it points `out` or is pointed at `in` */
export const RELATIONSHIP_DIRECTIONS = ['out', 'in'] as const;

/** A list's direction. One of `RELATIONSHIP_DIRECTIONS` values. */
export type RelationshipDirection = (typeof RELATIONSHIP_DIRECTIONS)[number];

/**
 * The related entity of a listed relationship: the one that is not the entity
 * being listed. It is what the index knows of it: name, type and status,
 * never content. This is all a `locked` or `unknown` relationship shows.
 */
export const relatedEntitySchema = z.object({
   id: z.uuid(),
   provider: z.string(),
   type: z.string(),
   displayName: z.string(),
   status: z.enum(ENTITY_STATUSES),
});

/** The related entity of a listed relationship */
export interface RelatedEntity extends z.infer<typeof relatedEntitySchema> {}

/**
 * A relationship in a list: the relationship, the state of its related entity
 * for this caller, and who that entity is. The related entity is the target for
 * `direction=out` and the source for `direction=in`.
 */
export const relationshipListItemSchema = relationshipSchema.extend({
   state: z.enum(RELATIONSHIP_STATES),
   relatedEntity: relatedEntitySchema,
});

/** One relationship in a list */
export interface RelationshipListItem extends z.infer<
   typeof relationshipListItemSchema
> {}

/**
 * One page of `GET /api/synergy/entities/:id/relationships`, newest first.
 * `nextCursor` is null on the last page.
 */
export const relationshipsPageSchema = z.object({
   relationships: z.array(relationshipListItemSchema),
   nextCursor: z.string().nullable(),
});

/** One page of an entity's relationships */
export interface RelationshipsPage extends z.infer<
   typeof relationshipsPageSchema
> {}
```

> **What and why:** an item is the relationship plus its `state` and the `relatedEntity`, the entity at the other side from the one you list. A locked item carries name, provider, type and status, and no content.

### Step 6.4 — the query

In `packages/platform/synergy/src/repository/relationships.ts` add:

```ts
/**
 * `created_at` cut to milliseconds. Postgres keeps microseconds and a JS
 * `Date` only milliseconds, so a cursor holding a `Date` would otherwise sort
 * a row before itself and show it on two pages.
 */
const createdAtMillisecs = sql`date_trunc('milliseconds', ${relationships.createdAt})`;

/** Where a page starts: just after the relationship the previous page ended on */
export interface RelationshipCursor {
   createdAt: Date;
   id: string;
}

/** Which page of an entity's relationships to read */
export interface ListRelationshipsOptions {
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

/** A listed relationship with the entity it relates to */
export interface RelationshipListRow {
   relationship: RelationshipRow;
   /** The end that is not the listed entity; its row may be a tombstone */
   relatedEntity: EntityIndexRow;
}

/**
 * One page of an entity's live relationships, newest first, each with the
 * index row of the related entity. A deleted related entity still comes back: its row
 * is a tombstone, and the handler shows the relationship as `deleted`. RLS
 * limits both tables to the user's own rows.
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

   return tx
      .select({ relationship: relationships, relatedEntity: entityIndex })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relatedColumn))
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
}
```

> **What and why:** the list reads live relationships by `from_id` (`out`) or `to_id` (`in`), joined to the related entity's index row (a tombstone still comes back, so the state can say `deleted`), leaves out tombstoned relationships, and pages with a **row comparison**: `(created_at, id) < (cursor created_at, cursor id)` means `created_at` is earlier, or equal and `id` is smaller. The pair keeps rows with equal times in a fixed order.
>
> **Gotcha:** Postgres keeps microseconds and a JavaScript `Date` keeps milliseconds. A cursor on the raw column repeats a row on two pages. The query compares `date_trunc('milliseconds', created_at)` instead.

### Step 6.5 — the handler and the route

In `packages/platform/synergy/src/api/relationship.ts` add the list mapper:

```ts
/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its related entity for this caller, and that entity's name,
 * type and status. Never its content, whatever the state.
 */
export function toRelationshipListItem(
   { relationship, relatedEntity }: RelationshipListRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipListItem {
   return {
      ...toRelationship(relationship),
      state: decideRelationshipState(
         relatedEntity,
         linkableTypes,
         enabledFeatures,
      ),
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

`packages/platform/synergy/src/api/list-relationships.ts`:

```ts
import { z } from 'zod';

import {
   createErrorResponse,
   parseQueryParams,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import {
   RELATIONSHIP_DIRECTIONS,
   type RelationshipsPage,
} from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { getEntity } from '../repository/entities';
import { listRelationships } from '../repository/relationships';
import type { EntityRouteParams } from './entity';
import { createPage, decodeCursor, encodeCursor, toFetchLimit } from './paging';
import { toRelationshipListItem } from './relationship';

/** How many relationships one page holds */
const PAGE_SIZE = 20;

/** The query of `GET /api/synergy/entities/:id/relationships` */
const listQuerySchema = z.object({
   direction: z.enum(RELATIONSHIP_DIRECTIONS).default('out'),
   type: z.string().min(1).optional(),
   cursor: z.string().optional(),
});

// What a relationships cursor holds: where the previous page ended
const relationshipCursorSchema = z.object({
   createdAt: z.iso.datetime().transform((value) => new Date(value)),
   id: z.uuid(),
});

/**
 * `GET /api/synergy/entities/:id/relationships[?direction=out|in&type=…&cursor=…]`:
 * one page of the entity's live relationships, newest first. `out` lists what
 * the entity points to (the default), `in` lists what points at it. Each item
 * carries the state of its related entity for this caller, and that entity's name,
 * type and status, never its content. Another user's id, a deleted entity and
 * an id that never existed all answer 404 (D209); a cursor this API didn't
 * make answers 400.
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

      const entity = await getEntity(tx, id, { includeDeleted: false });
      if (!entity) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const rows = await listRelationships(tx, {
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

      const enabledFeatures = await readEnabledFeatures();
      const body: RelationshipsPage = {
         relationships: page.items.map((row) =>
            toRelationshipListItem(row, linkableTypes, enabledFeatures),
         ),
         nextCursor: page.nextCursor,
      };
      return Response.json(body);
   };
}
```

Export from `packages/platform/synergy/src/server.ts`:

```ts
export { createListRelationshipsHandler } from './api/list-relationships';
```

`apps/app/src/app/api/synergy/entities/[id]/relationships/route.ts` (a read, so no `lockUser`):

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createListRelationshipsHandler } from '@sidekick/synergy/server';

/** Lists an entity's relationships, a page at a time (see createListRelationshipsHandler) */
export const GET = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
```

### Step 6.6 — the test

`packages/platform/synergy/tests/integration/list-relationships.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { createListRelationshipsHandler } from '../../src/api/list-relationships';
import { relationshipsPageSchema } from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves GET /api/synergy/entities/:id/relationships end to end: the real
// guard, handlers and database, with only the Supabase session faked (see
// signInAs). Relationships are made through POST, as a client makes them.
vi.mock('@sidekick/core/supabase/server', () => {
   return {
      createServerClient: vi.fn(),
   };
});

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, entitlement: NOTES, type: 'note' },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, entitlement: TASKS, type: 'task' },
   ],
]);

const PAGE_SIZE = 20;

const owner = randomUUID();
const revoked = randomUUID();
const stranger = randomUUID();

const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const GET = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));

async function registerNewEntity(
   user: string,
   displayName: string,
   provider: typeof NOTES | typeof TASKS,
   type: 'note' | 'task',
) {
   const id = randomUUID();
   await withRLS(user, (tx) => {
      return registerEntity(tx, {
         id,
         provider,
         type,
         displayName,
         actor: { kind: 'human', id: user },
      });
   });

   return id;
}

async function relateEntities(
   fromId: string,
   toId: string,
   options: { type?: string; label?: string } = {},
) {
   const id = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, fromId, toId, ...options }),
      }),
      NO_ROUTE_CONTEXT,
   );

   expect(response.status).toBe(201);
   return id;
}

function listRelationships(id: string, query = '') {
   return GET(
      new Request(
         `http://localhost/api/synergy/entities/${id}/relationships${query}`,
      ),
      { params: Promise.resolve({ id }) },
   );
}

async function getRelationshipsListPage(id: string, query = '') {
   const response = await listRelationships(id, query);
   expect(response.status).toBe(200);
   return relationshipsPageSchema.parse(await response.json());
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users 
         (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${revoked}, 'revoked@example.com'),
         (${stranger}, 'stranger@example.com')
   `;

   await testAdminDb`
      INSERT INTO user_feature_entitlements
         (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS}),
         (${stranger}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('GET /api/synergy/entities/:id/relationships', () => {
   it('lists what an entity points to, newest first, each with its related entity', async () => {
      signInAs(owner);
      const noteId = await registerNewEntity(owner, 'The note', NOTES, 'note');
      const taskId = await registerNewEntity(owner, 'The task', TASKS, 'task');
      const otherTaskId = await registerNewEntity(
         owner,
         'The other task',
         TASKS,
         'task',
      );
      const firstLink = await relateEntities(noteId, taskId, {
         label: 'First',
      });
      const secondLink = await relateEntities(noteId, otherTaskId, {
         label: 'Violates',
      });

      const { relationships, nextCursor } =
         await getRelationshipsListPage(noteId);

      expect(nextCursor).toBeNull();
      expect(relationships.map((relationship) => relationship.id)).toEqual([
         secondLink,
         firstLink,
      ]);
      expect(relationships[1]).toMatchObject({
         fromId: noteId,
         toId: taskId,
         label: 'First',
         state: 'live',
         relatedEntity: {
            id: taskId,
            provider: TASKS,
            type: 'task',
            displayName: 'The task',
            status: 'active',
         },
      });
   });

   it('lists backlinks with direction=in, and the related entity is then the source', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'The source', NOTES, 'note');
      const task = await registerNewEntity(owner, 'The target', TASKS, 'task');
      await relateEntities(note, task);

      const out = await getRelationshipsListPage(task);
      const incoming = await getRelationshipsListPage(task, '?direction=in');

      expect(out.relationships).toEqual([]);
      expect(incoming.relationships).toHaveLength(1);
      expect(incoming.relationships[0]).toMatchObject({
         fromId: note,
         toId: task,
         state: 'live',
         relatedEntity: { id: note, displayName: 'The source' },
      });
   });

   it('pages backlinks with no gap and no repeat, until nextCursor is null', async () => {
      signInAs(owner);
      const task = await registerNewEntity(owner, 'Popular', TASKS, 'task');
      const note = await registerNewEntity(owner, 'Citing', NOTES, 'note');
      const made: string[] = [];
      // The same pair many times: allowed, since each has its own label
      for (let index = 0; index <= PAGE_SIZE; index++) {
         made.push(
            await relateEntities(note, task, { label: `Label ${index}` }),
         );
      }

      const first = await getRelationshipsListPage(task, '?direction=in');
      const second = await getRelationshipsListPage(
         task,
         `?direction=in&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
      );

      expect(first.relationships).toHaveLength(PAGE_SIZE);
      expect(first.nextCursor).not.toBeNull();
      expect(second.relationships).toHaveLength(1);
      expect(second.nextCursor).toBeNull();
      expect(
         [...first.relationships, ...second.relationships].map(
            (item) => item.id,
         ),
      ).toEqual([...made].reverse());
   });

   it('returns only the relationships of the type asked for', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');
      const task = await registerNewEntity(owner, 'A task', TASKS, 'task');
      const violation = await relateEntities(note, task, { type: 'violates' });
      await relateEntities(note, task, { type: 'exception-to' });
      await relateEntities(note, task);

      const { relationships } = await getRelationshipsListPage(
         note,
         '?type=violates',
      );

      expect(relationships.map((item) => item.id)).toEqual([violation]);
   });

   it('shows a locked relationship by name, type and status only, while the source stays readable', async () => {
      signInAs(revoked);
      const note = await registerNewEntity(revoked, 'My note', NOTES, 'note');
      const task = await registerNewEntity(
         revoked,
         'Secret task',
         TASKS,
         'task',
      );
      await relateEntities(note, task, { label: 'Why' });
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships).toHaveLength(1);
      expect(relationships[0]).toMatchObject({
         label: 'Why',
         state: 'locked',
         relatedEntity: {
            id: task,
            provider: TASKS,
            type: 'task',
            displayName: 'Secret task',
            status: 'active',
         },
      });
      // Nothing but the index's own fields: no content, version or revision
      expect(Object.keys(relationships[0]?.relatedEntity ?? {}).sort()).toEqual(
         ['displayName', 'id', 'provider', 'status', 'type'],
      );
   });

   it('shows a relationship to a deleted entity as deleted', async () => {
      signInAs(owner);
      const note = await registerNewEntity(
         owner,
         'Keeps pointing',
         NOTES,
         'note',
      );
      const task = await registerNewEntity(owner, 'Gone', TASKS, 'task');
      await relateEntities(note, task);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${task}`;

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships).toHaveLength(1);
      expect(relationships[0]).toMatchObject({
         state: 'deleted',
         relatedEntity: { id: task, displayName: 'Gone' },
      });
   });

   it('leaves out a relationship that was deleted', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');
      const task = await registerNewEntity(owner, 'A task', TASKS, 'task');
      const id = await relateEntities(note, task);
      await testAdminDb`UPDATE relationships SET deleted_at = now() WHERE id = ${id}`;

      expect((await getRelationshipsListPage(note)).relationships).toEqual([]);
   });

   it('answers not_found for another user’s entity, a missing one, a deleted one and an id that is no uuid', async () => {
      signInAs(owner);
      const foreign = await registerNewEntity(
         stranger,
         'Not yours',
         NOTES,
         'note',
      );
      const deleted = await registerNewEntity(owner, 'Deleted', NOTES, 'note');
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${deleted}`;

      for (const id of [foreign, randomUUID(), deleted, 'not-a-uuid']) {
         const response = await listRelationships(id);

         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });

   it('answers 400 for a direction or a type that is not valid', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');

      for (const query of ['?direction=sideways', '?type=']) {
         const response = await listRelationships(note, query);

         expect(response.status).toBe(400);
         expect(await response.json()).toMatchObject({
            code: 'validation_failed',
         });
      }
   });

   it('answers 400 for a cursor it didn’t make', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'A note', NOTES, 'note');
      const versionsCursor = Buffer.from('{"before":3}').toString('base64url');

      for (const cursor of ['not-a-cursor', versionsCursor, '']) {
         const response = await listRelationships(
            note,
            `?cursor=${encodeURIComponent(cursor)}`,
         );

         expect(response.status).toBe(400);
         expect(await response.json()).toEqual({ code: 'invalid_cursor' });
      }
   });
});
```

### Step 6.7 — rename `relation type` to `relationship type` (history)

Pratik renamed the vocabulary before this segment: one noun, `relationship`, because `relation` clashes with Postgres and Drizzle's `relations`, and `link` clashes with Tiptap's `Link` mark, `next/link` and `LinkableTypeServer` ([[D277]]). The code on this page already has the new names. The SQL he ran is in [History: the two renames](#history-the-two-renames).

### The exit check

The brief's step 6, line by line, each with the test that proves it:

| Brief line                                                       | Test                                                                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A note links to a task with a label and a type                   | `create-relationship.test.ts`: "links a note to a task with a label and a type, snapshotting the target"                              |
| A retried create with the same key returns the same relationship | "replays the stored relationship when a key is retried, writing one row and one event"                                                |
| A reference cycle is refused, an association cycle is not        | "refuses a reference that would close a loop, whatever the two types"; "allows an association back along a reference, and a loop of associations" |
| Revoking `sandbox-tasks` makes the relationship `locked`         | `list-relationships.test.ts`: "shows a locked relationship…"; `create-relationship.test.ts`: "answers locked when the caller lacks the target type’s entitlement" |
| The locked response has name, type and status and no content     | the same list test checks the exact keys of `relatedEntity`                                                                           |
| Backlinks page correctly                                         | "pages backlinks with no gap and no repeat, until nextCursor is null"                                                                 |
| A deprecated type is refused                                     | "refuses a deprecated type"                                                                                                           |
| Retyping `violates` to `exception-to` keeps the id, moves the snapshot, and is `cycle` when it closes a loop | `update-relationship.test.ts`: "retypes an association to a reference, keeping the id and moving the snapshot"; "refuses a retype that would close a reference loop" |
| `type=violates` returns only violations                          | "returns only the relationships of the type asked for"                                                                                |
| Another user's ids are `not_found`                               | each of the three files has a case                                                                                                    |

### Verify segment 6

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
pnpm prettier:check
```

Expected: core 41; **synergy 81** (10 list cases; Pratik's count was 82); notes 6; tasks 6. Unit: core gains 2 (`parseQueryParams`).

**Prove the paging test can fail.** In `listRelationships`, change the cursor comparison `<` to `<=`. The test "pages backlinks with no gap and no repeat" must fail with "expected length 1 but got 2". Change it back.

Pratik opened the code PR here: `feat(synergy): relationships, relationship types and cycle check`. Segment 7 followed on the same branch, before the merge.

---

## Segment 7 — a repeated id never answers 500

**Goal:** a create that repeats a client-generated `id`, with or without an `Idempotency-Key`, answers with the existing row's response or a 409, never 500. It covers notes, tasks and relationships. It closes the open item from lesson 5.

Decisions ([[D272]]):

1. A repeat with the same content answers **201** with the stored row (the status of the first create). Other content, a deleted row and another user's row all answer **409 `id_in_use`** with the same body, so a caller learns "taken" and nothing more. The exact code stays on purpose: the status already says "taken", and a rate limit on failed creates (an open item) is the real defence against probing.
2. **One helper in core**, `createOrReplay`, called from the **handlers**, which hold the user lock through the guard. The repository only refuses a taken id (`ON CONFLICT DO NOTHING`, then `id_in_use`), so a provider that forgets the helper gets a safe 409, never a duplicate. A replay checks nothing else (no entitlement, no type status), because it changes nothing.
3. `ON CONFLICT DO NOTHING` says "a row has this key", never whose or in which state. The primary key stays `id` alone: every reference in Sidekick points at `id`, and a composite `(user_id, id)` would not conflict across users.
4. **jsonb rule** ([[D278]]): every jsonb column is read through one mapper (`toNote`) that parses with the contracts schema. No `as` cast on a database value, and no `$type<>()` in place of a check.
5. **A test earns its place by failing for a mistake no other test catches.** Check it by planting the mistake. `matches` compares the current stored row, so a repeat of a create after an edit is 409.

### Step 7.1 — the error code

`ID_IN_USE` (`'id_in_use'`, 409) is already in `packages/platform/synergy/src/contracts/errors.ts` from step 4.4.

### Step 7.2 — `registerEntity` refuses a taken id

In `packages/platform/synergy/src/repository/entities.ts`, `registerEntity` inserts with `.onConflictDoNothing({ target: entityIndex.id })` and throws `id_in_use` when no row comes back:

```ts
/**
 * Creates an entity's index row. The provider calls it in the same transaction
 * that inserts its own row. Throws SynergyError `id_in_use` if the id is taken,
 * by a live entity, a deleted one or another user's: the provider decides
 * beforehand whether a repeated create is a replay.
 */
export const registerEntity = withUserLock(
   async function registerEntityMutation(
      tx,
      payload: RegisterEntityPayload,
   ): Promise<EntityIndexRow> {
      // A plain insert on a taken id fails the whole transaction (Postgres
      // aborts it), so the conflict must be a normal result: zero rows back.
      // That also covers an id that is a tombstone or another user's.
      const [entity] = await tx
         .insert(entityIndex)
         .values({
            id: payload.id,
            provider: payload.provider,
            type: payload.type,
            displayName: payload.displayName,
            title: payload.title,
            ...toActorColumns(payload.actor),
            userId: currentUserId,
         })
         .onConflictDoNothing({ target: entityIndex.id })
         .returning();

      if (!entity) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      // Version 1 is a version too: the log starts at creation, so the history
      // is complete without the API or the UI adding the first entry
      await tx.insert(versionLog).values({
         userId: currentUserId,
         entityId: entity.id,
         version: entity.version,
         ...toActorColumns(payload.actor),
      });

      await recordEvent(tx, {
         kind: 'entity.created',
         subjectId: entity.id,
         actor: payload.actor,
         payload: { provider: entity.provider, type: entity.type },
      });

      return entity;
   },
);
```

Add this `describe` to `packages/platform/synergy/tests/integration/entities.test.ts`, after the `registerEntity and saveEntityContent` describe:

```ts
describe('registerEntity with a taken id', () => {
   function register(userId: string, id: string, displayName: string) {
      return withRLS(userId, (tx) =>
         registerEntity(tx, {
            id,
            provider: 'sandbox-notes',
            type: 'note',
            displayName,
            actor: { kind: 'human', id: userId },
         }),
      );
   }

   // Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
   async function storedDisplayName(id: string) {
      const [row] = await testAdminDb`
         SELECT display_name FROM entity_index WHERE id = ${id}
      `;

      return row?.display_name;
   }

   it('refuses the id of its own live entity and changes nothing', async () => {
      const id = await newEntity();

      await expect(register(userA, id, 'Other')).rejects.toMatchObject({
         code: 'id_in_use',
      });
      expect(await storedDisplayName(id)).toBe('A note');
   });

   it("refuses another user's id the same way", async () => {
      const id = await newEntity();

      await expect(register(userB, id, 'Other')).rejects.toMatchObject({
         code: 'id_in_use',
      });
      expect(await storedDisplayName(id)).toBe('A note');
   });

   it('refuses the id of a deleted entity', async () => {
      const id = await newEntity();
      await testAdminDb`
         UPDATE entity_index SET deleted_at = now() WHERE id = ${id}
      `;

      await expect(register(userA, id, 'Other')).rejects.toMatchObject({
         code: 'id_in_use',
      });
      expect(await storedDisplayName(id)).toBe('A note');
   });
});
```

### Step 7.3 — the helper in core

`packages/foundation/core/src/api/create-or-replay.ts`:

```ts
/** The outcome of createOrReplay: the row to answer with, or a conflict */
export type CreateOrReplayResult<Row> = { ok: true; row: Row } | { ok: false };

/** What createOrReplay needs to decide, and to create when it must */
export interface CreateOrReplayOptions<Row> {
   /** Reads the caller's row for the client's id, or `undefined` if there is none */
   find: () => Promise<Row | undefined>;
   /** Whether the row found is what this request would create */
   matches: (existing: Row) => boolean;
   /** The normal create path. Runs only when `find` found nothing. */
   create: () => Promise<Row>;
}

/**
 * Makes a create with a client-generated id safe to repeat (D272):
 * 1. nothing has the id: create it;
 * 2. a row has it and is what this request would create: return that row,
 *    writing nothing (a retry of a lost response);
 * 3. a row has it and is something else: a conflict, which the caller turns
 *    into its own error response.
 *
 * It knows nothing about tables or HTTP: the caller supplies the three steps.
 * The caller must hold the user's lock (`lockUser`), so that two requests of
 * one user can't both find nothing and both create.
 */
export async function createOrReplay<Row>(
   options: CreateOrReplayOptions<Row>,
): Promise<CreateOrReplayResult<Row>> {
   const existing = await options.find();

   if (existing === undefined) {
      return { ok: true, row: await options.create() };
   }

   return options.matches(existing)
      ? { ok: true, row: existing }
      : { ok: false };
}
```

`packages/foundation/core/src/api/create-or-replay.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';

import { createOrReplay } from './create-or-replay';

interface Item {
   id: string;
   title: string;
}

const STORED: Item = { id: 'a', title: 'First' };

describe('createOrReplay', () => {
   it('creates when nothing has id', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => undefined,
         matches: () => false,
         create,
      });

      expect(result).toEqual({ ok: true, row: STORED });
      expect(create).toHaveBeenCalledOnce();
   });

   it('returns the existing row, and creates nothing, when it matches', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => STORED,
         matches: (existing) => existing.id === 'a',
         create,
      });

      expect(result).toEqual({ ok: true, row: STORED });
      expect(create).not.toHaveBeenCalled();
   });

   it('reports a conflict, and creates nothing, when the row is something else', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => STORED,
         matches: (existing) => existing.id === 'b',
         create,
      });

      expect(result).toEqual({ ok: false });
      expect(create).not.toHaveBeenCalled();
   });
});
```

It is exported from `@sidekick/core/api`; the export is in the diff shown in step 6.1.

> **How:** the helper returns `{ ok: true, row }` or `{ ok: false }` and knows no database and no Synergy type. The caller turns `{ ok: false }` into `createSynergyErrorResponse(new SynergyError(ID_IN_USE))`. That line now exists three times (notes, tasks, relationships); the rule of three says a shared one-liner may follow.

### Step 7.4 — notes and tasks

The notes provider reads its jsonb `body` through `toNote`; a create is repeat-safe. In `packages/features/_sandbox/notes/src/server.ts`:

```ts
interface NoteRow extends InferSelectModel<typeof sandboxNotes> {}

/** The API's note from a stored row. The body is jsonb (`unknown`), so it is parsed, not cast. */
function toNote(row: NoteRow, contentSeq: number): Note {
   return {
      id: row.id,
      title: row.title,
      body: noteBodySchema.parse(row.body),
      contentSeq,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Reads the caller's live note for an id, as the API returns it. Row-level
 * security hides other users' notes and deleted ones, so all three look the
 * same: `undefined`.
 */
async function findNote(tx: RlsTx, id: string): Promise<Note | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxNotes)
      .where(eq(sandboxNotes.id, id));

   if (!row || !entity) {
      return undefined;
   }

   return toNote(row, entity.contentSeq);
}

/** Registers the note's entity with Synergy and inserts the note */
async function insertNote(
   tx: RlsTx,
   caller: ApiCaller,
   request: CreateNoteRequest,
): Promise<Note> {
   const { id, title, body } = request;

   // Order of operations, synergy's registerEntity or entity's own mutation,
   // doesn't matter for correctness: any error response or throw rolls
   // back both writes (D268).
   const registeredEntity = await registerEntity(tx, {
      id,
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.NOTE,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const insertedNote = requireRow(
      await tx
         .insert(sandboxNotes)
         .values({
            id,
            userId: caller.userId,
            title,
            body,
         })
         .returning(),
   );

   return toNote(insertedNote, registeredEntity.contentSeq);
}

/**
 * `POST /api/sandbox/notes`: creates a note and registers its entity with
 * Synergy, in the guard's transaction. Answers 201 with the note.
 *
 * Repeat-safe (D272): a repeated id with the same title and body answers 201
 * with the stored note and writes nothing; any other repeated id answers 409
 * `id_in_use`.
 */
export const createNote: ApiHandler = async function createNote({
   tx,
   caller,
   req,
}) {
   const parsed = await parseRequestBody(req, createNoteRequestSchema);
   if (!parsed.ok) {
      return parsed.response;
   }
   const { id, title, body } = parsed.data;

   try {
      const result = await createOrReplay({
         find: () => findNote(tx, id),
         matches: (existing) =>
            existing.title === title && isDeepStrictEqual(existing.body, body),
         create: () => insertNote(tx, caller, parsed.data),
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

/**
 * `PUT /api/sandbox/notes/:id`: saves a note's title and body and bumps its
 * entity in Synergy. Answers 200 with the note, 404 when there's no such note
 * for the caller, or 409 `stale_content` when someone saved since the
 * editor's baseline.
 */
export const saveNote: ApiHandler<NoteRouteParams> = async function saveNote({
   tx,
   params,
   req,
   caller,
}) {
   // An id that isn't a uuid can't name a note: not found, never a 500
   const { id } = params;

   if (z.uuid().safeParse(id).error) {
      return createErrorResponse(
         SYNERGY_ERROR_CODE.NOT_FOUND,
         HTTP_STATUS.NOT_FOUND,
      );
   }

   const parsed = await parseRequestBody(req, saveNoteRequestSchema);
   if (!parsed.ok) {
      return parsed.response;
   }

   const { title, body, baselineContentSeq, bump, changeNote } = parsed.data;

   let updatedContentSeq: number;
   try {
      const entity = await saveEntityContent(tx, {
         id,
         baselineContentSeq,
         bump,
         changeNote,
         displayName: title,
         title,
         actor: identifyActor(caller),
      });

      updatedContentSeq = entity.contentSeq;
   } catch (error) {
      return createSynergyErrorResponse(error);
   }

   const [updatedRow] = await tx
      .update(sandboxNotes)
      .set({
         title,
         body,
         updatedAt: sql`now()`,
      })
      .where(eq(sandboxNotes.id, id))
      .returning();

   // The entity is live but the note isn't: answer not found, and the
   // rollback (D268) undoes the entity's bump
   if (!updatedRow) {
      return createErrorResponse(
         SYNERGY_ERROR_CODE.NOT_FOUND,
         HTTP_STATUS.NOT_FOUND,
      );
   }

   return Response.json(toNote(updatedRow, updatedContentSeq), {
      status: HTTP_STATUS.OK,
   });
};
```

The tasks provider follows the same pattern (Pratik asked the coach to write this one). In `packages/features/_sandbox/tasks/src/server.ts`:

```ts
interface TaskRow extends InferSelectModel<typeof sandboxTasks> {}

/** The API's task from a stored row and its entity's content_seq */
function toTask(row: TaskRow, contentSeq: number): Task {
   return {
      id: row.id,
      title: row.title,
      done: row.done,
      contentSeq,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Reads the caller's live task for an id, as the API returns it. Row-level
 * security hides other users' tasks and deleted ones, so all three look the
 * same: `undefined`.
 */
async function findTask(tx: RlsTx, id: string): Promise<Task | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxTasks)
      .where(eq(sandboxTasks.id, id));

   if (!row || !entity) {
      return undefined;
   }

   return toTask(row, entity.contentSeq);
}

/** Registers the task's entity with Synergy and inserts the task */
async function insertTask(
   tx: RlsTx,
   caller: ApiCaller,
   request: CreateTaskRequest,
): Promise<Task> {
   const { id, title, done } = request;

   // Order of operations, synergy's registerEntity or entity's own mutation,
   // doesn't matter for correctness: any error response or throw rolls
   // back both writes (D268).
   const registeredEntity = await registerEntity(tx, {
      id,
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.TASK,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const insertedTask = requireRow(
      await tx
         .insert(sandboxTasks)
         .values({
            id,
            userId: caller.userId,
            title,
            done,
         })
         .returning(),
   );

   return toTask(insertedTask, registeredEntity.contentSeq);
}

/**
 * `POST /api/sandbox/tasks`: creates a task and registers its entity with
 * Synergy, in the guard's transaction. Answers 201 with the task.
 *
 * Repeat-safe (D272): a repeated id with the same title and done flag answers
 * 201 with the stored task and writes nothing; any other repeated id answers
 * 409 `id_in_use`.
 */
export const createTask: ApiHandler = async function createTask({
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

/**
 * `PUT /api/sandbox/tasks/:id`: saves a task's title and done flag and bumps its
 * entity in Synergy. Answers 200 with the task, 404 when there's no such task
 * for the caller, or 409 `stale_content` when someone saved since the
 * editor's baseline.
 */
export const saveTask: ApiHandler<TaskRouteParams> = async function saveTask({
   tx,
   params,
   req,
   caller,
}) {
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

   const { title, done, baselineContentSeq, bump, changeNote } = parsed.data;

   let updatedContentSeq: number;
   try {
      const entity = await saveEntityContent(tx, {
         id,
         baselineContentSeq,
         bump,
         changeNote,
         displayName: title,
         title,
         actor: identifyActor(caller),
      });

      updatedContentSeq = entity.contentSeq;
   } catch (error) {
      return createSynergyErrorResponse(error);
   }

   const [updatedRow] = await tx
      .update(sandboxTasks)
      .set({
         title,
         done,
         updatedAt: sql`now()`,
      })
      .where(eq(sandboxTasks.id, id))
      .returning();

   // The entity is live but the task isn't: answer not found, and the
   // rollback (D268) undoes the entity's bump
   if (!updatedRow) {
      return createErrorResponse(
         SYNERGY_ERROR_CODE.NOT_FOUND,
         HTTP_STATUS.NOT_FOUND,
      );
   }

   return Response.json(toTask(updatedRow, updatedContentSeq), {
      status: HTTP_STATUS.OK,
   });
};
```

The tests. `packages/features/_sandbox/notes/tests/integration/notes.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { ENTITY_TYPE, FEATURE_KEY } from '../../src';
import { noteSchema } from '../../src/contracts';
import { createNote, saveNote } from '../../src/server';
import { signInAs } from '../helpers';

// Proves the notes routes end to end: the real guard, handlers, Synergy and
// database, with only the Supabase session faked (see signInAs). Runs inside
// pnpm test:integration, on a database built from every package's migrations.
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const otherEntitled = randomUUID();
const notEntitled = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createNote, { feature: FEATURE_KEY, lockUser: true });
const PUT = withApiGuard(saveNote, { feature: FEATURE_KEY, lockUser: true });

const NOTE_BODY = { type: 'doc', content: [{ type: 'paragraph' }] };

function create(id: string, title = 'First note', body: object = NOTE_BODY) {
   return POST(
      new Request('http://localhost/api/sandbox/notes', {
         method: 'POST',
         body: JSON.stringify({ id, title, body }),
      }),
      NO_ROUTE_CONTEXT,
   );
}

function save(id: string, title: string, baselineContentSeq: number) {
   return PUT(
      new Request(`http://localhost/api/sandbox/notes/${id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title,
            body: NOTE_BODY,
            baselineContentSeq,
         }),
      }),
      { params: Promise.resolve({ id }) },
   );
}

// Reads as postgres too: the kinds of the entity's events, in the order they were written
async function eventKinds(noteId: string): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${noteId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedNote(id: string) {
   const [row] = await testAdminDb`
      SELECT 
         notes.title, 
         entity.provider, 
         entity.type, 
         entity.content_seq,
         entity.display_name,
         entity.title AS entity_title,
         entity.actor_kind,
         entity.actor_id
      FROM 
         sandbox_notes notes JOIN entity_index entity 
      ON
         notes.id = entity.id
      WHERE
         notes.id = ${id}
   `;

   return row;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO
         auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${otherEntitled}, 'entitled@example.com'),
         (${notEntitled}, 'not_entitled@example.com')
   `;

   await testAdminDb`
      INSERT INTO
         user_feature_entitlements
         (user_id, feature_key)
      VALUES
         (${owner}, ${FEATURE_KEY}),
         (${otherEntitled}, ${FEATURE_KEY})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('notes routes', () => {
   it('creates a note and registers it with Synergy as a sandbox note', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await create(id);

      expect(response.status).toBe(201);
      const note = noteSchema.parse(await response.json());
      expect(note).toMatchObject({ id, title: 'First note', contentSeq: 0 });
      expect(await storedNote(id)).toEqual({
         title: 'First note',
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.NOTE,
         content_seq: 0,
         // Synergy shows the provider's title, and records who created it
         display_name: 'First note',
         entity_title: 'First note',
         actor_kind: 'human',
         actor_id: owner,
      });
   });

   it('answers a repeated create with the same note and writes nothing more', async () => {
      signInAs(owner);
      const id = randomUUID();

      const first = await create(id);
      const again = await create(id);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });

   it('refuses a repeated id with other content with 409 and changes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      const otherTitle = await create(id, 'Other title');
      const otherBody = await create(id, 'First note', {
         type: 'doc',
         content: [{ type: 'heading' }],
      });

      expect([otherTitle.status, otherBody.status]).toEqual([409, 409]);
      expect(await otherTitle.json()).toEqual({ code: 'id_in_use' });
      expect(await storedNote(id)).toMatchObject({ title: 'First note' });
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });

   it('refuses a repeat of the first create once the note was edited', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await save(id, 'Edited', 0);

      const again = await create(id);

      expect(again.status).toBe(409);
      expect(await storedNote(id)).toMatchObject({ title: 'Edited' });
   });

   it("answers 409 for another user's id, with the same body as other content", async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);
      const response = await create(id);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await storedNote(id)).toMatchObject({ actor_id: owner });
   });

   it('answers 409 for the id of a deleted note', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await testAdminDb`UPDATE sandbox_notes SET deleted_at = now() WHERE id = ${id}`;
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      const again = await create(id);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });

   it('saves from the current baseline and moves content_seq', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      const response = await save(id, 'Edited', 0);

      expect(response.status).toBe(200);
      expect(noteSchema.parse(await response.json()).contentSeq).toBe(1);
      expect(await storedNote(id)).toMatchObject({
         title: 'Edited',
         display_name: 'Edited',
         content_seq: 1,
      });
   });

   it('refuses a stale save with 409 and writes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await save(id, 'First tab', 0);

      // The second tab still started from 0
      const response = await save(id, 'Second tab', 0);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'stale_content' });
      expect(await storedNote(id)).toMatchObject({
         title: 'First tab',
         content_seq: 1,
      });
   });

   it('refuses a user without the feature with 403 and writes nothing', async () => {
      signInAs(notEntitled);
      const id = randomUUID();

      const response = await create(id);

      expect(response.status).toBe(403);
      expect(await storedNote(id)).toBeUndefined();
   });

   it('answers 404 for another user’s note, the same as a missing one', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);
      const response = await save(id, 'Not mine', 0);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
      expect(await storedNote(id)).toMatchObject({ title: 'First note' });
   });

   it('answers 400 for invalid input and writes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await create(id, '   ');

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['title'] }],
      });
      expect(await storedNote(id)).toBeUndefined();
   });
});
```

`packages/features/_sandbox/tasks/tests/integration/tasks.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { ENTITY_TYPE, FEATURE_KEY } from '../../src';
import { taskSchema } from '../../src/contracts';
import { createTask, saveTask } from '../../src/server';
import { signInAs } from '../helpers';

// Proves the tasks routes end to end: the real guard, handlers, Synergy and
// database, with only the Supabase session faked (see signInAs). Runs inside
// pnpm test:integration, on a database built from every package's migrations.
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const otherEntitled = randomUUID();
const notEntitled = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createTask, { feature: FEATURE_KEY, lockUser: true });
const PUT = withApiGuard(saveTask, { feature: FEATURE_KEY, lockUser: true });

function create(id: string, title = 'First task', done = false) {
   return POST(
      new Request('http://localhost/api/sandbox/tasks', {
         method: 'POST',
         body: JSON.stringify({ id, title, done }),
      }),
      NO_ROUTE_CONTEXT,
   );
}

function save(
   id: string,
   title: string,
   done: boolean,
   baselineContentSeq: number,
) {
   return PUT(
      new Request(`http://localhost/api/sandbox/tasks/${id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title,
            done,
            baselineContentSeq,
         }),
      }),
      { params: Promise.resolve({ id }) },
   );
}

// Reads as postgres too: the kinds of the entity's events, in the order they were written
async function eventKinds(taskId: string): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${taskId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedTask(id: string) {
   const [row] = await testAdminDb`
      SELECT 
         tasks.title,
         tasks.done, 
         entity.provider, 
         entity.type, 
         entity.content_seq,
         entity.display_name,
         entity.title AS entity_title,
         entity.actor_kind,
         entity.actor_id
      FROM 
         sandbox_tasks tasks JOIN entity_index entity 
      ON
         tasks.id = entity.id
      WHERE
         tasks.id = ${id}
   `;

   return row;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO
         auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${otherEntitled}, 'entitled@example.com'),
         (${notEntitled}, 'not_entitled@example.com')
   `;

   await testAdminDb`
      INSERT INTO
         user_feature_entitlements
         (user_id, feature_key)
      VALUES
         (${owner}, ${FEATURE_KEY}),
         (${otherEntitled}, ${FEATURE_KEY})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('tasks routes', () => {
   it('creates a task and registers it with Synergy as a sandbox task', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await create(id);

      expect(response.status).toBe(201);
      const task = taskSchema.parse(await response.json());
      expect(task).toMatchObject({
         id,
         title: 'First task',
         done: false,
         contentSeq: 0,
      });
      expect(await storedTask(id)).toEqual({
         title: 'First task',
         done: false,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.TASK,
         content_seq: 0,
         // Synergy shows the provider's title, and records who created it
         display_name: 'First task',
         entity_title: 'First task',
         actor_kind: 'human',
         actor_id: owner,
      });
   });

   it('answers a repeated create with the same task and writes nothing more', async () => {
      signInAs(owner);
      const id = randomUUID();

      const first = await create(id);
      const again = await create(id);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });

   it('refuses a repeated id with other content with 409 and changes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      const otherTitle = await create(id, 'Other title');
      const otherDone = await create(id, 'First task', true);

      expect([otherTitle.status, otherDone.status]).toEqual([409, 409]);
      expect(await otherTitle.json()).toEqual({ code: 'id_in_use' });
      expect(await storedTask(id)).toMatchObject({
         title: 'First task',
         done: false,
      });
      expect(await eventKinds(id)).toEqual(['entity.created']);
   });

   it('refuses a repeat of the first create once the task was edited', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await save(id, 'First task', true, 0);

      const again = await create(id);

      expect(again.status).toBe(409);
      expect(await storedTask(id)).toMatchObject({ done: true });
   });

   it("answers 409 for another user's id, with the same body as other content", async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);
      const response = await create(id);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await storedTask(id)).toMatchObject({ actor_id: owner });
   });

   it('answers 409 for the id of a deleted task', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await testAdminDb`UPDATE sandbox_tasks SET deleted_at = now() WHERE id = ${id}`;
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      const again = await create(id);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });

   it('saves from the current baseline and moves content_seq', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      const response = await save(id, 'Edited', true, 0);

      expect(response.status).toBe(200);
      expect(taskSchema.parse(await response.json()).contentSeq).toBe(1);
      expect(await storedTask(id)).toMatchObject({
         title: 'Edited',
         display_name: 'Edited',
         done: true,
         content_seq: 1,
      });
   });

   it('refuses a stale save with 409 and writes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);
      await save(id, 'First tab', true, 0);

      // The second tab still started from 0
      const response = await save(id, 'Second tab', true, 0);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'stale_content' });
      expect(await storedTask(id)).toMatchObject({
         title: 'First tab',
         content_seq: 1,
      });
   });

   it('refuses a user without the feature with 403 and writes nothing', async () => {
      signInAs(notEntitled);
      const id = randomUUID();

      const response = await create(id);

      expect(response.status).toBe(403);
      expect(await storedTask(id)).toBeUndefined();
   });

   it('answers 404 for another user’s task, the same as a missing one', async () => {
      signInAs(owner);
      const id = randomUUID();
      await create(id);

      signInAs(otherEntitled);
      const response = await save(id, 'Not mine', true, 0);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
      expect(await storedTask(id)).toMatchObject({ title: 'First task' });
   });

   it('answers 400 for invalid input and writes nothing', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await create(id, '   ');

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['title'] }],
      });
      expect(await storedTask(id)).toBeUndefined();
   });
});
```

> **Caught in review:** dead code left after a `catch` (neither typecheck nor lint flags it), and a missing `[ ]` in `const [createdRow] = await …returning()`. An array is always truthy, so the `id_in_use` check never fired; typecheck named the line.

### Step 7.5 — relationships

The handler of step 4.6 already holds the `createOrReplay` call; read it again with this in mind: it runs after the `Idempotency-Key` path, and `matches` is "live, attached, same `fromId`, `toId`, `type` (default `untyped`) and `label ?? null`". The repository's `.onConflictDoNothing({ target: relationships.id })` is the fallback for ids the handler cannot see.

Work test-first: write the cases, watch them fail, then make the handler pass. Add these cases to the end of `packages/platform/synergy/tests/integration/create-relationship.test.ts`, inside the `describe`, after the case "answers 400 for a body that is not valid":

```ts
   it('answers a repeated id with the same relationship and writes nothing more', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = {
         id: randomUUID(),
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
      };

      const first = await create(body);
      const again = await create(body);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await relationshipRows(body.id)).toHaveLength(1);
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('replays a repeat that left the type and label out', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };

      const first = await create(body);
      const again = await create(body);

      expect([first.status, again.status]).toEqual([201, 201]);
      expect(await again.json()).toEqual(await first.json());
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('refuses a repeated id with other content with 409 and changes nothing', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const otherTask = await newEntity(owner, TASKS, 'task');
      const body = {
         id: randomUUID(),
         fromId: note,
         toId: task,
         type: 'violates',
         label: 'Breaks the rule',
      };
      await create(body);

      const otherLabel = await create({ ...body, label: 'Other label' });
      const otherType = await create({ ...body, type: 'exception-to' });
      const otherTarget = await create({ ...body, toId: otherTask });

      expect(
         [otherLabel, otherType, otherTarget].map(
            (response) => response.status,
         ),
      ).toEqual([409, 409, 409]);
      expect(await otherLabel.json()).toEqual({ code: 'id_in_use' });
      expect(await relationshipRows(body.id)).toMatchObject([
         { to_id: task, type: 'violates', label: 'Breaks the rule' },
      ]);
      expect(await relationshipEvents(body.id)).toHaveLength(1);
   });

   it('refuses a repeat once the relationship is no longer attached', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      await create(body);
      await testAdminDb`
         UPDATE relationships SET attached = false, mentioned = true WHERE id = ${body.id}
      `;

      const again = await create(body);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });

   it("answers 409 for another user's id, with the same body as other content", async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      await create(body);

      signInAs(stranger);
      const strangerNote = await newEntity(stranger);
      const strangerOtherNote = await newEntity(stranger);
      const response = await create({
         id: body.id,
         fromId: strangerNote,
         toId: strangerOtherNote,
      });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'id_in_use' });
      expect(await relationshipRows(body.id)).toMatchObject([
         { user_id: owner },
      ]);
   });

   it('answers 409 for the id of a deleted relationship', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const body = { id: randomUUID(), fromId: note, toId: task };
      await create(body);
      await testAdminDb`UPDATE relationships SET deleted_at = now() WHERE id = ${body.id}`;

      const again = await create(body);

      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ code: 'id_in_use' });
   });
```

### Step 7.6 — the final import blocks

The two biggest files, as merged (your editor writes most of these):

```ts
import { randomUUID } from 'node:crypto';

import { and, desc, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { decideRelationshipState } from '../api/relationship-state';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type {
   RelationshipDirection,
   UpdateRelationshipRequest,
} from '../contracts/relationship';
import { entityIndex } from '../db/schema/entity-index';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { currentUserId, toActorColumns, type Actor } from './actor';
import { wouldCloseCycle } from './cycle-check';
import { getEntity, type EntityIndexRow } from './entities';
import { SynergyError } from './errors';
import { recordEvent, recordEvents } from './outbox';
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

```ts
import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { createRelationshipRequestSchema } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { SynergyError } from '../repository/errors';
import {
   findStoredResponse,
   saveStoredResponse,
} from '../repository/idempotency';
import {
   createRelationship,
   getRelationship,
} from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { hashRequest, readIdempotencyKey } from './idempotency';
import { toRelationship } from './relationship';
```

### Verify segment 7

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm test:integration --output-logs=errors-only
pnpm prettier:check
```

Expected, the end of the lesson: integration **core 41, synergy 90, sandbox-notes 11, sandbox-tasks 11**. Synergy gains 3 (`registerEntity`) and 6 (relationship repeats) over segment 6's 81 (Pratik's was 82 with the old 500 case, which this segment replaced). Unit: core gains 3. `pnpm turbo typecheck lint test build --force` runs 35 tasks.

**Plant mistakes and watch the tests fail.** Each must fail the tests named:

| Plant                                                  | Fails                                                    |
| ------------------------------------------------------ | -------------------------------------------------------- |
| remove `.onConflictDoNothing` from `registerEntity`    | 3 `registerEntity` cases and 1 relationship case         |
| force `matches` to `true` (notes, tasks)               | 2 cases per provider                                     |
| drop `?? null` from the relationship `matches`         | only "replays a repeat that left the type and label out" |
| drop `existing.attached` from `matches`                | only "refuses a repeat once the relationship is no longer attached" |

---

## History: the two renames

You wrote the final names from the start. Pratik did not, so the merged repo has two more migrations. If a database already ran the old names, these two bring it to the same schema.

`packages/platform/synergy/src/db/migrations/0015_rename_cited_to_attached.sql` (the flag; run in segment 4):

```sql
ALTER TABLE "relationships" RENAME COLUMN "cited" TO "attached";--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "relationships" DROP CONSTRAINT "relationships_live_check";--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted'));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_live_check" CHECK ("relationships"."deleted_at" IS NOT NULL OR "relationships"."attached" OR "relationships"."mentioned");
```

`packages/platform/synergy/src/db/migrations/0017_rename_relation_types_to_relationship_types.sql` (the vocabulary; run in segment 6):

```sql
ALTER TABLE "relation_types" RENAME TO "relationship_types";--> statement-breakpoint
ALTER TABLE "relationship_types" RENAME CONSTRAINT "relation_types_pkey" TO "relationship_types_pkey";--> statement-breakpoint
ALTER TABLE "relationship_types" DROP CONSTRAINT "relation_types_kind_check";--> statement-breakpoint
ALTER TABLE "relationship_types" DROP CONSTRAINT "relation_types_status_check";--> statement-breakpoint
ALTER TABLE "relationships" DROP CONSTRAINT "relationships_type_relation_types_source_key_fk";
--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_type_relationship_types_source_key_fk" FOREIGN KEY ("type") REFERENCES "public"."relationship_types"("source_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationship_types" ADD CONSTRAINT "relationship_types_kind_check" CHECK ("relationship_types"."kind" IN ('reference', 'association'));--> statement-breakpoint
ALTER TABLE "relationship_types" ADD CONSTRAINT "relationship_types_status_check" CHECK ("relationship_types"."status" IN 
        ('active', 'deprecated'));--> statement-breakpoint
ALTER POLICY "relation_types_read_all" ON "relationship_types" RENAME TO "relationship_types_read_all";
```

`drizzle-kit generate` asks an interactive question for a rename. Turbo does not pass the keyboard to the prompt, so arrow keys print characters. Run `drizzle-kit` directly from `packages/platform/synergy`:

```bash
cd packages/platform/synergy
pnpm exec dotenv -e ../../../.env.local -- drizzle-kit generate --name=<name>
```

After you generate a rename, run it again: `drizzle-kit` must answer "No schema changes". In the merged repo the migration numbers are `0013` types, `0014` relationships, `0015` rename to `attached`, `0016` idempotency keys, `0017` rename to `relationship_types`. Dev is migrated through `0017`.

## After the lesson

1. Pratik commits and pushes to `feat/synergy/links`. CI runs `prettier:check`, `check:content`, `lint`, `typecheck`, `build`, `test`, then `test:integration`.
2. The squash-merged PR is [sidekick#80](https://github.com/mehtapratik/sidekick/pull/80). The title is a Conventional Commit: `feat(synergy): relationships, relationship types and cycle check`.
3. What stays open: a rate limit on failed creates (the hardening phase); a self relationship is allowed for association types and refused for reference types, to revisit in lesson 10; pruning of `idempotency_keys` waits for the first pruning job; `parseRouteId` and a shared "conflict to response" one-liner are candidates by the rule of three.

