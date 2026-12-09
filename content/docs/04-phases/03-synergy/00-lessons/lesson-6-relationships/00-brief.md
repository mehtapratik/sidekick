---
publish: true
id: plan.phase-3.lesson-6-relationships
title: "Synergy Lesson 6: Relationships, Relationship Types and Cycles"
created: 2026-11-01
updated: 2026-12-09
kind: plan
version: 1.7.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - graph
   - postgresql
   - api
status: completed
---

> **Post note (2026-12-09):** this lesson shipped in seven segments as [sidekick#80](https://github.com/mehtapratik/sidekick/pull/80). The code says "relationship" where this brief says "link", and `relationship type` where it says `relation type` ([[D277]]); `cited` is `attached`. The [[04-phases/03-synergy/00-lessons/lesson-6-relationships/01-walkthrough|walkthrough]] shows the code as merged and the Handovers below say what each segment changed.

> **Lesson 6 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-5-outbox/00-brief|lesson 5]]. Next: [[04-phases/03-synergy/00-lessons/lesson-7-staleness/00-brief|lesson 7]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** single links ("solo" relationships) between any two entities, with an optional label and a type from a seeded vocabulary; the cycle check that refuses a reference loop; the server half of type registration, so Synergy knows which feature gates each type and can refuse or show a link as `locked`; and the links routes with idempotent creates.

**Implements:** the overview's Type registration, Tables (`relationships`, `relation_types`, `idempotency_keys`), Write path ("Link from a field, the links panel or the API", "Every link create") and API ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]); [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (kinds, `cited`); [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]] (the cycle check); [[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]].

**Learning payoff:** polymorphic references (a link can point at any provider's entity because both ends are `entity_index` ids); a vocabulary table keyed by `source_key` and `target_key` with labels in copy; recursive CTEs and Postgres's `CYCLE` clause; why only references are checked for cycles; idempotency keys and safe retries; dependency injection by data (the registry hands Synergy a map; Synergy imports no feature).

**Coach reads first:** the overview, the mentions decision, [[02-prd/03-features/01-synergy/02.prd.features.synergy.relationships|relationships PRD]], [[02-prd/03-features/01-synergy/research/05-resolver-contract-home|research 05]], [[03-system-design/non-functional/content/centralized-copy|centralized copy]], lesson 4's sandbox packages.

## Handover from lesson 5

Lesson 5 ([[04-phases/03-synergy/00-lessons/lesson-5-outbox/01-walkthrough|walkthrough]], [sidekick#69](https://github.com/mehtapratik/sidekick/pull/69)) left the repo like this:

- **Every write records its events.** `recordEvent(tx, event)` in Synergy's `repository/outbox.ts`, inside the write's transaction, after the change it describes. A new event is a kind added to `OUTBOX_EVENT_KINDS` (the CHECK regenerates with `db:generate`) and its payload added to `OutboxPayloads`; the typecheck fails until both exist. This lesson adds relationship created, updated, cited, uncited, deleted and restored, from the overview's list. Integration tests read the outbox as `postgres` in reader order (`ORDER BY xact_id, id`; see `tests/integration/outbox.test.ts`).
- **Actor columns:** `toActorColumns(actor)` from `repository/actor.ts` on every insert and update, never `actor.id` by hand (in `.set()`, `undefined` leaves the old value). `Actor` lives in `repository/actor.ts`.
- **The ETag is a hash of the response** ([[D271]], `createEntityETag` in `api/entity.ts`), so the roll-up lesson 7 adds is covered with no change. Handlers share pieces through `api/entity.ts`, never through another handler's file; one handler per file ([[08-ai-coding-harness/architecture-invariants|naming rule]]).
- **Paging:** `GET /entities/:id/versions` pages 20 at a time with an opaque cursor (`api/version-cursor.ts`, `invalid_cursor` for one it didn't make, `PAGE_SIZE + 1` to know there's more). Backlinks are the second paged list: extract the cursor, the `limit + 1` step and a `{ items, nextCursor }` page shape into one helper then, from the two real cases. Each list keeps its own page size.
- **Still open:** creating with an id that already exists answers 500 until this lesson's idempotency keys; the guard's error-code style ([[backlogged-unplanned#B15 — One style for every error response|B15]]).
- **Version 1 is in the log from creation**, so every live entity has at least one `version_log` row.
- **Dev:** migrated through Synergy `0012`.

## Steps

**Good to write yourself:** the cycle-check query (step 4), after the coach explains recursive CTEs.

1. **Relation types.** `relation_types`: `source_key` (identity), `target_key`, kind (reference or association), status, system flag; seeded with the starter vocabulary (`violates` ↔ `violated-by` is an association, `exception-to` ↔ `has-exception` a reference) plus the system rows `untyped` (kind reference, shows no type name) and `superseded-by` (used in lesson 8). Copy keys for their labels go in `packages/foundation/copy`. `GET /api/synergy/relation-types`.
2. **Relationships, solo only.** `relationships` with `role` (only `solo` used now), from, to, optional label, type (NOT NULL, defaulting to `untyped`), the version and revision snapshot of the target, `cited`, `mentioned`, provenance and tombstone columns. Leave room for lesson 8's list columns and lesson 10's anchor columns as the overview describes, or add them there: decided in the lesson. Indexes on `to_id` and `from_id`.
3. **Registration, server half.** `LinkableTypeServer` with `provider`, `type` and `entitlement` (`resolve` arrives in 3b, `addAnchor` in lesson 10). The sandbox packages each export one; the registry collects them into the map Synergy receives. Synergy never imports a provider.
4. **The cycle check.** A recursive CTE over live references with the `CYCLE` clause, run under the user lock on every reference create or retype. Associations may cycle.
5. **Routes.** `POST /api/synergy/links` (cited link; idempotency key; refuses `cycle`, `locked` when the caller lacks the target type's entitlement, `deprecated_vocabulary`, `not_found`), `PATCH /links/:id` (label, type, `cited`; a type change runs the cycle check when the new type is a reference, and one from an association to a reference moves the snapshot to the target's current version and revision), `DELETE /links/:id` (tombstone; a link with neither `cited` nor `mentioned` is gone), `GET /entities/:id/links?direction=out|in`, with an optional `type` filter, and each link's state (`unknown`, `locked`, `deleted`) decided from the index and the registry. Each write emits its outbox events.
6. **Prove it.** Integration tests: a note links to a task with a label and a type; a retried create with the same idempotency key returns the same link; a reference cycle is refused and an association cycle isn't; revoking `sandbox-tasks` makes the note-to-task link `locked` while the note stays readable, and refuses a new one; the locked link's response carries name, type and status but no content; backlinks (`direction=in`) page correctly; a deprecated type is refused; retyping a `violates` link to `exception-to` keeps its id and moves its snapshot to the target's current version, and is refused with `cycle` when the reference would close a loop; `type=violates` returns only violations; another user's ids are `not_found`.

**Exit check:** step 6 green in CI. Proves the exit criteria "a link can carry a label and a type", "reference cycles are rejected" and "disabling a module makes its links locked".

**Unit-test candidates:** the state decision (unknown, locked, deleted) as a pure function of index row, registry and entitlements.

**Out of scope:** dots and the roll-up (lesson 7), lists and supersede (lesson 8), links from content (lesson 9), anchors (lesson 10), restore (lesson 11), resolved render data (3b).

## Segments

This lesson runs in seven segments (segment 7 was added in segment 4), each a fresh session, so no session carries the whole lesson's chat (the lessons-mode skill's session economy). The Steps above say what gets built; the segments say in which order and how each piece is checked.

**How to run a segment:**

1. Start a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`) with the segment's model, and this prompt: "Run Synergy lesson 6, segment N. Follow lessons mode. Read the lesson 6 brief (Handover from lesson 5, segment N, and the Handover of every earlier segment) and only the files segment N lists."
2. Settle the segment's **Decide first** items with Pratik before the first step. Each one has a recommendation.
3. Coach the steps one at a time. Run tests with `--output-logs=errors-only` and show only failures; show diffs, not whole files.
4. When **Verify** passes, Pratik commits and pushes to `feat/synergy/links`. The coach then fills in the segment's **Handover** in this file, in the same commit or the next one, and ends the session.

All commands run from the repo root, `~/Projects/sidekick`. One branch for the lesson, `feat/synergy/links`, created from `main` in segment 1 after this plan merges; one code PR, opened in segment 6. The close-out (walkthrough, notes, plan ✅, Handover in lesson 7's brief, live docs) is its own session after the PR merges, and reads the merged code and the Handovers below, not the segment chats.

**Models:** Sonnet 5.5 at medium effort, except segment 4 (cycle check and idempotency) at high effort. Move one segment to Opus only when a design question stalls it, never the whole lesson.

### Segment 1: Relation types

**Model:** Sonnet 5.5, medium. **Brief step:** 1.

**Goal:** the seeded vocabulary every link's type points at, and `GET /api/synergy/relation-types`.

**Decide first:**

- **The words for the labels.** The brief puts them in `packages/foundation/copy`; [[D201]] puts them in Synergy's own catalog, and lessons I1 and I2 replace `@sidekick/copy` with catalogs. Recommended: store and return keys only now, and add the words when I1 creates Synergy's catalog. Nothing in 3a draws a relation type's name.
- **No `user_id`.** The vocabulary is the same for every user, and user-defined types are post-MVP. Recommended: a global table that `app_runtime` may only read (RLS forced, a `SELECT` policy `USING (true)`, no write grants), with rows only from migrations. Delete model: hard delete (a type is deprecated by status, never deleted).
- **Symmetric types** (`related-to`, `contradicts`) have no inverse name. Recommended: `target_key` equals `source_key`.

**Steps:**

1. Create the branch: `git switch main && git pull && git switch -c feat/synergy/links`. Run the baseline `pnpm test:integration --output-logs=errors-only` and record each package's count in the Handover.
2. Schema `packages/platform/synergy/src/db/schema/relation-types.ts`, exported from `src/db/schema/index.ts`: `source_key` (text, primary key), `target_key` (text, not null), `kind` (text, CHECK `reference` or `association`), `status` (text, CHECK `active` or `deprecated`, default `active`), `is_system` (boolean, default false), `created_at`, `updated_at`.
3. `pnpm db:generate` writes `0013_*.sql` in `packages/platform/synergy/src/db/migrations/` with its snapshot and journal entry (the three move together). Append to the `.sql`: the grants and policy from "Decide first", and the seed `INSERT` of 13 rows. References: `derived-from` ↔ `source-of`, `cites` ↔ `cited-by`, `supported-by` ↔ `evidence-for`, `explained-by` ↔ `explains`, `exception-to` ↔ `has-exception`. Associations: `inspired-by` ↔ `inspiration-for`, `next` ↔ `previous`, `related-to`, `contradicts`, `defined-by` ↔ `defines`, `violates` ↔ `violated-by`. System references: `untyped`, `superseded-by` ↔ `supersedes` ([[02-prd/03-features/01-synergy/02.prd.features.synergy.relationships|relationships PRD]], starter vocabulary).
4. `pnpm db:migrate` (dev DB).
5. Contract `packages/platform/synergy/src/contracts/relation-type.ts` (`RelationType`, `RELATION_KIND`), exported from `src/contracts/index.ts`.
6. Repository `packages/platform/synergy/src/repository/relation-types.ts`: `listRelationTypes(tx)` and `getRelationType(tx, sourceKey)` (segment 4 uses it).
7. Handler `packages/platform/synergy/src/api/list-relation-types.ts`, exported from `src/server.ts`. Route `apps/app/src/app/api/synergy/relation-types/route.ts`: `export const GET = withApiGuard(listRelationTypes);`.
8. Add `relation_types: 'hard delete'` to `TABLES` in `packages/foundation/core/tests/integration/catalog.test.ts`.
9. Test `packages/platform/synergy/tests/integration/relation-types.test.ts`: the route returns the 13 types with their kinds, `untyped` and `superseded-by` are system rows, and an `INSERT` as `app_runtime` fails.

**Verify:**

- `pnpm turbo typecheck lint test --filter=@sidekick/synergy --filter=@sidekick/core --output-logs=errors-only`: passes.
- `pnpm test:integration --output-logs=errors-only`: passes; Synergy and core each go up by the new tests only.
- `pnpm prettier:check`: passes.

**Handover:**

**Built** on branch `feat/synergy/links` (commit: the segment 1 commit; see `git log`):

- `packages/platform/synergy/src/db/schema/relation-types.ts` (table `relation_types`, exported from `schema/index.ts`) and migration `0013_relation_types.sql` with its snapshot and journal entry. The SQL holds the table, two CHECKs, the read policy `relation_types_read_all` (`USING (true)`), the 13-row seed, then `FORCE ROW LEVEL SECURITY` and `REVOKE INSERT, UPDATE, DELETE ... FROM app_runtime`. Dev is migrated through `0013`.
- `src/contracts/relation-type.ts`: `RELATION_KINDS`, `RELATION_TYPE_STATUSES`, `relationTypeSchema`, `RelationType` (exported from `contracts/index.ts`).
- `src/repository/relation-types.ts`: `listRelationTypes(tx)` (ordered by `source_key`) and `getRelationType(tx, sourceKey)`, which returns the row or `undefined`.
- `src/api/list-relation-types.ts`: handler `listRelationTypesHandler` (typed `ApiHandler<never>`, no second argument), exported from `src/server.ts`; route `apps/app/src/app/api/synergy/relation-types/route.ts`. `toRelationType` maps row to contract on purpose: the two shapes will diverge.
- `relation_types: 'hard delete'` in core's `catalog.test.ts`; `packages/platform/synergy/tests/integration/relation-types.test.ts`.

**Decisions (all as recommended):** keys only, no label words until lesson I1 creates Synergy's catalog (D201); no `user_id`, global table readable by `app_runtime`, no writes; symmetric types have `target_key` equal to `source_key` (`related-to`, `contradicts`, and `untyped`).

**Departures from the plan:**

- The kind and status constants live in `contracts/relation-type.ts` (named `RELATION_KINDS`, plural, like `ENTITY_STATUSES`), and the schema imports them. The plan's step 2 put them in the schema, and its step 5 called the constant `RELATION_KIND`.
- The read policy is declared in the schema (`pgPolicy`), so drizzle-kit generated it; only the seed, `FORCE` and `REVOKE` were hand-written.
- The seed comes before `FORCE ROW LEVEL SECURITY` in the file: `FORCE` binds the table owner, and there is no insert policy, so a later insert in the same migration would fail.

**Gotchas for later segments:**

- Any later migration that changes a `relation_types` row (say, deprecating a type) must run `ALTER TABLE relation_types NO FORCE ROW LEVEL SECURITY` first and `FORCE` again after, or it runs as a role that bypasses RLS.
- `ApiHandler<Ctx>` needs its type parameter; a handler with no second argument uses `unknown` (not `never`: Next calls every route with `{ params }`, and a `never` context fails `next build`; segment 1 got this wrong and segment 4 fixed it).
- The repo's TypeScript `lib` has no `toSorted`; use `.sort()` on a copy.
- A route file must be named exactly `route.ts`, and a test file `*.test.ts`, or lint and Vitest skip it.
- The coach's tool cannot write into the repo before Pratik agrees to the code, so the coach checks each file after Pratik types it.

**Test counts** (integration; baseline, then after): core 35, then 37 (the catalog test adds RLS-forced and delete-model checks for the new table); synergy 39, then 44 (the route returns 13 types sorted, two system rows, `app_runtime` cannot insert, update or delete); sandbox-notes 6 and sandbox-tasks 6, unchanged. `pnpm turbo typecheck lint test` (synergy, core, app) and `pnpm prettier:check` pass.

**Pratik's questions:**

- Should `RELATION_TYPE_STATUSES` be `RELATIONSHIP_KIND_STATUSES`? No: a constant is named for the table and column it constrains, and "relationship" is the link row (segment 2).

**Open items:** none for segment 2. Segment 4's link create uses `getRelationType` to refuse unknown or deprecated types.

### Segment 2: The relationships table and its events

**Model:** Sonnet 5.5, medium. **Brief step:** 2, and the outbox kinds from the Handover from lesson 5.

**Goal:** the `relationships` table for solo links, with its RLS, triggers and indexes, and the outbox kinds its writes will record.

**Decide first:**

- **Lesson 8's list columns and lesson 10's anchor columns: now or later?** Recommended: later. Each lesson's migration adds the columns it writes and tests; a column with no writer is a foundation with no near-term use. Adding nullable columns to this table later is cheap.
- **`relationship_restored`:** the Handover from lesson 5 lists it, but nothing writes it until lesson 11. Recommended: add it in lesson 11, with its writer.

**Steps:**

1. Schema `packages/platform/synergy/src/db/schema/relationships.ts`, exported from `src/db/schema/index.ts`: `id` (uuid, client-generated), `user_id`, `role` (text, CHECK `solo`; lesson 8 widens it), `from_id` and `to_id` (FK `entity_index(id)`), `label` (nullable), `type` (not null, default `untyped`, FK `relation_types(source_key)`), `to_version` and `to_revision` (the snapshot), `cited` and `mentioned` (boolean), the provenance columns from `columns.ts`, `deleted_at`, `deletion_batch_id`, `created_at`, `updated_at`. A CHECK that a live row is `cited` or `mentioned`. Indexes on `to_id`, `from_id` and `(user_id, type)`.
2. In `packages/platform/synergy/src/repository/outbox.ts`, add `relationship_created`, `relationship_updated`, `relationship_cited`, `relationship_uncited` and `relationship_deleted` to `OUTBOX_EVENT_KINDS`, and their payloads to `OutboxPayloads`.
3. `pnpm db:generate` writes `0014_*.sql` (the table and the regenerated outbox CHECK). Append: own-rows RLS forced, the soft-delete trigger and the restore-aware update trigger, as `entity_index` has them (migrations `0002`, `0003`, `0005`).
4. `pnpm db:migrate`.
5. Add `relationships: 'tombstones visible'` to `TABLES` in `packages/foundation/core/tests/integration/catalog.test.ts`.

**Verify:**

- `pnpm turbo typecheck lint test --filter=@sidekick/synergy --filter=@sidekick/core --output-logs=errors-only`: passes.
- `pnpm test:integration --output-logs=errors-only`: passes; the catalog test now covers `relationships`. The table's behaviour is proven through the routes in segments 4 to 6.

**Handover:**

**Built** on branch `feat/synergy/links` (commit: the segment 2 commit; see `git log`):

- `packages/platform/synergy/src/db/schema/relationships.ts` (table `relationships`, exported from `schema/index.ts`) and migration `0014_relationships.sql` with its snapshot and journal entry. The SQL holds the table, the three indexes (`to_id`, `from_id`, `(user_id, type)`), the four foreign keys, the regenerated `outbox_kind_check`, the policy `relationships_own_rows`, then hand-written `FORCE ROW LEVEL SECURITY`, `no_hard_delete_relationships` (core's `enforce_soft_delete`) and `no_update_deleted_relationships` (Synergy's `synergy_block_update_on_deleted`). Dev is migrated through `0014`.
- Columns: `id` (uuid, client-generated), `user_id`, `role` (default `solo`, CHECK `= 'solo'`), `from_id`, `to_id` (FK `entity_index`, cascade), `label`, `type` (NOT NULL, default `untyped`, FK `relation_types(source_key)`, no cascade), `to_version`, `to_revision` (NOT NULL, no default: the repository writes the target's current counters), `cited`, `mentioned` (default false), timestamps, provenance, `deleted_at`, `deletion_batch_id`. CHECKs: `relationships_snapshot_check` (`to_version > 0 AND to_revision >= 0`) and `relationships_live_check` (`deleted_at IS NOT NULL OR cited OR mentioned`).
- Five outbox kinds in `OUTBOX_EVENT_KINDS` (`db/schema/outbox.ts`) and their payloads in `OutboxPayloads` (`repository/outbox.ts`): `relationship.created` (`fromId`, `toId`, `type`), `relationship.updated` (`fromId`, `toId`, `fields`: `'label' | 'type'`), `relationship.cited`, `.uncited` and `.deleted` (`fromId`, `toId`). The shared `RelationshipEnds` interface holds the two ids. Payloads never carry the label (user content).
- `relationships: 'tombstones visible'` in core's `catalog.test.ts`.

**Decisions (all as recommended):** list and anchor columns come in lessons 8 and 10, each with its writer; `relationship.restored` comes in lesson 11; foreign keys as above.

**Departures from the plan:**

- Event names are dotted (`relationship.created`), matching `entity.created`; the plan said `relationship_created`.
- `relationships.role` has a plain CHECK, with no constants file in `contracts/`: nothing outside the database reads roles yet. Lesson 8 widens the CHECK.
- `updated` carries the two ends too, so every relationship event can be filtered by entity without reading `relationships`.

**Gotchas for later segments:**

- **Restore vs the live-row CHECK.** A tombstone written with both `cited` and `mentioned` false cannot be restored by the strict trigger: it allows only `deleted_at` and the provenance columns to change, and clearing `deleted_at` alone leaves a live row with no reason to live, so `relationships_live_check` refuses it. Segments 5 and lesson 11 decide: either a delete leaves the flags as they were, or lesson 11 widens the restore trigger. Not a problem before lesson 11.
- There is no unique index on `(from_id, to_id, type)`: the PRD allows the same pair to be linked twice with different labels.
- Nothing yet stops `from_id` changing after creation (the PRD says it never does). Segment 5's PATCH never sets it; a trigger is a candidate if wanted.
- Segment 1's gotcha stands: a migration that edits `relation_types` rows must `NO FORCE` first.
- Create a link with the target's `version` and `revision` read in the same transaction under the user lock; the table has no default for them.

**Test counts** (integration; before, then after): core 37, then 39 (the catalog test adds RLS-forced and delete-model checks for `relationships`); synergy 44, unchanged; sandbox-notes 6 and sandbox-tasks 6, unchanged. In a scratch copy a throwaway probe showed the live-row CHECK, the type foreign key, the `DELETE` refusal and the tombstone-update refusal fire; the table's behaviour is proven properly through the routes in segments 4 to 6. `pnpm turbo typecheck lint test` (synergy, core, uncached) and `pnpm prettier:check` pass.

**Pratik's questions:**

- Should `OUTBOX_EVENT_KINDS` be in `contracts/`? No: `contracts/` holds what crosses the API boundary, and no route accepts or returns an event kind. It moves when a non-database layer needs it.
- Why does `updated` not carry `fromId` and `toId` like the others? It should: a link's ends never change, so repeating them can't go stale. Fixed before it was typed.

**Process:** the coach verified every file in a scratch git worktree outside the repo (typecheck, lint, Prettier, `db:generate`, `test:integration`) before handing it over, and diffed Pratik's typed files against the verified copies. It caught one typo (`to_revision > 0` instead of `>= 0`).

**Open items:** none for segment 3.

### Segment 3: Registration (server half) and link state

**Model:** Sonnet 5.5, medium. **Brief step:** 3, and the unit-test candidate.

**Goal:** Synergy receives a map of linkable types as data and decides a link's state from it, without importing a provider ([[D200]]).

**Decide first:**

- **State precedence.** Recommended: `unknown` (no registration for the target's provider and type), then `locked` (the caller lacks the type's entitlement), then `deleted`. A locked target must not reveal whether it was deleted.

**Steps:**

1. `LinkableTypeServer` (`provider`, `type`, `entitlement`; `resolve` in 3b, `addAnchor` in lesson 10) and `LinkableTypes` (a `ReadonlyMap` keyed by provider and type) in `packages/platform/synergy/src/linkable-type.ts`, exported from `src/server.ts`.
2. `packages/features/_sandbox/notes/src/server.ts` exports `LINKABLE_TYPES` with one entry (`FEATURE_KEY`, `ENTITY_TYPE.NOTE`, entitlement `FEATURE_KEY`); the same in `packages/features/_sandbox/tasks/src/server.ts` for tasks.
3. `packages/features-registry/src/server.ts` (`import 'server-only'`) builds the map from both and throws on a duplicate key; add `"./server": "./src/server.ts"` to `packages/features-registry/package.json` exports. Test `packages/features-registry/src/server.test.ts`: one entry per sandbox type.
4. Export `getEnabledFeatures` from `@sidekick/core` (a `./features` entry in `packages/foundation/core/package.json`), so a Synergy handler can read the caller's entitlements.
5. Pure function `packages/platform/synergy/src/api/link-state.ts`: the state from the target's index row (or none), the map and the enabled features. Unit test `packages/platform/synergy/src/api/link-state.test.ts`, one case per state and one per precedence rule.

**Verify:**

- `pnpm turbo typecheck lint test --filter=@sidekick/synergy --filter=@sidekick/features-registry --filter=@sidekick/sandbox-notes --filter=@sidekick/sandbox-tasks --filter=@sidekick/core --output-logs=errors-only`: passes, with the new unit tests.
- `pnpm lint`: the boundaries rule accepts every new import (Synergy imports no provider; the registry imports the sandboxes).

**Handover:**

**Built** on branch `feat/synergy/links` (commit `3f201fb`):

- `packages/platform/synergy/src/registration/linkable-type.ts`: `LinkableTypeServer` (`provider`, `type`, `entitlement`), `LinkableTypes` (a `ReadonlyMap`) and `buildLinkableTypeKey(provider, type)`, which returns `provider/type`. Exported from `src/server.ts` with `decideLinkState` and `LinkTarget`.
- `packages/platform/synergy/src/contracts/link-state.ts`: `LINK_STATES` (`live`, `unknown`, `locked`, `deleted`) and `LinkState`, exported from `contracts/index.ts`.
- `packages/platform/synergy/src/api/link-state.ts` and its test: `decideLinkState(target, linkableTypes, enabledFeatures)`, a pure function. `LinkTarget` is `Pick<EntityIndexRow, 'provider' | 'type' | 'deletedAt'>`, so the row passes in as is.
- `LINKABLE_TYPES` (`ReadonlyArray<LinkableTypeServer>`, one entry each) in `packages/features/_sandbox/notes/src/server.ts` and `.../tasks/src/server.ts`.
- `packages/features-registry/src/server.ts`: `buildLinkableTypes(registrations)` throws on a duplicate key; `LINKABLE_TYPES` is the map for both sandboxes. New export `@sidekick/features-registry/server`, with `src/server.test.ts`.
- `packages/foundation/core/package.json`: `./features` exports `getEnabledFeatures` (`src/features/entitlements.ts`).

**Decisions:** state precedence `unknown`, then `locked`, then `deleted` (as recommended); `live` is the name of the healthy state.

**Departures from the plan:**

- The registration lives in `src/registration/`, not in the `src/` root: the root holds only entry points. It is not in `contracts/`, because it is server-only and never crosses the API boundary; `LinkState` does, so it is.
- A target with no index row is `unknown`, not `deleted`: a deleted entity keeps its tombstone row, and only an erasure removes the row (and its links, through the foreign key), so the branch should never run and claims nothing.
- `LinkableTypeServer` has no `messages` field yet: its words come from Synergy's catalog in lesson I1.
- The registry's setup changed to run a server-only module in tests: `vitest.config.ts` with the `server-only` alias and `tests/stubs/server-only.ts`; `tsconfig.json` now includes `tests` and `vitest.config.ts` (and `types: ["node"]`, so no `rootDir`; the build config keeps it); new dependencies `@sidekick/synergy`, `server-only` and `@types/node`. `pnpm-lock.yaml` changed with them.
- `entitlement` stays a plain feature key per registration; one key per package is the sandboxes' convention, not Synergy's. A package that needs two entitlements adds a second key and manifest.

**Gotchas for later segments:**

- `apps/app` does not depend on `@sidekick/features-registry` yet. Segment 4's route needs `"@sidekick/features-registry": "workspace:*"` in `apps/app/package.json` (then `pnpm install`) before it can import `LINKABLE_TYPES` from `@sidekick/features-registry/server`.
- A handler reads the caller's keys with `getEnabledFeatures(tx)` from `@sidekick/core/features`, then calls `decideLinkState`. Segment 4's create also refuses `locked` from the target's registration.
- `pnpm install --offline` fails on an unrelated Astro package; use `pnpm install --prefer-offline` after a dependency change.

**Test counts:** unit tests only, no database change, so integration counts are unchanged from segment 2 (core 39, synergy 44, sandbox-notes 6, sandbox-tasks 6). Unit: synergy 24 (7 new, in `link-state.test.ts`), features-registry 6 (3 new). `pnpm turbo typecheck lint test --force` (synergy, features-registry, both sandboxes, core), `pnpm lint --force` and `pnpm prettier:check` pass.

**Pratik's questions:**

- Should `linkable-type.ts` live in `contracts/`? No: it is server-only (`resolve` takes a transaction in 3b) and no route accepts or returns it.
- Then where, if not the `src/` root? In `src/registration/`; the root holds only entry points.
- Is the test "each type is gated by its own provider's feature" a rule? No, a coincidence of the sandboxes' naming; it became "each entitlement is a feature that exists" (in `ALL_FEATURES`).
- Does one feature key per package block a package with two entitlements? No: the registration takes any feature key; the one-per-package habit is the manifest's.
- Do the registration types leak into the API layer and the client? No: `api/` is server code, and only `LinkState` crosses; `LinkTarget` is derived from the index row, not from the registration.
- Why is no row `deleted`? It is not: it became `unknown` (see departures).

**Process:** the coach checked every file in a scratch worktree (typecheck, lint, tests, Prettier, `pnpm lint`) before handing it over, and diffed Pratik's typed files against the checked copies. It caught a typo in the core export path (`entitlement.ts` for `entitlements.ts`) and the wrong `LinkTarget` type (`deletedAt?: Date` for `Date | null`).

**Open items:** none for segment 4 beyond the app's dependency above.


### Segment 4: The cycle check and creating links

**Model:** Sonnet 5.5, high. **Brief steps:** 4 and `POST /links` from 5. **Pratik writes** the cycle-check query, after the coach explains recursive CTEs and the `CYCLE` clause.

**Goal:** `POST /api/synergy/links` creates a cited link, refuses a reference that would close a loop, and is safe to retry.

**Decide first:**

- **Idempotency.** Recommended: an optional `Idempotency-Key` header. Table `idempotency_keys`: `user_id`, `key`, request hash, response status and body, `created_at`; primary key `(user_id, key)`. The same key with the same body replays the stored response; the same key with another body answers 422 `idempotency_key_reused`. Expiry and pruning wait for the first pruning job (an open item).
- **Error statuses.** Recommended: `cycle` 409, `locked` 403, `deprecated_vocabulary` 422, `idempotency_key_reused` 422.
- **Sandbox creates** still answer 500 on a repeated id. Recommended: out of scope (not in this lesson's exit check); record it as an open item for the close-out.

**Steps:**

1. Explain recursive CTEs and `CYCLE`; Pratik writes `packages/platform/synergy/src/repository/cycle-check.ts`: does a path of live references already lead from the new link's target back to its source? Only kind `reference` edges are walked; associations may cycle.
2. Schema `packages/platform/synergy/src/db/schema/idempotency-keys.ts`; `pnpm db:generate` writes `0015_*.sql`; append own-rows RLS forced, no soft-delete triggers; `pnpm db:migrate`. Add `idempotency_keys: 'hard delete'` to the catalog test's `TABLES`.
3. `packages/platform/synergy/src/repository/idempotency.ts`: find a stored response, save one.
4. Error codes and statuses in `packages/platform/synergy/src/contracts/errors.ts`. Contract `packages/platform/synergy/src/contracts/link.ts`: the link response and the create request schema (`id`, `fromId`, `toId`, optional `type` and `label`).
5. `packages/platform/synergy/src/repository/relationships.ts`, `createRelationship` inside `withUserLock`: both ends live and owned (`not_found`), the type exists and is active (`deprecated_vocabulary`), the cycle check for a reference (`cycle`), snapshot the target's version and revision, insert with `cited = true`, `recordEvent` `relationship_created`.
6. Handler `packages/platform/synergy/src/api/create-link.ts`: `createLink(linkableTypes)` returns the route handler; it refuses `locked` from the target's registration and the caller's entitlements, replays or stores the idempotent response, and answers 201. Export it from `src/server.ts`.
7. Route `apps/app/src/app/api/synergy/links/route.ts`: `export const POST = withApiGuard(createLink(LINKABLE_TYPES), { lockUser: true });`, with the map from `@sidekick/features-registry/server`.
8. Test `packages/platform/synergy/tests/integration/create-link.test.ts`: a note links to a task with a label and a type; a retry with the same key returns the same link and writes one row and one event; another body with that key is 422; a reference cycle is `cycle`, an association cycle is created; a deprecated type (set by the admin client) is `deprecated_vocabulary`; without `sandbox-tasks` the link to a task is `locked`; another user's ids are `not_found`.

**Verify:**

- `pnpm turbo typecheck lint test --filter=@sidekick/synergy --output-logs=errors-only`: passes.
- `pnpm test:integration --output-logs=errors-only`: passes, with the new `create-link` tests.

**Handover:**

**Built so far** on branch `feat/synergy/links`:

- `packages/platform/synergy/src/repository/cycle-check.ts`: `wouldCloseCycle(tx, { fromId, toId })`, written by Pratik. A recursive walk (`WITH RECURSIVE` with `CYCLE from_id SET is_cycle USING path`) over live edges whose type's `kind` is `reference` (it joins `relation_types`), true when `fromId` is reached from `toId`. A link from an entity to itself returns `true` before the query runs. Associations are never walked, so they may cycle. Different reference types still form a cycle (`explained-by` one way, `exception-to` back). No test of its own: the create tests in step 9 prove it.
- The `cited` flag is renamed **`attached`**: `relationships.attached` (column and live-row CHECK), outbox kinds `relationship.attached` and `relationship.detached`, their payload keys in `repository/outbox.ts`. Migration `0015_rename_cited_to_attached.sql` with its snapshot and journal entry (`RENAME COLUMN`, then drop and re-add `relationships_live_check` and `outbox_kind_check`). Run `pnpm db:migrate` to apply it to dev (Pratik does this at the start of the next session if it was not run).
- Integration counts unchanged: core 39, synergy 44, sandbox-notes 6, sandbox-tasks 6; `pnpm turbo typecheck lint test --force` for synergy and `pnpm prettier:check` pass.

**Decisions** (all agreed with Pratik):

1. The idempotency request hash is the SHA-256 of `JSON.stringify(parsed.data)`, so whitespace and key order in the client's JSON don't change it.
2. Only 201 responses are stored: the guard rolls back every error response (D268), including a stored key, so an error is never replayed.
3. `Idempotency-Key` stays optional. A repeated `id` with no key (or a new key) hits the primary key and answers 500 today, as the sandbox creates do. It is not fixed in segment 4; **segment 7** (below) fixes it for notes, tasks and links.
4. **Both ends must be `live`** (departure from the brief, which checks the target only). `locked` on either end answers 403; a missing, foreign, deleted or `unknown` end answers `not_found`. Reason: the API takes `fromId` from the body, and the route has no feature of its own, so an entitlement revoked while a tab was open (or an API key) would otherwise still write links from a locked type.
5. **`createRelationship` owns the rules** (departure from the brief, where the handler refuses `locked`). It receives `linkableTypes` and `enabledFeatures` as data and checks, under the lock: ends, state, type, cycle, then inserts. An unknown `type` key answers `not_found`; `deprecated_vocabulary` is only for a deprecated type. The handler does only HTTP and idempotency.
6. `POST /links` creates with `attached = true, mentioned = false`. The two flags are independent, not a subtype: `mentioned` means the source's text mentions the target (set by saves, lesson 9), `attached` means held outside the text (a field, the links panel or the API).
7. No `relationship.mentioned` or `relationship.omitted` events: the overview's list has none, `mentioned` is derived from content saves, nothing reads it, and nothing writes it before lesson 9. Add them then if a reader needs them, after updating the overview's list.
8. The rename keeps `mentioned` and the relation type `cites`; only the flag that clashed with `cites` changed. Pratik's suggestion (`mentions` and `links`) was rejected: a boolean named `links` on a link row repeats the table's own name.

**Departures from the plan:**

- Steps renumbered: the rename is a new step 2 (migration `0015`), so the idempotency table is migration **`0016`**.
- Segment 7 added (below).
- `db:generate` asks an interactive question for a rename, and Turbo does not pass the keyboard to the prompt, so arrow keys print characters. Run `drizzle-kit` directly from `packages/platform/synergy`: `pnpm exec dotenv -e ../../../.env.local -- drizzle-kit generate --name=<name>`, and choose `~ cited › attached rename column`-style options with the arrow keys. A migration that needs no prompt still works through `pnpm db:generate --filter=@sidekick/synergy -- --name=<name>`.

**Built since the first interim note** (sessions of 2026-12-01 and 2026-12-02; commits: `bacb262` and the segment 4 closing commit; see `git log`):

- `db/schema/idempotency-keys.ts` and migration `0016_idempotency_keys.sql` (own-rows RLS policy; hand-written `FORCE ROW LEVEL SECURITY`; no soft-delete triggers); `idempotency_keys: 'hard delete'` in core's catalog test. Columns: `user_id`, `key`, `request_hash`, `response_status`, `response_body`, `created_at`; primary key `(user_id, key)`. No `updated_at` or provenance: written once, holds no user content. Dev is migrated through `0016`.
- `repository/idempotency.ts`: `findStoredResponse(tx, key)` and `saveStoredResponse` (under `withUserLock`; `userId` from `currentUserId`).
- `contracts/errors.ts`: `cycle` 409, `locked` 403, `deprecated_vocabulary` 422, `idempotency_key_reused` 422, and a fifth, `invalid_idempotency_key` 400 (an empty or over-255-character header).
- `contracts/link.ts`: `createLinkRequestSchema` (`id`, `fromId`, `toId`, optional `type` and `label`; label 1 to 500 characters), `linkSchema`, `Link`; exported from `contracts/index.ts`.
- `repository/relationships.ts`: `RelationshipRow`, private `requireLiveEnd` and `requireLiveEnds`, `CreateRelationshipPayload`, `createRelationship` (Pratik's version; order: type, then both ends, then the cycle query for a reference type only, then the insert with `attached = true`, then `relationship.created`).
- `api/link.ts` (`toLink`), `api/idempotency.ts` (`readIdempotencyKey`, `hashRequest`: SHA-256, base64url, of `JSON.stringify(parsed.data)`), `api/create-link.ts` (`createLink(linkableTypes)` returns the handler), exported from `src/server.ts`.
- `apps/app/src/app/api/synergy/links/route.ts` (`withApiGuard(createLink(LINKABLE_TYPES), { lockUser: true })`, the map from `@sidekick/features-registry/server`), and `"@sidekick/features-registry": "workspace:*"` in `apps/app/package.json` (lockfile changed).
- `tests/integration/create-link.test.ts`: 14 cases (see Decisions).
- **Fix to segment 1:** `listRelationTypesHandler` was typed `ApiHandler<never>`, which failed `next build` ("`{ params }` is not assignable to `never`"); typecheck, lint and tests did not catch it because segment 1's verify list had no build. It is now `ApiHandler<unknown>`, and `relation-types.test.ts` passes `undefined` again.

**Departures since:** type is checked before the ends (the vocabulary is global, so nothing private leaks); a `requireLiveEnds` helper; `repository/` imports `decideLinkState` from `api/link-state.ts` (candidate: move it to `registration/`); the cycle query runs only for a reference type; the fifth error code above; `createLink` is a function that returns the handler, so the app passes in the registry's map.

**Test counts** (integration; before, then after): core 39, then 41 (the catalog test adds two checks for `idempotency_keys`); synergy 44, then 58 (14 create-link cases); sandbox-notes 6 and sandbox-tasks 6, unchanged. `pnpm turbo typecheck lint test build --force` (35 tasks) and `pnpm prettier:check` pass.

The 14 create-link cases: link with label and type and snapshot; untyped default; key replay with one row and one event; key reused with another body is 422; empty or oversized key is 400; reference cycle across two types is 409; association back along a reference and an association loop are created; self reference is 409; deprecated type is 422 (set through the admin client and restored in `finally`, on `inspired-by`); unknown type is 404; `locked` on either end is 403; another user's, missing and deleted entity are 404; invalid body is 400; a repeated id without a key answers 500 (**segment 7 edits this case**).

**Decision added in segment 4 (Pratik, 2026-12-01): idempotency rules, D272** (to write at close-out): every create is repeat-safe (client `id` first, `Idempotency-Key` for creates without one); an update states the end state, never the step, and a repeat that changes nothing writes nothing; a repeated delete of an own tombstone answers 200 with no new event (changes segment 5: `not_found` only for a missing or foreign id); a query changes nothing; side effects outside the database come from the outbox and each outbox reader tolerates a repeat; every mutation's test runs it twice. A retried content save answers `stale_content`, which the client treats as "re-read".

**Pratik's questions (answers, one line each):**

- Should hand-written SQL (the seed) move to a `.ts` folder so a regeneration can't lose it? No: reference data belongs in the migration that creates its table; the catalog and `relation-types` tests already fail if a FORCE, trigger, policy, seed row or grant goes missing; the rule is to never regenerate or squash migration history (add it to the migration doc at close-out).
- What does "staleness can't walk upward" mean? Lesson 7 follows "who cites me" backwards from a changed entity; a loop would make an entity both above and below another, and deleting either would be blocked forever.
- Why is `cited` set on create, not `mentioned`? See decision 6.
- Is a missing `Idempotency-Key` a 400? No: the 500 is a repeated `id`, which a required header would not fix, and a required header would break curl and API-key callers.
- Why check the source for `locked` when the UI can't reach it? See decision 4.
- Should two different reference types in a loop be refused? They already are: the walk looks at `kind = reference`, not at the type.
- Can the `cited` name be changed? Yes: done, see "Built so far".
- Should the repeated-id fix come before lesson 7? Yes: segment 7, so the one code PR closes it.
- Is idempotency only for creates? State, yes (`PATCH` with absolute values and `DELETE` end in the same state); but a retried update repeats its side effects (outbox event, `updated_at`, a version bump) and a retried delete answers `not_found` instead of success. Rules recorded as D272 (see below).
- Why not cap the key at 36 characters, a UUID's length? Length and format are different rules: 36 refuses a ULID and still accepts 36 characters of garbage. The 255 cap stops abuse only; keys stay any string up to 255 (the common convention for an API other callers learn). A UUID-only contract is a three-line change if Pratik wants it later.
- Why does the cycle query run only for a reference type? It is a recursive walk; an association's answer is thrown away, so the `&&` order keeps it from running.

**Process:** Pratik's first cycle-check had four faults, found by running it against a planted graph in the scratch worktree: `deletedAt` for `deleted_at`, `firstRow[0]` for `firstRow?.forms_cycle` (always false), no join to `relation_types` (associations walked), and no self-link rule. The second version matched.

**Process (second half):** the coach checked every file in a scratch worktree before handing it over, and diffed Pratik's typed files against the checked copies. Faults caught: `tx.user.id` instead of `currentUserId`; an import of Synergy's own `server.ts` and of its own package name from inside `repository/` (a cycle once `server.ts` exports `createLink`); the cycle query running for every type; `LINKABLE_TYPES` imported from one sandbox package (an array) instead of the registry (the map) and the route in `api/links` instead of `api/synergy/links`. `pnpm turbo ... build` found segment 1's `ApiHandler<never>`: **every segment's Verify now includes `build`** (`pnpm turbo typecheck lint test build --force`).

**Open items for the close-out:**

- Rename `cited` to `attached` in the docs: PRD relationships, foundations, `spec.md`, tickets 04 and 11, the Synergy overview (event list, link lifetime), `anchors-survey`, `capture-external-content`, `mentions-and-link-lifetime`, the glossary page `mention`, the phase plan, lessons 5 notes and 9 brief, and `_assets_/images/synergy-tables.svg`. A glossary entry for `attached` (and a line saying `cites` is a relation type).
- Add "never regenerate or squash migration history" to the migration doc.
- Record in `backlogged-unplanned` whatever segment 7 leaves (pruning of `idempotency_keys` waits for the first pruning job).
- Update the plan's lesson 6 line for segment 7.
- Write D272 (idempotency rules) and extend `03-system-design/non-functional/api/idempotent-api.md`, `best-practices.md` D9 and the agent guide's line; update the overview's `DELETE /links/:id` errors (a repeated delete is success, not `not_found`).
- Candidates: move `decideLinkState` into `registration/`; a lint rule that bans importing `server.ts` from inside Synergy; add `invalid_idempotency_key` to the overview's error list.


### Segment 5: Changing and deleting links

**Model:** Sonnet 5.5, medium. **Brief step:** 5, `PATCH` and `DELETE`.

**Goal:** a link's label, type and `attached` change in place, a retype is checked like a create, and a delete leaves a tombstone.

**Steps:**

1. In `packages/platform/synergy/src/repository/relationships.ts`, `updateRelationship` inside `withUserLock`: a new type must be active; a new reference type runs the cycle check; association to reference moves the snapshot to the target's current version and revision; `attached` false with `mentioned` false tombstones the link. Events: `relationship.updated` (label or type), `relationship.attached`, `relationship.detached`, `relationship.deleted`.
2. `deleteRelationship` in the same file: tombstone with a new `deletion_batch_id`, `relationship.deleted`.
3. Handlers `packages/platform/synergy/src/api/update-link.ts` and `packages/platform/synergy/src/api/delete-link.ts`, exported from `src/server.ts`; the update request schema goes in `src/contracts/link.ts`.
4. Route `apps/app/src/app/api/synergy/links/[id]/route.ts`: `PATCH` and `DELETE`, both `{ lockUser: true }`.
5. Tests `packages/platform/synergy/tests/integration/update-link.test.ts` and `delete-link.test.ts`: retyping `violates` to `exception-to` keeps the id and moves the snapshot to the target's current version; the same retype is `cycle` when the reference would close a loop; a deprecated new type is refused; detaching an attached-only link tombstones it; delete tombstones and records the event; **a repeated delete of the same link answers 200 with no second event (D272)**; another user's link is `not_found`.

**Verify:**

- `pnpm turbo typecheck lint test build --force --output-logs=errors-only`: passes (`build` runs `next build`, which typechecks the routes).
- `pnpm test:integration --output-logs=errors-only`: passes, with the new tests.

**Handover:**

**Built** on branch `feat/synergy/links` (sessions of 2026-12-02 to 2026-12-06; commit: the segment 5 commit, see `git log`). Every file matched the coach's checked scratch copy:

- `contracts/link.ts`: `updateLinkRequestSchema` (`label` string or `null`, `type`, `attached`; `.partial()`; `.refine` with no message, so `{}` answers `common.validation.custom`, D252) and `UpdateLinkRequest`; both exported from `contracts/index.ts`.
- `repository/relationship-update-plan.ts` (pure): `createRelationshipUpdatePlan(current, changes)` returns `next`, `changedFields`, `attachedChanges`, `changesNothing`, `onlyRemoves`, `becomesTombstone`; `createRelationshipUpdateEvents(plan, subject)` returns the events as rules-as-data (`filter`, `map`). Unit test `relationship-update-plan.test.ts`, 6 cases.
- `repository/relationships.ts`: `getRelationship` (live or tombstone), `requireActiveRelationType` (create uses it too), `requireLiveRelationship`, `requireAllowedChange` (returns `{ target, newType }`), `readMovedSnapshot`, `createTombstone`, `createUpdateColumns`, `updateRelationship` (thin shell), `deleteRelationship`.
- `repository/outbox.ts`: `recordEvents(tx, events)`, in order.
- `api/link.ts` `LinkRouteContext`; `api/update-link.ts` `createUpdateLinkHandler(linkableTypes)`; `api/delete-link.ts` `deleteLink` (200, empty body); both exported from `server.ts`. Route `apps/app/src/app/api/synergy/links/[id]/route.ts` (`PATCH`, `DELETE`, both `lockUser`).

- Tests `tests/integration/update-link.test.ts` (10 cases: association → reference moves the snapshot and a repeat writes one event; a label change keeps the snapshot; a retype that closes a loop is `cycle`; a deprecated type is 422; set and clear the label, a repeat writes nothing; detaching an attached-only link tombstones it and a repeat is 404; a mentioned link survives a detach and reattaches; through a locked end a label change is 403 and a removal is 200; foreign and non-UUID ids are 404; `{}` is 400) and `tests/integration/delete-link.test.ts` (4 cases: delete and a repeat answer 200 with one event and the flags kept; through a locked end; to a deleted target; foreign, missing and non-UUID ids are 404).

**Test counts** (before, then after): integration core 41, unchanged; synergy 58, then 72; sandbox-notes 6 and sandbox-tasks 6, unchanged. Unit: synergy gains 6 (`relationship-update-plan.test.ts`). `pnpm turbo typecheck lint test build --force` (35 tasks), `pnpm prettier:check` and `pnpm test:integration` pass.

**Departures from the plan:** the steps grew from 5 to 9 (a read helper, `requireActiveRelationType`, the pure plan, the snapshot split); a removal needs no entitlement and DELETE reads no end (decision 1); the update logic is a pure plan plus a thin shell (decision 4); DELETE answers 200 with an empty body; `noUncheckedIndexedAccess` moved out of this segment (below).

**Decisions** (all with Pratik; record at close-out as decisions and agent coding standards):

1. **Removal rule:** a write that adds or changes a link needs both ends live and unlocked; a write that only removes (DELETE, PATCH with only `attached: false`) needs no entitlement and reads no end. Restore (lesson 11) is an add and checks. Reads stay open and report `locked`.
2. PATCH states the end state (D272); `label: null` clears, a left-out field stays; a no-change repeat writes nothing. PATCH on a tombstone is `not_found`. A repeated DELETE of an own tombstone answers 200 with no event. A delete leaves `attached` and `mentioned` as they were. Only association → reference moves the snapshot. A detach that leaves neither flag tombstones the link in the same `UPDATE` (`detached`, then `deleted`). A non-UUID path id answers 404.
3. **Import rule:** inside a package, import the file that defines the thing; a barrel (`index.ts`) only for what leaves the package (`./contracts`). The existing lint rule `no-barrel-exports` (apps only) is the precedent. Done in its own PR (D275): the sweep and the lint rule `sidekick/no-barrel-imports`.
4. **Code style policy:** functional core, imperative shell (a pure `create*Plan` decides, the shell reads, checks, writes and records); no `let` or `push`; rules as data with `filter` and `map`; guard clauses are the `if` we keep; native array methods, no Ramda or home-made combinators; a generic helper only by the rule of three; a `require*` function only checks (what it reads for later goes in a `read*`); a decision rule stays visible in the shell.
5. **Never cache authorization across requests:** cache it only when the lookup is expensive (a remote identity provider), then with a short expiry and explicit invalidation. Entitlements are one cheap query in the open transaction.
6. **One name, "relationship", in code** (Pratik, 2026-12-05): the API side's "link" is renamed to "relationship" in a separate commit after segment 5 ("refactor(synergy): name links relationships in code"): routes `/api/synergy/relationships` and `/relationships/[id]`; files `api/create-relationship.ts`, `update-relationship.ts`, `delete-relationship.ts`, `relationship.ts`, `relationship-state.ts`, `contracts/relationship.ts`, `contracts/relationship-state.ts` and the three `*-relationship.test.ts`; names `Relationship`, `relationshipSchema`, `createRelationshipRequestSchema`, `updateRelationshipRequestSchema`, `toRelationship`, `RelationshipRouteContext`, `RELATIONSHIP_LABEL_MAX_LENGTH`, `RelationshipState`, `RELATIONSHIP_STATES`, `decideRelationshipState`, `RelationshipTarget`; handlers `createCreateRelationshipHandler`, `createUpdateRelationshipHandler`, `deleteRelationshipHandler`. Noun uses of "link" in comments and test titles follow. Kept: "linkable" (`LinkableTypeServer`, `LINKABLE_TYPES`; a verb form, and the overview's name), the verb "to link", and "Sneak Peek Link" (a product name). User-facing copy may still say "link". The overview's API section, the glossary and the lesson's folder name follow at close-out.

**Follow-up PR after this segment (coach writes, Pratik reviews):** the guard awaits Next's `params`, so handlers take a plain `{ id }`; the guard gives handlers a per-request `readEnabledFeatures()` that queries at most once.

**Open items:** `noUncheckedIndexedAccess` is its own PR: turning it on fails 58 places in 14 files, mostly `const [row] = await ….returning()` (plan: one `requireRow(rows)` helper in core's `db`, then the sweep; the coach writes it, Pratik reviews); a `parseRouteId` helper (the UUID check is in five handlers); the `createLink` builder's name; multi-user link removal is an open question for the sharing phase (follow the right to edit the source end).

### Segment 6: Listing links, and the exit check

**Model:** Sonnet 5.5, medium. **Brief steps:** 5, `GET /entities/:id/relationships`, and 6.

**Goal:** an entity's relationships in either direction, filtered by type and paged, each with its state; then the whole step 6 list green in CI.

**Names** (decision 6 of segment 5): code says "relationship", never "link", for the record: routes `/api/synergy/relationships`, contract `Relationship`, `decideRelationshipState` in `api/relationship-state.ts`. "Linkable" (registration) stays, as a verb form.

**Steps:**

1. Extract the paging pieces from `packages/platform/synergy/src/api/version-cursor.ts` (the opaque cursor, the `limit + 1` read, the `{ items, nextCursor }` page) into `packages/platform/synergy/src/api/paging.ts`, and move `list-versions.ts` onto it. Each list keeps its own page size. The versions tests stay green unchanged.
2. `listEntityRelationships` in `packages/platform/synergy/src/repository/relationships.ts`: live relationships by `from_id` (`out`) or `to_id` (`in`), with an optional `type`, joined to the other end's index row.
3. Handler `packages/platform/synergy/src/api/list-entity-relationships.ts`: `listEntityRelationships(linkableTypes)`; each relationship gets its state from `relationship-state.ts`. A locked relationship carries name, type and status, and no content. Export it from `src/server.ts`.
4. Route `apps/app/src/app/api/synergy/entities/[id]/relationships/route.ts`: `GET`.
5. Test `packages/platform/synergy/tests/integration/list-entity-relationships.test.ts`: `direction=in` pages backlinks correctly; `type=violates` returns only violations; revoking `sandbox-tasks` makes the note-to-task link `locked` while the note stays readable; a deleted target shows `deleted`; another user's entity is `not_found`.
6. Walk the brief's step 6 list and name the test that proves each line; write any line still missing.
7. Pratik opens the PR from `feat/synergy/links` (title `feat(synergy): links, relation types and cycle check`).

**Verify:**

- `pnpm turbo typecheck lint test --force --output-logs=errors-only` and `pnpm test:integration --output-logs=errors-only`: pass.
- CI green on the PR: the lesson's exit check.

**Handover:**

**Built** on branch `feat/synergy/links` (sessions of 2026-12-06 to 2026-12-08; commits: `18508d8`, `40070c5` and the segment 6 commit, see `git log`; PR: opened by Pratik after this commit). Every file matched the coach's checked scratch copy, except where noted:

- `packages/foundation/core/src/api/validation.ts`: `parseQueryParams(req, schema)` next to `parseRequestBody`; both call one private `parseInput(schema, input)`, so the `validation_failed` 400 has one source. Exported from `api/index.ts`, with two unit tests.
- `packages/platform/synergy/src/api/paging.ts` and its test: `Page<Row>`, `encodeCursor(position)`, `decodeCursor(cursor, schema)`, `toFetchLimit(pageSize)` and `createPage(rows, pageSize, toCursor)`. `version-cursor.ts` and its test were deleted; `list-versions.ts` keeps its own `{ before }` schema and uses the helper.
- `contracts/relationship.ts`: `RELATIONSHIP_DIRECTIONS` (`out`, `in`), `relatedEntitySchema` (`id`, `provider`, `type`, `displayName`, `status`), `relationshipListItemSchema` (the relationship plus `state` and `relatedEntity`) and `relationshipsPageSchema` (`relationships`, `nextCursor`).
- `repository/relationships.ts`: `listRelationships(tx, { entityId, direction, type, after, limit })`. It joins the related entity's index row (a tombstone still comes back), leaves out tombstoned relationships, orders by `(created_at cut to milliseconds, id)` descending, and pages with a row comparison against the cursor. Types `RelationshipCursor`, `ListRelationshipsOptions` and `RelationshipListRow`.
- `api/list-relationships.ts`: `createListRelationshipsHandler(linkableTypes)`; page size 20; `direction` defaults to `out`; query and cursor schemas stay in the file. `api/relationship.ts` gains `toRelationshipListItem`. Route `apps/app/src/app/api/synergy/entities/[id]/relationships/route.ts` (`GET`, no `lockUser`: a read).
- `tests/integration/list-relationships.test.ts`: 10 cases (out and newest first with the related entity; `direction=in`; 21 backlinks paged 20 + 1 in order with no gap or repeat; `type` filter; locked shows exactly name, provider, type and status; deleted related entity shows `deleted`; a deleted relationship is left out; `not_found` for a foreign, missing, deleted and non-UUID id; 400 for a bad direction or empty `type`; 400 `invalid_cursor` for a junk cursor, a versions cursor and an empty one).
- **Rename of the vocabulary:** `relation type` became `relationship type` in code: table `relationship_types` (migration `0017_rename_relation_types_to_relationship_types.sql` with its snapshot and journal entry; renames the table, the primary key, the two checks, the foreign key and the policy), `RelationshipType`, `RELATIONSHIP_KINDS`, `RELATIONSHIP_TYPE_STATUSES`, `getRelationshipType`, `listRelationshipTypesHandler` and the route `/api/synergy/relationship-types`. Seed rows and grants follow the table. Dev is migrated through `0017`.

**Exit check** (the brief's step 6, line by line, each with its test):

- A note links to a task with a label and a type: `create-relationship.test.ts` "links a note to a task with a label and a type, snapshotting the target".
- A retried create with the same key returns the same relationship: "replays the stored relationship when a key is retried, writing one row and one event".
- A reference cycle is refused, an association cycle isn't: "refuses a reference that would close a loop, whatever the two types" and "allows an association back along a reference, and a loop of associations".
- Revoking `sandbox-tasks` makes the relationship `locked` while the note stays readable, and refuses a new one: `list-relationships.test.ts` "shows a locked relationship…" and `create-relationship.test.ts` "answers locked when the caller lacks the target type's entitlement".
- The locked response carries name, type and status and no content: the same list test checks the exact keys of `relatedEntity`.
- Backlinks page correctly: "pages backlinks with no gap and no repeat, until nextCursor is null".
- A deprecated type is refused: "refuses a deprecated type".
- Retyping `violates` to `exception-to` keeps its id and moves the snapshot, and is `cycle` when it closes a loop: `update-relationship.test.ts` "retypes an association to a reference, keeping the id and moving the snapshot" and "refuses a retype that would close a reference loop".
- `type=violates` returns only violations: "returns only the relationships of the type asked for".
- Another user's ids are `not_found`: the three files each have a case.

**Test counts** (integration; before, then after): core 41, unchanged; synergy 72, then 82 (10 list cases); sandbox-notes 6 and sandbox-tasks 6, unchanged. Unit: core gains 2 (`parseQueryParams`), synergy loses the old cursor cases and gains the paging cases. `pnpm turbo typecheck lint test build --force` (35 tasks), `pnpm prettier:check` and `pnpm test:integration` pass. A planted mistake (`<` changed to `<=` in the cursor comparison) made the paging test fail with "expected length 1 but got 2".

**Departures from the plan:**

- The handler is `createListRelationshipsHandler`, not `listEntityRelationships(linkableTypes)`.
- Two extra pieces came first: `parseQueryParams` in core (a bad `direction` needed the same 400 as a bad body), and the paging helper replaced `version-cursor.ts` instead of living beside it.
- The query compares `created_at` at millisecond precision (`date_trunc('milliseconds', …)`): Postgres keeps microseconds and a JS `Date` only milliseconds, so a cursor on the raw column repeats a row on two pages.
- A naming pass (Pratik, 2026-12-08): `RelatedEntity` / `relatedEntity` replaces "end" and "other end"; `RelationshipListRow`, `RelationshipCursor`, `ListRelationshipsOptions`; and `relation type` became `relationship type` (reason: one noun. `relation` clashes with Postgres and Drizzle's `relations`; `link` clashes with Tiptap's `Link` mark, `next/link` and `LinkableTypeServer`). The vault still says `relation type` (see open items).
- Pratik moved the integration test's helpers to longer names and dropped the comments that only point at another file.

**Decisions** (Pratik, 2026-12-08): page size 20, newest first, ties broken by `id`; one noun `relationship` and `relationship type`; keep `createCreateRelationshipHandler` and `createUpdateRelationshipHandler` (D273: a `create*` builds a value); comments only where they help (not for restating a name or pointing at another file).

**Pratik's questions (answers, one line each):**

- Why not fetch both directions in one call? Items would need a per-item direction, the panel shows two sections with two cursors, and a self relationship would match both columns; `direction` is an enum, so `both` can be added later without breaking anyone.
- What does `(a, b) < (c, d)` mean in the cursor SQL? A row comparison: `a < c`, or `a = c` and `b < d`; the pair keeps rows with equal times in a fixed order.
- Why `min(1)` on `type` and not on `cursor`? An empty `type` filters on a type nobody has and answers an empty 200, so it is a 400; an empty cursor already fails to decode and answers `invalid_cursor`.
- Is "the far end" the end of a traversal? No: one relationship has two ends, and the related entity is the one that is not the entity listed; there is no traversal.
- Is `Active` or `Edge` a better word than `Live` and `End`? No: `active` is a status, `live` means not deleted and allowed; an edge is the whole relationship, an end is one side.
- Are the extra blank lines Prettier's doing? Prettier writes one final newline; the editor's "render final newline" setting only draws a dimmed line number for it.

**Process:** the coach checked every file in a scratch worktree before handing it over, ran the query against a real database with a throwaway probe (microsecond ties, both directions, the type filter), and diffed Pratik's typed files against the checked copies. Caught: a function-type alias that made `parsed.data` `unknown` (4 typecheck errors in synergy), a stray editor auto-import in `contracts/index.ts`, and `toReversed` missing from the test's TypeScript library. The rename migration was generated with `drizzle-kit` by answering its rename prompts through a pseudo-terminal, then checked: `drizzle-kit generate` answered "No schema changes".

**Open items for the close-out:**

- Rename `relation type` to `relationship type` in the vault: about 15 notes (the Synergy overview, `violations-and-exceptions`, the PRD relationships page, foundations and scope pages, tickets 04 and 10, `spec.md`, `phase-3-additions-handover`, the phase plan, lesson 3 notes, lesson 8 brief). Update the overview's API section for `GET /entities/:id/relationships` (query, page, item shape, `relatedEntity`) and `/relationship-types`, and add `parseQueryParams` and the paging helper where the API docs name `parseRequestBody` and the cursor.
- Glossary: `relationship type`; the term `related entity`.
- Write the decisions: the one-noun rule and why, the millisecond cursor, "comments only where they help".
- Segment 7 still follows (a repeated id never answers 500); the PR is opened before it per plan.
- Candidates: a `parseRouteId` helper (the UUID check is now in six handlers); a `both` direction when a screen needs one merged list.


### Segment 7: A repeated id never answers 500

**Added in segment 4** (Pratik, 2026-11-30). **Model:** Sonnet 5.5, high. Runs after segment 6's tests and before the PR is opened, so the one code PR closes the open item from the lesson 5 handover ("creating with an id that already exists answers 500").

**Goal:** a create that repeats a client-generated `id`, with or without an `Idempotency-Key`, answers with the existing row's response or a 409, never 500. It covers notes, tasks and links.

**Decide first:** replay or 409. Recommended: the same `id` with the same content replays the stored result (so a retry of a lost response succeeds); the same `id` with different content answers 409. Reuse segment 4's idempotency repository and handler pattern for the providers rather than a second design. Check how the sandbox create routes sit with `withApiGuard` and the user lock.

**Steps:** to be planned by the segment's session from segment 4's handover and the routes it finds. Tests: a repeated create of each of note, task and link; a repeated `id` with other content.

**Verify:** `pnpm turbo typecheck lint test --force --output-logs=errors-only` and `pnpm test:integration --output-logs=errors-only` pass.

**Handover:**

**Built** on branch `feat/synergy/links` (sessions of 2026-12-08 and 2026-12-09; PR [sidekick#80](https://github.com/mehtapratik/sidekick/pull/80) was already open; Pratik commits and pushes to it). Pratik typed steps 1 to 4 and 6; the coach wrote steps 5a and 5b (tasks, the same pattern as notes) on Pratik's request. Every file matched the coach's checked scratch copy, except where noted:

- `contracts/errors.ts`: `ID_IN_USE` (`'id_in_use'`, 409).
- `repository/entities.ts`: `registerEntity` inserts with `.onConflictDoNothing({ target: entityIndex.id })` and throws `id_in_use` when no row comes back (a live, a deleted or another user's id). Three cases in `entities.test.ts`.
- `packages/foundation/core/src/api/create-or-replay.ts` (exported from `@sidekick/core/api`): `createOrReplay({ find, matches, create })` returns `{ ok: true, row } | { ok: false }`. No database, no Synergy type; the caller turns `{ ok: false }` into `createSynergyErrorResponse(new SynergyError(ID_IN_USE))`. 3 unit tests.
- Notes and tasks (`packages/features/_sandbox/{notes,tasks}/src/server.ts`): private `NoteRow`/`TaskRow`, `toNote`/`toTask` (the three builders of a response merged; `toNote` parses the jsonb body), `findNote`/`findTask`, `insertNote`/`insertTask`, and a repeat-safe `createNote`/`createTask`; `saveNote`/`saveTask` answer through `toNote`/`toTask`. Five new cases each in `notes.test.ts` and `tasks.test.ts`.
- Relationships: `createRelationship` (repository) inserts with `.onConflictDoNothing({ target: relationships.id })` and throws `id_in_use`; `api/create-relationship.ts` wraps the create in `createOrReplay` after the `Idempotency-Key` path, with `matches` = live, attached, same `fromId`, `toId`, `type` (default `untyped`) and `label ?? null`. Six cases in `create-relationship.test.ts` replace "answers 500 for a repeated id without a key".

**Test counts** (integration; before, then after): core 41, unchanged; synergy 82, then 90 (3 `registerEntity`, +6 relationship cases, minus the old 500 case); sandbox-notes 6, then 11; sandbox-tasks 6, then 11. Unit: core gains 3. `pnpm turbo typecheck lint test build --force` (35 tasks), `pnpm prettier:check` and `pnpm test:integration` pass. Planted mistakes, each failing the expected tests: no `ON CONFLICT` (3 `registerEntity` cases, 1 relationship case), `matches` forced to `true` (2 per provider), no `?? null` (only the "left out" case), no `existing.attached` (only the "no longer attached" case).

**Decisions** (Pratik, 2026-12-08 and 2026-12-09; record at close-out):

1. A repeat answers **201** with the stored row (the status of the first create); other content, a deleted row and another user's row all answer **409 `id_in_use`** with the same body, so a caller learns "taken" and nothing more. The exact code is kept on purpose (the status already says "taken"; a rate limit on failed creates is the real defence against probing, an open item).
2. The repeat-safe decision is **one helper in core** (`createOrReplay`), called from the **handlers**, which hold the user lock through the guard. The repository only refuses a taken id (`ON CONFLICT DO NOTHING`, then `id_in_use`); a provider that forgets the helper gets a safe 409, never a duplicate. A replay checks nothing else (not the entitlement, not the type's status) because it changes nothing.
3. `ON CONFLICT DO NOTHING` says "a row has this key", never whose or in which state. With the primary key on `id` alone, any row blocks; a composite key `(user_id, id)` would not conflict across users, and every reference in Sidekick points at `id` alone, so the key stays single.
4. **jsonb rule:** every jsonb column is read through one mapper (`toNote`) that parses with the contracts schema; no `as` cast on a database value, no `$type<>()` in place of a check; look at `customType` again only when many places read the same column and the rule gets forgotten (rule of three).
5. A test earns its place by failing for a mistake no other test catches (checked with mutations). `matches` compares the current stored row, so a repeat of a create after an edit is 409; the "edited" tests in notes and tasks add no branch (candidates to delete).

**Departures from the plan:** the helper lives in core, not in Synergy; it is called in the handlers, not the repository; `registerEntity` and `createRelationship` got `ON CONFLICT DO NOTHING` as the fallback for ids the handler cannot see; `toNote`/`toTask` and the row interfaces are new (not in the plan); relationships went test first (red), then repository, then handler.

**Pratik's questions (answers, one line each):**

- Should the error be vague instead of `id_in_use`? No: the 409 already says "taken"; only a rate limit stops probing.
- The check will repeat in every provider: should there be a generic helper, and should it be in core? Yes to both: `createOrReplay` in core, which returns a result and throws no Synergy type.
- With a composite key, could `onConflictDoNothing` tell whose or which state? No, with either key; a composite key would not conflict across users at all.
- What are `jsonb` and `parse`, and what about `customType`? `jsonb` accepts any JSON, so Drizzle types it `unknown`; zod's `parse` checks the shape at runtime; `customType` hides the check in the schema and runs on every read, so we keep the explicit parse in the mapper (decision 4).
- Are the "left out", "changed" and "self relationship" tests needed? "Left out" yes (the only guard of `?? null` and the default type); "changed" was redundant, swapped for "no longer attached" (the only guard of `existing.attached`); a self relationship is `cycle` for a reference type (already tested) and **allowed for an association type** (see open items).

**Process:** the coach checked every file in a scratch worktree before handing it over, diffed Pratik's files against the checked copies, and planted mistakes to watch the tests fail. Caught: dead code left after a `catch` (typecheck and lint do not flag it), and a missing `[ ]` in `const [createdRow] = await …returning()` (an array is always truthy, so the `id_in_use` check never fired; typecheck named the line).

**Open items for the close-out:**

- Write D272 (idempotency rules), now with the id rule: `id_in_use`, the one answer for three cases, replay by `createOrReplay`; add `id_in_use` (409) to the overview's error list; extend `idempotent-api.md`, `best-practices.md` D9 and the agent guide's line.
- Record the jsonb rule and the mutation rule for tests as coding standards; list `createOrReplay`, `toNote` and `toTask` where the API docs name the providers' pattern.
- Open item for lesson 10: **a self relationship (`from = to`) is allowed for association types** (`related-to`, `violates`: 201) and refused for reference types (`cites`, `untyped`: 409 `cycle`). A passage link inside one entity may need it; decide then, and add a test.
- A rate limit on failed creates (id probing) for the hardening phase.
- Candidates: the "conflict to response" lines (`createSynergyErrorResponse(new SynergyError(ID_IN_USE))`) now exist three times (notes, tasks, relationships), so a shared one-liner meets the rule of three; delete the "edited" tests in notes and tasks; pruning of `idempotency_keys` still waits for the first pruning job.
