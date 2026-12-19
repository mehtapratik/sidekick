---
publish: true
id: plan.phase-3.lesson-8-lists-and-supersede
title: "Synergy Lesson 8: Lists and Supersede"
created: 2026-11-01
updated: 2026-12-19
kind: plan
version: 1.3.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - graph
   - postgresql
status: completed
---

> **Post note (2026-12-19):** this lesson shipped in six segments as [sidekick#90](https://github.com/mehtapratik/sidekick/pull/90). The decisions below replaced the Steps (no `/links` routes; `POST /relationships` takes a `role`). The segments changed more: `parent_role` is a generated column; the 422 refusals have their own codes (`not_a_list`, `not_a_member`, `type_fixed`), never `validation_failed` ([[D287]]); a retype to or from `superseded-by` is `type_fixed`; `PATCH { attached: false }` also takes a list's members and also ends a supersede. The segment handovers below hold the details; the [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/01-walkthrough|walkthrough]] is the reproducible record.

> **Lesson 8 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-7-staleness/00-brief|lesson 7]]. Next: [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief|lesson 9]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** list links (one source, an ordered list of targets, each member a complete edge with its own type) and supersede (an old entity points to each replacement, and the first replacement marks it superseded after the user confirms).

**Implements:** the overview's Tables (`relationships`: role, composite FK, positions) and Write path ("Supersede") ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]); [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (supersede).

**Learning payoff:** a composite foreign key that makes a bad row impossible instead of checking for it in code (and why Postgres skips a composite FK when any column is null, which is why `type` is NOT NULL); CHECK constraints across columns; fractional positions (lexorank) so a move writes one row; a request that answers `confirmation_required` until it is confirmed.

**Coach reads first:** the overview's `relationships` bullet in full, the relationships PRD page, lesson 6's relationships table and cycle check.

## Handover from lesson 7

Lesson 7 ([[04-phases/03-synergy/00-lessons/lesson-7-staleness/01-walkthrough|walkthrough]], [sidekick#84](https://github.com/mehtapratik/sidekick/pull/84)) left the repo like this:

- **Marks and attention.** Every item of `GET /entities/:id/relationships` carries `mark` (`changed`, `edited`) and `attention` (`urgent`, `standard`) for a reference; both are left out when there is nothing to show ([[D283]]). `decideRelationshipStaleness` in `api/relationship-staleness.ts` decides them from the kind, the state, the snapshot and the target's index row. Where this brief says "red", read `urgent`.
- **Superseded already counts.** A target with status `superseded` gives attention `urgent` today (proved in `staleness.test.ts` by setting the status in SQL, because nothing sets it before this lesson). Step 5's "referencers get the red mark" is a check on the existing rule, not new code.
- **The roll-up.** `GET /entities/:id` carries `rollUp: { attention?, relationshipIds }`, built by `readEntityWithRollUp` in `api/read-entity.ts` from `listOutgoingReferences` (live references, inner join on `to_id`, sorted `created_at, id`). **The status `PATCH` answers the same body**, so the supersede route that sets `superseded` must answer `readEntityWithRollUp` too. A list row has no `to` and drops out of that inner join: check that list members (complete edges) are the rows it reads.
- **The snapshot route.** `PATCH /relationships/:id/snapshot` with `{ toVersion, toRevision }` (`moveRelationshipSnapshot`); 409 `snapshot_outdated`, 422 `not_a_reference`. A reference that is a list member has a snapshot like any other.
- **Rules to keep.** A malformed path id answers 404 `not_found` ([[D282]]); the `z.uuid()` check now sits in seven handlers, so a `parseRouteId` helper is due. Every write is `withUserLock(...)` and records events with `recordEvent`; a new event kind needs `OUTBOX_EVENT_KINDS`, `OutboxPayloads` and a `db:generate` migration.
- **Dev:** migrated through Synergy `0018`. Tests: integration core 41, synergy 116, sandbox-notes 11, sandbox-tasks 11; Synergy unit tests 57. Every segment's Verify ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`.
- **Open:** the roll-up lists only the strongest level (revisit when a 3b screen needs both); B26 (attention rule in SQL); `LINKABLE_TYPES` is copied into six integration test files; `RelationshipState` may become `RelationshipAvailability`.

## Steps

**Good to write yourself:** the composite foreign key and its CHECK constraints (step 1).

1. **List columns.** `role` (`solo`, `list`, `member`), `parent_id`, `parent_role` fixed to `list` by a CHECK, `position`, and the composite FK `(parent_id, from_id, type, parent_role) → (id, from_id, type, role)`. A list row has no `to`; solos and members do (CHECK). Unique `(parent_id, position)`, partial on live rows.
2. **Positions.** A small lexorank helper: a key between two keys, before the first, after the last. Creating, moving and removing a member writes one row.
3. **Routes.** `POST /links` creates a list row and members; `PATCH /links/:id` moves a member (`position`). The cycle check from lesson 6 runs for each member that is a reference.
4. **Supersede.** `superseded-by` (system relationship type, kind reference) from the old entity to each replacement, any number of them. Creating the first one answers 409 `confirmation_required` with how many entities reference the old one, until the request sends `confirm`; then it sets the old entity's status to superseded. Removing the last one sets it back to active. Emits status changed with the link events.
5. **Prove it.** Integration tests: a list keeps its order through inserts and moves; a member can't point at another member or have a different `from` or `type` (the database refuses it); supersede asks for confirmation, marks the old entity, and reverses cleanly when the last successor link goes; two successors work; a supersede loop is refused by the cycle check; referencers of the old entity get the `urgent` attention from lesson 7.

**Exit check:** step 5 green in CI. With lesson 5, proves the exit criterion "deprecate and supersede work".

**Unit-test candidates:** the lexorank helper.

**Out of scope:** the supersede confirmation UI (Phase 4), deleting a replacement (blocked in lesson 11).

## Decisions settled before the segments

Pratik agreed these in the planning session (2026-12-13). Where they differ from the Steps above, they win.

1. **No `/links` routes** ([[D277]]: one noun, relationship). `POST /relationships` takes a `role`. With no role, or `solo`, the body is the same as today. `list` takes `{ id, fromId, type, label?, members: [{ id, toId }] }` with one member or more. `member` takes `{ id, parentId, toId, after? }`, and its `from` and `type` come from the list, not from the client. A new `GET /relationships/:id` returns one relationship; for a list, it also returns the live members in position order. Tests need it to prove order, and 3b needs it.
2. **Position keys come from the `fractional-indexing` package** (v4, CC0, no dependencies), wrapped in our own `createPositionBetween` with unit tests. A hand-written lexorank usually breaks at the edges. Pratik confirmed it on 2026-12-13.
3. **`position text COLLATE "C"`.** The default collation sorts like a dictionary (`a` < `B`), but the keys sort in byte order (`B` < `a`), so `ORDER BY position` could come back in the wrong order with no error. Pratik confirmed it on 2026-12-13.
4. **A move is `PATCH /relationships/:id { after: memberId | null }`.** `null` puts the member first. The server makes the key; the client never makes one. A member that is already in that place answers 200 and writes nothing. The event is `relationship.updated` with `fields: ['position']`: no new event kind. Requirement: [[D91]] (reorder the members of a list link).
5. **The list row has no target.** `to_id`, `to_version` and `to_revision` may be null, and one CHECK says that a list row has none of the three and a solo or a member has all three. The contract gets `role`, `parentId?` and `position?`; `toId`, `toVersion` and `toRevision` become optional. The composite FK uses NO ACTION, so the database refuses a type change on a member. A type change on a list answers 422 `validation_failed` and goes to the backlog.
6. **Delete.** Deleting a list tombstones the list row and its live members under one `deletion_batch_id`. Deleting a member writes one row. A list with no members stays.
7. **Supersede uses `POST /relationships` with `type: 'superseded-by'` and `confirm: true`,** as the API table says, solo only. 409 `confirmation_required` carries `referencedBy`: the number of distinct entities with a live reference (not an association) to the old entity. The server asks only while the old entity is not `superseded` yet. The response is the relationship (201), not the entity body; the client reads `GET /entities/:id` again. This replaces the lesson 7 Handover's note that the supersede route answers `readEntityWithRollUp`.
8. **Status is `superseded` only while a live `superseded-by` link leaves the entity.** A retype to or from `superseded-by` answers 422 `validation_failed`. A status `PATCH` on a superseded entity answers 409 with a new code `entity_superseded`. Removing the last link sets `active`, also when the entity was `deprecated` before ([[D206]] as written); the close-out adds a backlog item for this.

**Pratik's questions in planning** (for the close-out notes):

- Does a member store its list's id in `from_id`? No: `from_id` is the source entity, as on the list row; the list's id goes in `parent_id`.
- Why not store the list row's id in `to_id` and drop `parent_id`? The member would lose its target, `to_id`'s FK to `entity_index` would have to go, and every query that reads `to_id` as "the target entity" would need a `role` filter. The copied `from_id` and `type` are on purpose: each member is a complete edge, and the composite FK keeps the copies equal.
- Must every member of a `cites` list be `cites`? Yes, and the composite FK enforces it with no code.
- Why move members? [[D91]] (reorder the members of a list link); the order is the list's meaning.
- Why not numbers like 0.5, 0.25? A float keeps about 52 binary digits, so about 50 inserts at one place make a midpoint equal a neighbour. String keys grow by one character instead (`a0V` and `a0W` give `a0VV`). Postgres `numeric` would work but moves the midpoint math into SQL; the library is less work.

## Segments

This lesson runs in six segments, each a fresh session (the lessons-mode skill's session economy). The Steps above say what gets built; the decisions above say the shape; the segments say in which order and how each piece is checked.

**How to run a segment:**

1. Start a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`) with the segment's model, and this prompt: "Run Synergy lesson 8, segment N. Follow lessons mode. Read the lesson 8 brief (Handover from lesson 7, Decisions settled before the segments, segment N, and the Handover of every earlier segment) and only the files segment N lists."
2. Open with the segment briefing, then settle the segment's **Decide first** items with Pratik before the first step. Each one has a recommendation.
3. Coach one functional unit at a time, each checked first in a scratch worktree. Run tests with `--output-logs=errors-only` and show only failures; show diffs, not whole files.
4. When **Verify** passes, Pratik commits and pushes to `feat/synergy/lists-and-supersede`. The coach then fills in the segment's **Handover** in this file and ends the session.

All commands run from the repo root, `~/Projects/sidekick`. One branch for the lesson, `feat/synergy/lists-and-supersede`, created from `main` in segment 1; one code PR, opened in segment 6. The close-out (walkthrough, notes, plan ✅, Handover in lesson 9's brief, live docs, datums from D284) is its own session after the PR merges.

**Models:** Sonnet 5.5. Medium effort for segments 2, 4 and 6; high effort for segments 1, 3 and 5 (composite FK, list create with per-member checks, the confirm-then-act flow). Move one segment to Opus only when a design question stalls it.

**Every Verify** ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, because `next build` catches route typing that typecheck misses.

**Every new migration** comes from `pnpm db:generate` at the root (its `.sql`, snapshot and journal move together), then `pnpm db:migrate`. When drizzle-kit asks a question (a rename, for example), run it from `packages/platform/synergy` instead, because Turbo blocks the arrow keys. Never edit an applied migration ([[D280]]).

### Segment 1: The list columns and the composite FK

**Model:** Sonnet 5.5, high. **Brief step:** 1. **Pratik designs and writes the FK and the CHECKs** (the brief's "good to write yourself").

**Goal:** the database alone refuses a bad list row. No API change yet, apart from the type fallout of a nullable `to_id`.

**Read first:** `packages/platform/synergy/src/db/schema/relationships.ts`, `src/db/migrations/0014_relationships.sql`, `src/contracts/relationship.ts`, `src/api/relationship.ts` (`toRelationship`), and one integration test that runs SQL directly (`tests/integration/staleness.test.ts` sets a status in SQL).

**Concept lesson first (before Decide first):** Pratik agreed to decisions 2 and 3 in planning; show them in practice before the migration.

1. Fractional keys: why integer positions renumber every row after an insert, and how a key between two keys writes one row. Show `generateKeyBetween('a0', 'a1')` and the keys before the first and after the last.
2. Collation: run `SELECT x FROM (VALUES ('a'), ('B')) v(x) ORDER BY x;` with the default collation and again with `COLLATE "C"` in the Supabase SQL editor (or `psql` on the dev database), and compare the order.
3. Why Postgres skips a composite FK when any column is null (MATCH SIMPLE), which is why `type` is NOT NULL and why a solo row (`parent_id` null) is not checked by the FK at all.

**Decide first:**

- **The FK target.** A composite FK needs a unique constraint on the columns it points at. Recommended: `UNIQUE (id, from_id, type, role)`, named `relationships_list_key`. It is wider than the primary key, so it can never refuse a row the primary key accepts.
- **`parent_role`.** Recommended: a real column, `text`, with a CHECK `parent_role IS NULL OR parent_role = 'list'`, and a CHECK that `parent_id` and `parent_role` are both null or both set. A generated column can't be part of an FK that Drizzle generates cleanly; verify this before choosing it.

**Steps:**

1. Create the branch: `git switch main && git pull && git switch -c feat/synergy/lists-and-supersede`. Run the baseline `pnpm test:integration --output-logs=errors-only` and record each package's count in the Handover (lesson 7 ended at core 41, synergy 116, sandbox-notes 11, sandbox-tasks 11).
2. Schema `packages/platform/synergy/src/db/schema/relationships.ts`:
   - `role` CHECK widened to `solo`, `list`, `member`.
   - `to_id`, `to_version`, `to_revision` nullable; CHECK `(role = 'list') = (to_id IS NULL)`, and the snapshot is null exactly when `to_id` is null. Keep `relationships_snapshot_check` for the rows that have one.
   - `parent_id uuid`, `parent_role text`, `position text COLLATE "C"`. A member has all three; a list or a solo has none (CHECK on `role`).
   - `UNIQUE (id, from_id, type, role)` and the composite FK `(parent_id, from_id, type, parent_role) → (id, from_id, type, role)`.
   - Unique index `(parent_id, position) WHERE deleted_at IS NULL`.
   - Update the table's doc comment ("Only solo relationships exist so far").
   - Gotcha: Drizzle may not emit `COLLATE "C"` from the column builder. If `db:generate` leaves it out, add it with a `customType` (`dataType: () => 'text COLLATE "C"'`), not by editing the generated SQL.
3. `pnpm db:generate`, read the `.sql`, then `pnpm db:migrate`. The migration is `0019_*`.
4. Fix the type fallout of the nullable columns: `src/contracts/relationship.ts` (`relationshipSchema` gets `role`, `parentId` and `position` optional, `toId`, `toVersion`, `toRevision` optional), `src/api/relationship.ts` (`toRelationship`), the outbox payloads that carry `toId`, and every place `pnpm turbo typecheck` names. Solo behaviour does not change.
5. Integration test `packages/platform/synergy/tests/integration/relationship-lists-schema.test.ts`, inserting rows in SQL as `app_runtime` for one user: a list with members is accepted; a member whose parent is a member is refused (FK); a member with another `from_id` or `type` than its list is refused (FK); a list row with a `to_id` is refused (CHECK); a solo or member without `to_id` is refused (CHECK); two live members with the same position in one list are refused (unique index), and a tombstone may share it; a type change on a member is refused (FK). Assert on the constraint name in the error, not only on "it throws".

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: synergy grows by the new schema tests; the rest unchanged.
- The standard Verify above.

**Handover (segment 1, 2026-12-14):**

- **Built.**
   - Migration `0019_nice_shadowcat` and `db/schema/relationships.ts`: `role` is `solo`, `list` or `member` (`RELATIONSHIP_ROLES` in `contracts/relationship.ts`); `to_id`, `to_version`, `to_revision` are nullable; `parent_id`; `parent_role` (generated, see below); `position` (`bytewiseText`, a `customType` in `db/schema/columns.ts` that writes `text COLLATE "C"`).
   - Constraints: `relationships_list_key` UNIQUE `(id, from_id, type, role)`; `relationships_parent_fk` `(parent_id, from_id, type, parent_role) → (id, from_id, type, role)`, NO ACTION; `relationships_target_check` (`num_nulls` of the three target columns is 3 for a list and 0 for the rest); `relationships_member_check` (`num_nulls` of `position`, `parent_id`, `parent_role` is 0 for a member and 3 for the rest); `relationships_role_check` widened; unique index `relationships_parent_position_idx` on `(parent_id, position)` where `deleted_at IS NULL`. `relationships_snapshot_check` is unchanged (a NULL comparison passes a CHECK).
   - Type fallout: `TargetedRelationshipRow`, `hasTarget` (exported) and `requireTarget` and `toRelationshipEnds` (private) in `repository/relationships.ts`; `RelationshipEnds` is exported from `repository/outbox.ts` with an optional `toId`, and `relationship-update-plan.ts` uses it; `relationshipSchema` has `role`, optional `parentId`, `position`, `toId`, `toVersion`, `toRevision`; `toRelationship` fills them. Both list queries (`listRelationships`, `listOutgoingReferences`) return `TargetedRelationshipRow` through `requireTarget`.
   - Test `tests/integration/relationship-lists-schema.test.ts` (seven tests, each asserting the constraint name through `cause.constraint_name`). Mutation-checked: without `COLLATE "C"` the order test fails; with `type` taken out of the FK, the "another type" and "type change" tests fail. The file was first named `relationship-list-schema` (singular) and renamed to `relationship-lists-schema` after the commit, as the step said.
- **Departures from the plan.**
   - `parent_role` is a **generated** column (`CASE WHEN parent_id IS NULL THEN NULL ELSE 'list' END`, stored), not a real column with CHECKs. The brief said Drizzle can't generate an FK on a generated column cleanly; it does, and Postgres accepts it. So there is no `parent_role` CHECK and no "both null or both set" CHECK for it.
   - **drizzle-kit writes the FK before the UNIQUE it needs**, and the migration fails (`there is no unique constraint matching given keys`). One line was moved by hand in the unapplied `0019` (the `relationships_list_key` statement above `relationships_parent_fk`). The same trap waits for any later migration that adds an FK to a new unique key in one go. `relationships_target_check` keeps two trailing spaces in the schema file because the snapshot stores the exact text; do not clean them up.
   - The unique index is `(parent_id, position)`, in that order, for "the members of list X, in order".
   - Every relationship in an API response now carries `role` (`"solo"` for all existing rows): the one visible change for solo rows.
   - The `relationship.snapshot_moved` event takes its "to" counters from `requested`, because the updated row's counters are nullable now.
- **Pratik's questions and the answers.**
   - The composite FK points at the same table (a self-reference). The UNIQUE on `(id, from_id, type, role)` exists because Postgres only lets an FK point at columns that are unique together; it can never refuse a row the primary key accepts.
   - `M3` with a member as parent and `parent_role = 'member'`: with a real column the FK would accept it (the member row matches) and only a CHECK refuses it; a generated column cannot be written at all. That is why the generated column was chosen.
   - A separate table for members: rejected. It does not remove the "parent must be a list" problem, and every reader of edges (cycle check, roll-up, staleness, backlinks) would need a `UNION`.
   - Lists as a `relationship_groups` table (a list is a logical grouping, not a relationship; `relationships` would have only solos and members with a `group_id`): a valid design, rejected for now. A mention points at the list (D65), so the group would need `attached`, `mentioned` and the anchor columns, and lesson 9's mention reconciliation would branch on two tables; it also reverses D65, D277 and decisions 1, 4, 5 and 6. Revisit when more than one or two queries need a list-specific branch, or when a group must exist with no mention. **Write it into the lesson 8 notes as the named alternative.**
   - Why `type` is NOT NULL: a composite FK is skipped when any of its columns is null (MATCH SIMPLE). Shown with temp tables in the concept lesson.
- **Open for the next segments.**
   - `requireAllowedChange` calls `requireTarget`, so a `PATCH` on a **list** row that is not a pure removal throws a plain `Error` (500) until segment 4 decides what a list update checks. A snapshot `PATCH` on a list is a permanent 422 `not_a_reference`. `deleteRelationship` tombstones only the row it is given (segment 4 adds the members).
   - Segment 3 must prove that the inner joins in `listRelationships` and `listOutgoingReferences` leave the list row out and keep the members, and check the replay comparison in `api/create-relationship.ts` (it compares `existing.toId === toId`; `toId` can be null now).
   - A list row is inserted with `attached: true` because `relationships_live_check` needs `attached` or `mentioned`.
   - Backlog at close-out: retyping a list (decision 5); the status a removed supersede returns to (decision 8).
- **Counts.** Integration: core 41, synergy 123 (116 + 7), sandbox-notes 11, sandbox-tasks 11. `--output-logs=errors-only` hides the pass counts; to see them: `pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "`. The standard Verify passes (35 of 35 tasks, Prettier clean). Dev is migrated through Synergy `0019`.
- **Segment 2 facts.** `fractional-indexing` v4 gives `a0` for an empty list, `a1` after `a0`, `Zz` before `a0`, `a0V` between `a0` and `a1`, and 50 inserts at one place reach `a000000000G` (11 characters). `Zz` sorts first only under byte order, which is why the column is `COLLATE "C"`. `src/repository/positions.ts` does not exist yet.

### Segment 2: The position helper and the list contracts

**Model:** Sonnet 5.5, medium. **Brief step:** 2 and the contracts for 3.

**Goal:** a pure, unit-tested way to make a key, and the zod shapes of every list request.

**Read first:** segment 1's Handover, `src/contracts/relationship.ts`, `src/api/relationship-staleness.test.ts` (unit-test style).

**Decide first:**

- **The helper's shape.** Recommended: `createPositionBetween(before: string | undefined, after: string | undefined): string` in `src/repository/positions.ts`, and `createPositions(count)` for a new list's members (it calls `generateNKeysBetween`). It throws on `before >= after`, which only a bug can cause.
- **Where the `after` lookup lives.** Recommended: not here. The helper takes keys, not ids; the repository in segments 3 and 4 reads the neighbour keys under the user lock.

**Steps:**

1. Add the dependency: `pnpm -C packages/platform/synergy add fractional-indexing@^4.0.0` (full `^x.y.z` range, per the conventions).
2. `packages/platform/synergy/src/repository/positions.ts`: `createPositionBetween` and `createPositions`, each with a JSDoc one-liner.
3. Unit tests `packages/platform/synergy/src/repository/positions.test.ts`: the first key of an empty list; before the first; after the last; between two neighbours; 50 inserts at the same place still sort in insert order; every key sorts the same with JavaScript's `<` as with byte order (the reason for `COLLATE "C"`); `before >= after` throws.
4. Contracts in `packages/platform/synergy/src/contracts/relationship.ts`: `createRelationshipRequestSchema` becomes a discriminated union on `role` (`solo` default, `list`, `member`, plus `confirm?: boolean` on solo for segment 5); `updateRelationshipRequestSchema` gets `after: z.uuid().nullable()`; a `relationshipWithMembersSchema` for `GET /relationships/:id` (a relationship plus `members?: Relationship[]`). Export from `src/contracts/index.ts`. Keep the refusal of an empty PATCH body. No per-schema `message` (D252).

**Verify:**

- `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`: the new unit tests pass.
- The standard Verify above.

**Handover (segment 2, 2026-12-15):**

- **Built.**
   - Dependency `fractional-indexing@^4.0.0` in `packages/platform/synergy/package.json`.
   - `src/repository/relationship-positions.ts`: `createRelationshipPositionBetween(before?, after?): string` and `createRelationshipPositions(count): string[]`; the first throws when `before >= after`. The helper takes keys, never ids; the repository in segments 3 and 4 reads the neighbour keys under the user lock. Test `relationship-positions.test.ts` (nine tests: empty list, before the first, after the last, between, 50 inserts at one place stay in order with no duplicate, every key sorts the same with `<` as in byte order, the throw, `createRelationshipPositions` for 3 and 0). Mutation-checked: without the guard only the throw test fails.
   - `src/contracts/relationship.ts`: `createSoloRelationshipRequestSchema` (`role: z.literal('solo').default('solo')`, plus `confirm?`), `createListRelationshipRequestSchema` (`type` required, `members: [{ id, toId }]` with at least one), `createMemberRelationshipRequestSchema` (`{ id, parentId, toId, after? }`), the union `createRelationshipRequestSchema` (`z.discriminatedUnion('role', …)`), `CreateRelationshipRequest` as a `type` (an interface cannot extend a union), a shared `relationshipLabelSchema`, `after: z.uuid().nullable()` on `updateRelationshipRequestSchema` (the empty-body refusal stays), and `relationshipWithMembersSchema` / `RelationshipWithMembers` (a relationship plus optional `members`). All exported from `contracts/index.ts`. Test `contracts/relationship.test.ts` (ten tests).
- **Departures from the plan.**
   - Names: Pratik chose the file `relationship-positions.ts`; the functions are `createRelationshipPositionBetween` and `createRelationshipPositions`, not Pratik's `positionRelationshipBetween` and `positionRelationships` (D273: `create*` builds a value; these return a key, not a relationship).
   - **`POST /relationships` stays on `createSoloRelationshipRequestSchema` until segment 3.** The union does not compile in the handler (`toId` is not on a list). A `role: 'list'` or `'member'` request answers 422 until segment 3 adds the branches; segment 3 switches the handler to `createRelationshipRequestSchema`.
   - **`after` on a member create** (the brief only said `after?`): left out means last, `null` first, a member id right after that member. The same meaning as the move in decision 4.
   - A body without `role` now parses with `role: 'solo'` filled in, so `hashRequest` gives a new hash for the same request: a retry with an old `Idempotency-Key` across this change would answer 422 `idempotency_key_reused`. Dev only.
- **Facts about `fractional-indexing` v4.0.0** (segment 1's notes were for the idea, these are the real API).
   - It takes `null` or `undefined` for "no neighbour".
   - It returns a key for **swapped** neighbours (`'a1'`, `'a0'` gives `a0V`) without an error. It throws only for equal keys, with an empty message (`" >= "`). That is why our guard exists.
   - `generateNKeysBetween(undefined, undefined, 3)` gives `a0`, `a1`, `a2`; a count of 0 gives `[]`.
- **Pratik's questions and the answers.**
   - Should the position helper move out of Synergy into a generic utility? No: D276 (a generic helper on the third case), one user today, the collation rule belongs to the `relationships.position` column, `@sidekick/core` is server code that `apps/www` may not import (D258). Move it when a second feature orders rows (a project's tasks, a drag-to-reorder UI in Phase 4); then drop the `Relationship` prefix.
   - In the list's `members`, why `id` and `toId`, and not `fromId`? `id` is the new member row's id, made by the client so a retry is safe (D272); `toId` is the target, written into the row by this very request (nothing is stored yet, so no join is saved); `fromId` is on the list once, and the server copies it and the `type` into every member (the composite FK checks the copies).
- **Open for segment 3.**
   - `after` on a member create is read in segment 3's handler; the neighbour keys come from the repository under the user lock.
   - Replace `createSoloRelationshipRequestSchema` in `api/create-relationship.ts` with the union and branch on `role`.
   - The solo `confirm` field is read in segment 5 only; the handler ignores it until then.
   - Parameter style: Pratik wrote `before?: string, after?: string`; I prefer `string | undefined` (a caller must state "no neighbour"). Left as Pratik wrote it.
- **Counts.** Unit: synergy 76 (57 + 19). Integration unchanged: core 41, synergy 123, sandbox-notes 11, sandbox-tasks 11. The standard Verify passes (35 of 35 tasks, Prettier clean). The first `typecheck` of `@sidekick/www` failed on a missing `@emnapi/core` in Pratik's `node_modules` (a local install problem after `pnpm add`, not a code problem); `pnpm install --frozen-lockfile` fixed it and the lockfile has only the `fractional-indexing` lines.

### Segment 3: Create a list, add a member, read a list in order

**Model:** Sonnet 5.5, high. **Brief step:** 3 (create and read).

**Goal:** `POST /relationships` makes a list with its members or adds one member, and `GET /relationships/:id` reads a list in order.

**Read first:** segments 1 and 2 Handovers; `src/api/create-relationship.ts`; `src/repository/relationships.ts` (`createRelationship`, `requireLiveEnds`, `requireActiveRelationshipType`); `src/repository/cycle-check.ts`; `apps/app/src/app/api/synergy/relationships/route.ts` and `[id]/route.ts`; `tests/integration/create-relationship.test.ts`.

**Decide first:**

- **One repository function per role.** Recommended: `createRelationshipList` and `addListMember` beside `createRelationship`, each `withUserLock`; the handler picks one by `role`. One function with branches on role grows three times the checks in one body.
- **The checks for a list create, in order.** Recommended: the source is live and unlocked once; the type is active once; for each member, the target is live and unlocked and, for a reference type, `wouldCloseCycle` is false. The first failure throws, and D268 rolls back every row. The list row's `to_*` columns stay null.
- **Repeat-safe create by id (D272).** Recommended: a repeated list id answers 201 only when the list row and its members (ids and targets, in order) are still what the request would create; anything else is `id_in_use`. A member id already used anywhere is `id_in_use`.
- **Is the list row part of `GET /entities/:id/relationships`?** Recommended: no. The inner join on `to_id` already leaves it out; members show as plain edges with `parentId` and `position`. Check that `listOutgoingReferences` (the roll-up) reads the members, as the lesson 7 Handover asks.

**Steps:**

1. `createRelationshipList` in `src/repository/relationships.ts`: the checks above, the list row (`attached: true`), then the members with `createPositions(n)` and each target's snapshot, one `relationship.created` event per row.
2. `addListMember`: reads the live list (404 for a missing or foreign one, 422 `validation_failed` for a parent that is not a list), checks the target and the cycle, takes the key between `after`'s position and the next one (or after the last when `after` is left out), inserts one row.
3. `src/api/create-relationship.ts`: dispatch on `role`; the `Idempotency-Key` path is unchanged.
4. `getRelationshipWithMembers` in the repository and a `GET` handler in `src/api/read-relationship.ts` (404 per D282 for a malformed id); export it from `src/server.ts` and add `GET` to `apps/app/src/app/api/synergy/relationships/[id]/route.ts`.
5. Integration test `packages/platform/synergy/tests/integration/relationship-lists.test.ts`: a list with three members reads back in order; adding a member after the first puts it second, after none puts it last; a member's target in a loop is refused with `cycle` and nothing is written; a locked target is `locked`; a repeated list create replays; the entity's relationships list shows the members and not the list row; the roll-up reads the members.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: passes; record counts.
- The standard Verify above.

**Handover (segment 3, 2026-12-17):**

- **Built.**
   - `repository/relationships.ts`: `listMembers` (live members, `ORDER BY position`), `MemberRelationshipRow` and the private `requireMember` (a row with `parentId` and `position` set), the private `requireLinkableTarget` (target live and unlocked, no loop for a reference type, returns the target's index row), `createRelationshipList` (returns `RelationshipListRows { list, members }`), `addListMember`, and `getLiveRelationshipDetail` with `RelationshipDetailRows { relationship, members? }` (live only; members only for a list).
   - `repository/relationship-list-neighbours.ts`: `findRelationshipNeighbourPositions(members, insertAfterId)`, pure: `undefined` = last, `null` = first, an id = right after that member; answers `undefined` when the id is not a member. `insertAfterId` is a required parameter, so a caller cannot forget it and append by accident.
   - `api/relationship-replay.ts`: the pure replay rules `matchesSoloCreate`, `matchesListCreate` (list row and members as ordered `(id, toId)` pairs), `matchesMemberCreate` (live member of the same list with the same target; the place is not compared).
   - `api/create-relationship.ts`: parses the union schema and dispatches on `role` in `createOrReplayByRole` to `createSoloOrReplay`, `createListOrReplay` and `createMemberOrReplay`. `POST` with `role: 'list'` answers 201 with the list and its members; `role: 'member'` answers 201 with the member. The `Idempotency-Key` path is unchanged.
   - `api/read-relationship.ts` and `GET /api/synergy/relationships/:id` (`readRelationshipHandler`, exported from `server.ts`, no `lockUser`): 404 `not_found` for a malformed, missing, deleted or foreign id; a list carries `members`, a solo and a member do not. `toRelationshipWithMembers` in `api/relationship.ts`.
   - `contracts/errors.ts`: `not_a_list` and `not_a_member`, both 422.
   - Tests: `tests/integration/relationship-lists.test.ts` (repository: list create, add member, the roll-up reader; 18 tests), `tests/integration/relationship-list-api.test.ts` (the routes; 18 tests), `src/repository/relationship-list-neighbours.test.ts` (6), `src/api/relationship-replay.test.ts` (21). Mutation-checked: without the cycle check only the loop test fails; ignoring `after` fails three tests; ignoring the members' targets in the replay rule fails one unit test; `ORDER BY created_at` instead of `position` fails three order tests.
- **Departures from the plan.**
   - **`not_a_list` and `not_a_member` (422), not `validation_failed`.** Core's `validation_failed` is a 400 with an `issues` array; the same code at 422 with no `issues` would give clients two bodies under one code. 400 is for input of the wrong shape, 422 for a valid request that the rules refuse, 409 for a conflict with a row's state (the error table in the overview). Segment 4's "type on a list or a member" and decision 5's "422 `validation_failed`" must also use a dedicated code.
   - The HTTP tests are in `relationship-list-api.test.ts` and the repository tests in `relationship-lists.test.ts` (the brief had one file), because only the HTTP tests need the Supabase mock. The brief's "roll-up reads the members" is proved at its data source (`listOutgoingReferences`), and the entity's relationship list is proved over HTTP.
   - The replay rules are a pure module (D276), not inline `matches` lambdas. The solo rule now also requires `role === 'solo'`: before, a member row with the same ends and type would replay as a solo create.
   - `listMembers` and `RelationshipListRows.members` use `MemberRelationshipRow` (not `TargetedRelationshipRow`), so a position needs no cast.
   - **Naming rule (Pratik, 2026-12-17):** a type tied to the database ends in `Row` or `Rows`; a contract type (`Relationship`, `RelationshipWithMembers`) has no suffix. The close-out adds it to the architecture invariants.
   - The member's position is looked up from all live members of the list (`listMembers`), not from a SQL neighbour query: a list is small, and the rule is a pure function.
- **Pratik's questions and the answers.**
   - Router in the repository or in the handler? The handler: it already switches on `role` because find, match and body differ per role; the repository keeps three verbs with exact return types.
   - Can members mix types? No: one list has one `type`, every member copies it (the composite FK enforces it), and the list's kind decides the cycle check for all members.
   - A repeated list create that changed the members or their order? 409 `id_in_use`, one body for every conflict (D272). The server stores no previous request; it compares the request with the rows now.
   - 400 or 422, and should core change? No, see the departure above.
   - Why can `!list` and a short member count only mean "id taken"? `onConflictDoNothing({ target: relationships.id })` skips only a conflict on the primary key; CHECK, FK, the position index and RLS still throw. It holds while the target stays named and no `BEFORE INSERT` trigger returns NULL (there is none).
   - Why read the members back after the insert? `RETURNING` does not promise the order of a multi-row insert; `listMembers` is the one definition of list order, shared with `GET`.
   - Why `undefined`/`null` in `after`, and not the id of the first or last member? "First" has no id (an id means "after that member"); "last" as an id is wrong in a race (two tabs) and does not exist for an empty list; `null` against left out is already the `label` convention. A list can be empty (segment 4), so first and last are the same place there and the function returns two `undefined` keys.
   - Optional `members` on a read: a client that checks `role === 'list'` must still check `members`. Same problem as the optional `toId`, `toVersion`, `toRevision`, `parentId`, `position` on `Relationship`. A partial fix would add a third pattern; backlog item below.
   - Name of the read: `getRelationshipWithMembers` suggests members always come; `getRelationshipByRole` reads like a lookup by role. Chosen: `getLiveRelationshipDetail` and `RelationshipDetailRows`.
- **Open for segment 4.**
   - `requireAllowedChange` still calls `requireTarget`, so a `PATCH` on a **list** that is not a pure removal throws a plain `Error` (500) until segment 4 decides what a list update checks. A `PATCH` with `after` is not read yet.
   - A move must remove the moved member from the list before it calls `findRelationshipNeighbourPositions`. The move's wire shape is `after: id | null` only (no "last"). It needs `not_a_member` for an `after` that is not in the list, and a dedicated 422 code for `type` on a list or a member.
   - `deleteRelationship` tombstones only the row it is given; a list delete must take its live members in the same batch. `getLiveRelationshipDetail`, `listMembers` and the roll-up read live rows only.
   - `listOutgoingReferences` sorts by `created_at, id`: the members of one create share `created_at`, so their roll-up order is by id, not by position. The roll-up lists ids only, so this is stable and harmless.
   - The `z.uuid()` path-id check is now in eight handlers; the `parseRouteId` helper from the lesson 7 handover is due.
   - `apps/app/AGENTS.md` is untracked in the checkout and is not part of this lesson.
- **Backlog for the close-out** (with segment 6's list): `Relationship` as a discriminated union on `role` (a list has no target; a solo has one; a member has one, plus `parentId` and `position`; a list read has `members`), to be decided at Checkpoint 3a before any 3b screen reads it; the naming rule above; the overview's error table (`not_a_list`, `not_a_member`: 422) and API table (`POST /relationships` roles, `GET /relationships/:id`).
- **Counts.** Unit: synergy 103 (76 + 27). Integration: core 41, synergy 159 (123 + 36), sandbox-notes 11, sandbox-tasks 11. The standard Verify passes (35 of 35 tasks, Prettier clean).

### Segment 4: Move and remove members, delete a list

**Model:** Sonnet 5.5, medium. **Brief step:** 3 (move) and 2 ("moving and removing a member writes one row").

**Goal:** a member moves with one write, and a list delete takes its members with it.

**Read first:** segments 1 to 3 Handovers; `src/api/update-relationship.ts`; `src/repository/relationship-update-plan.ts` and its test; `deleteRelationship` in `src/repository/relationships.ts`; `tests/integration/update-relationship.test.ts`, `delete-relationship.test.ts`.

**Decide first:**

- **Where "is it already there?" is decided.** Recommended: in `createRelationshipUpdatePlan` (pure, unit-tested), given the member's current neighbour; the repository reads the neighbours and writes. That keeps D276: decide in a pure function, act in a thin shell.
- **What a move needs.** Recommended: a move changes no end, so like a removal it reads no entitlement ([[D281]] names adds and changes of ends only). `after` must be a live member of the same list, else 422 `validation_failed`; `after` on a non-member is 422 too.
- **`type` on a list or a member.** Recommended: 422 `validation_failed` from the plan, before the database (decision 5); the FK stays as the last guard.

**Steps:**

1. Extend `src/repository/relationship-update-plan.ts` with `position` (and its unit tests in `relationship-update-plan.test.ts`): no change when the member already follows `after`; refuse `type` for `list` and `member`.
2. `updateRelationship` in `src/repository/relationships.ts`: read the neighbours, `createPositionBetween`, write one row, `relationship.updated` with `fields: ['position']`.
3. `deleteRelationship`: a list row tombstones itself and its live members under one `deletion_batch_id`, one `relationship.deleted` per row; a member writes one row.
4. Integration tests in `tests/integration/relationship-lists.test.ts`: move to first, to last, between two; a repeat move answers 200 with no new event; a move writes exactly one row (check `updated_at` of the others); removing a member leaves the order of the rest; deleting a list tombstones every member with the same batch id; an empty list stays readable.

**Verify:**

- `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only` and `pnpm test:integration --output-logs=errors-only`: pass; record counts.
- The standard Verify above.

**Handover (segment 4, 2026-12-18):**

- **Built.**
   - `repository/relationship-list-neighbours.ts`: `createMovedRelationshipPosition(members, memberId, insertAfterId)`, pure. It answers the member's new key, its own key when it already sits in the asked place (so a repeat is `changesNothing`), and `undefined` when the member or `after` is not in the list. `after` equal to the member's own id keeps its place. Seven new unit tests.
   - `contracts/errors.ts`: `type_fixed` (422).
   - `repository/outbox.ts`: `RELATIONSHIP_UPDATED_FIELDS` (`label`, `type`, `position`) and `RelationshipUpdatedField`, the one source for `relationship.updated`'s `fields`; the plan imports it (the plan's own `UPDATABLE_FIELDS` is gone).
   - `repository/relationship-update-plan.ts`: `createRelationshipUpdatePlan(current, changes, movedPosition?)`; `next` carries `position`; new flags `onlyMoves` (the only change is `position`) and `retypesFixedType` (`type` changes on a row whose role is not `solo`). Four new unit tests.
   - `repository/relationships.ts`: `readMovedPosition` (reads the list's live members, throws `not_a_member` for a row with no list or an `after` outside it); `updateRelationship` throws `type_fixed` from the plan, skips `requireAllowedChange` for `onlyRemoves` and `onlyMoves`; `requireAllowedChange` for a list (no target) checks only the source, so a list label change works; `deleteListMembers` (wrapped in `withUserLock`, which lint requires for every `.update()`), called by `deleteRelationship` and by `updateRelationship` when a list becomes a tombstone.
   - Tests in `tests/integration/relationship-lists.test.ts`: `updateRelationship on the members of a list` (9) and `deleting a list and its members` (7, with one stable name per case; "records nothing for a list that is already deleted" counts only that list's outbox rows, because the whole table is shared with parallel test files). Mutation-checked: without `plan.onlyMoves` in the skip, "a move changes no end" fails; without the cascade call in `deleteRelationship`, three delete tests fail.
- **Departures from the plan.**
   - **The pure "already there?" decision is a position function, not a plan input about neighbours.** The plan receives the resulting key; D272 comes from "the key did not change".
   - **`not_a_member` and `type_fixed` (422), not `validation_failed`** (segment 3's rule).
   - **A list delete through `PATCH { attached: false }` also takes the members**, one shared helper for `DELETE` and `PATCH`. The brief named only `DELETE`.
   - **A list label change** checks only the source entity; before this, a `PATCH` on a list threw a plain `Error` (500).
   - **The members take the list's `deleted_at` and `deletion_batch_id`**; a member removed earlier keeps its own batch, so a restore of the list does not bring it back (lesson 11 decides what restore does).
   - The move answers the member row (200), as every `PATCH`; no new route, since `PATCH /relationships/:id` already parsed `after`.
- **Pratik's questions and the answers.**
   - Is `<` on strings the Unicode order? Nearly: JS compares UTF-16 code units; Postgres `COLLATE "C"` compares bytes. They agree for ASCII, and the keys use only `0-9A-Za-z`.
   - 400 or 422? 400: the request cannot be read, and the request alone proves it (a zod schema could refuse it). 422: the request is well formed, and a rule over stored data or the row's role refuses it (`idempotency_key_reused`, `not_a_member`, `type_fixed`). 409: a conflict with a row's state, where reading again can change the answer. The 409 versus 422 line is a judgement call; `idempotency_key_reused` is 422 already.
   - Move the updated-fields type to `contracts/`? No: it is the shape of a stored event, owned by `outbox.ts`; contracts is what clients send and receive.
   - What is `retypesFixedType`? A member's type is its list's type, and the composite FK (`NO ACTION`) refuses a retype of a member, or of a list that has members; the flag gives a clear 422 before the FK throws. Pratik's JSDoc on it says it stops an invalid action.
   - Why does `onlyMoves` skip the update? It skips only the entitlement check; the write and the event happen. A user who lost a feature can still reorder members that point at that feature's entities.
- **Open for the close-out and the brainstorm (Pratik, 2026-12-17).** Hold before lesson 9, with the coordinator: can a reference or a mention target a list only, or its members too; if members can be referenced alone, their `attached` and `mentioned` may differ from the list's, so detaching a list would not have to detach its members; downstream effects on lesson 9's mention reconciliation (D65: a mention points at the list). Long-term backlog: delete a list but keep its members, which turns a list into standalone solo links. Segment 4 keeps the brief's rule meanwhile (a list delete takes its live members). Other backlog: retyping a list moves its members with it (decision 5); `Relationship` as a discriminated union on `role` (segment 3).
- **Open for segment 5.**
   - `deleteRelationship` tombstones a solo, a list or a member; segment 5 adds the `markEntityActive` call for a `superseded-by` tombstone in the same function, and lists have no `superseded-by` (solo only).
   - `updateRelationship` must refuse a retype to or from `superseded-by` with a 422; `retypesFixedType` is the model: add one more flag to the plan and one dedicated code (or reuse `type_fixed` only for lists and members; a solo retype to `superseded-by` needs its own code, to decide).
   - `createUpdateColumns` writes `position` on every update now (the same value when nothing moves).
   - The `z.uuid()` path-id check is in eight handlers; the `parseRouteId` helper is due (not touched here).
- **Counts.** Unit: synergy 114 (103 + 11). Integration: core 41, synergy 175 (159 + 16), sandbox-notes 11, sandbox-tasks 11. The standard Verify passes (35 of 35 tasks, Prettier clean).

### Segment 5: Supersede with confirmation

**Model:** Sonnet 5.5, high. **Brief step:** 4.

**Goal:** the first `superseded-by` link asks for confirmation, then marks the old entity; the last removal sets it back; nothing else can break that rule.

**Read first:** segments 1 to 4 Handovers; `src/repository/entities.ts` (`setEntityStatus`); `src/api/change-entity-status.ts`; `src/contracts/errors.ts`; `src/api/error-response.ts`; `packages/foundation/core/src/api/error-response.ts` (`createErrorResponse` takes only a code today); `tests/integration/entity-status.test.ts`.

**Decide first:**

- **How `referencedBy` reaches the body.** `createErrorResponse` writes only `{ code }`. Recommended: `SynergyError` gets an optional `details` object, and `createSynergyErrorResponse` spreads it into the body: `{ code: 'confirmation_required', referencedBy: 3 }`. The contract gets a zod schema for this body. One place, no second error path.
- **The status write.** Recommended: an internal `markEntitySuperseded` / `markEntityActive` in `src/repository/entities.ts`, called inside `createRelationship` and `deleteRelationship` (same transaction, same lock). The public `setEntityStatus` keeps refusing `superseded` and now refuses any change while the entity is superseded (`entity_superseded`, 409).
- **The count.** Recommended: `SELECT count(DISTINCT from_id)` over live relationships of kind reference into the old entity. A count, not a list, because the 409 must not leak names the confirm screen doesn't need yet.

**Steps:**

1. `src/contracts/errors.ts`: `CONFIRMATION_REQUIRED` and `ENTITY_SUPERSEDED`, both 409; the `details` path in `SynergyError` and `createSynergyErrorResponse`, with a unit test in `src/api/error-response.test.ts`.
2. `src/repository/entities.ts`: `countReferencers`, `markEntitySuperseded`, `markEntityActive` (each records `entity.status_changed`), and the `entity_superseded` refusal in `setEntityStatus`.
3. `createRelationship`: for `superseded-by`, solo only; without `confirm` while the source is not superseded, throw `confirmation_required` with `referencedBy`; after the insert, mark the source superseded when it is not already.
4. `deleteRelationship`: after a `superseded-by` tombstone, mark the source active when no live `superseded-by` link leaves it. `updateRelationship`: a retype to or from `superseded-by` is 422 (in the plan, with a unit test).
5. Integration test `packages/platform/synergy/tests/integration/supersede.test.ts`: the first link answers 409 with the right `referencedBy`, then 201 with `confirm` and the entity reads `superseded`; a second successor needs no confirm; removing one of two keeps `superseded`, removing the last gives `active`; `A superseded-by B` then `B superseded-by A` is `cycle`; a status PATCH on a superseded entity is `entity_superseded`; a retype to `superseded-by` is 422; each change records `entity.status_changed` with the link event, in one transaction.

**Verify:**

- `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only` and `pnpm test:integration --output-logs=errors-only`: pass; record counts.
- The standard Verify above.

**Handover (segment 5, 2026-12-19):**

- **Built.**
   - Core `api/error-response.ts`: `createErrorResponse(code, status, details?)` spreads `ApiErrorDetails` (exported from `@sidekick/core/api`) into the body and writes `code` last, so a detail can never replace it. New test `error-response.test.ts` (2).
   - `repository/errors.ts`: `SynergyError(code, details?)`; `createSynergyErrorResponse` passes `error.details` on. `contracts/errors.ts`: `confirmation_required` and `entity_superseded` (both 409), and `supersedeConfirmationBodySchema` / `SupersedeConfirmationBody` (`{ code: 'confirmation_required', referencedBy }`, `referencedBy` an int ≥ 0). One new unit test in `api/error-response.test.ts`.
   - `repository/entities.ts`: the private `writeEntityStatus` (`withUserLock`) is the only writer of `entity_index.status`; it skips a status the entity already has, so a repeat records nothing. `setEntityStatus` refuses a superseded entity with `entity_superseded`. `markEntitySuperseded` and `markEntityActive` take `{ id, actor }` and move a tombstone too, so a restore in lesson 11 brings back a status that matches the links.
   - `contracts/relationship-type.ts`: `SUPERSEDED_BY_RELATIONSHIP_TYPE` (not exported from `contracts/index.ts` until a client needs it). `createListRelationshipRequestSchema` refuses `type: 'superseded-by'` (400 `validation_failed`).
   - `repository/relationships.ts`: the private `countReferencers` (`count(DISTINCT from_id)` over live relationships of kind reference into the entity); `createRelationship` takes `confirm?` and, for a `superseded-by` from an entity that is not superseded yet (`startsSupersede`), throws `confirmation_required` with `referencedBy` without `confirm`, or inserts the link and calls `markEntitySuperseded`. The private `markSourceActiveIfLastSupersedeRemoved` runs after `deleteRelationship` and after an `updateRelationship` that tombstones (`PATCH { attached: false }`), and marks the source active when no live `superseded-by` leaves it.
   - `repository/relationship-update-plan.ts`: `retypesFixedType` is now also true for a retype to or from `superseded-by` (`touchesSupersede`); the handler answers 422 `type_fixed`. Two new unit tests.
   - `api/create-relationship.ts`: passes `confirm` to `createRelationship`. The replay rule ignores `confirm`.
   - Tests: `tests/integration/supersede.test.ts` (9: the 409 with `referencedBy` 2 from two referencers, one with two references, an association and a deleted reference not counted; `referencedBy` 0; confirm marks `superseded` with `relationship.created` and `entity.status_changed` in one transaction; a second successor needs no confirm and records no second status change; a `superseded-by` list is 400; removing one of two keeps `superseded`, removing the last gives `active`; `PATCH { attached: false }` on the last gives `active` in one transaction; retype to or from `superseded-by` is `type_fixed`, a label change is 200; a loop is `cycle` with or without `confirm`). `tests/integration/entity-status.test.ts` (+2: the marks and their events; a status `PATCH` on a superseded entity is `entity_superseded`). Mutation-checked: without the `markEntitySuperseded` call two supersede tests fail; without the call in `updateRelationship` the `PATCH` test fails.
- **Departures from the plan.**
   - **The `PATCH { attached: false }` path also marks the source active.** The brief named only `deleteRelationship`; without it, a client could remove the last link by `PATCH` and leave the entity superseded with no link.
   - **A retype to or from `superseded-by` reuses `type_fixed`** (decision 4 of this segment), not `validation_failed` (decision 8) and not a new code.
   - **A `superseded-by` list is refused by zod (400)**, not by a repository rule. A member copies its list's type, so it can never be `superseded-by`; a list retype is already `type_fixed`.
   - `countReferencers` is in `relationships.ts` (it reads `relationships`), not in `entities.ts`, and is private.
   - Core changed: `createErrorResponse` has a third, optional argument. Every existing caller is unchanged.
   - The body schema is `supersedeConfirmationBodySchema` (Pratik), not `confirmationRequiredBodySchema`: the `referencedBy` body belongs to supersede; a later confirmation may reuse the code with its own body.
   - The checks run before the confirmation: a supersede that would close a loop answers `cycle`, never `confirmation_required`.
- **Pratik's questions and the answers.**
   - Supersede from the target side with `supersedes`? No: `supersedes` is the inverse label only; `getRelationshipType` looks up `source_key`, so `type: 'supersedes'` is 404. From B's page, "B supersedes A" sends `{ fromId: A, toId: B, type: 'superseded-by' }`; the old entity is always `from`.
   - A second successor (A superseded by B, then by C): no confirmation, because A is already superseded. Removing B keeps A superseded; removing both sets A active, also when A was deprecated before (decision 8).
   - Is an error the right way to ask for confirmation? Yes: "refused, nothing written" is a 4xx. A `200 { requiresConfirmation }` lies to `res.ok`, retries and logs; a separate preview endpoint can't replace `confirm` because the server must not trust that the client showed the warning; `428 Precondition Required` is meant for conditional headers. D268 rolls the refused request back.
   - A list of impacted entities instead of a count: later, as its own paged read (for example `GET /entities/:id/referencers`) with the entitlement check, reusing the count's query. Not in the 409 body.
   - `readonly code` in a constructor: a parameter property declares and assigns the field; `readonly` is a compile-time check. Only a modifier (`public`, `private`, `protected`, `readonly`) makes a field; a bare parameter is not one. `SynergyError` gets no `status` field: `SYNERGY_ERROR_STATUS` is the one source.
   - A user's note on a status change: not in `reason`, which is provenance of the last write and is replaced by the next one; it would need a log like `version_log`'s `changeNote`. Pratik: not important, no backlog item.
   - Why is `status` a separate parameter of `markEntityStatus`? The public `markEntitySuperseded` and `markEntityActive` fix the status by their names; a `status` in their payload would let a caller pass the wrong one.
   - A refine on the member schema too? No: the member body has no `type`.
   - `touchesSupersede && current.type !== next.type`? No: `typeChanges` already says the type changes.
   - Count the successors instead of a `limit(1)` lookup? No: the question is "is any left", and the count was named `referencers` (it counts successors) with a `.limit(1)` that does nothing on an aggregate.
- **Open for segment 6 and the close-out.**
   - **For the coordinator, after lesson 8 (Pratik, 2026-12-19):** workflow-only relationship types. `superseded-by` comes from a supersede button, never from the link picker, and more such types may come. Facts: `relationship_types.is_system` is true for `untyped` and `superseded-by` only, and `GET /relationship-types` returns `isSystem`, so a picker can hide them; but today any client can `POST` `superseded-by` (only `confirm` guards it). Decide before the 3b picker whether the plain create path refuses workflow types.
   - Backlog: a read that lists the entities `referencedBy` counts (3b or Phase 4); the status a removed supersede returns to (decision 8, already listed).
   - Overview: error table (`confirmation_required`, `entity_superseded`: 409; `type_fixed` also for `superseded-by`) and the `PATCH /entities/:id/status` row (`entity_superseded`).
   - The `z.uuid()` path-id check is still in eight handlers (`parseRouteId`).
- **Counts.** Unit: core 43 (41 + 2), synergy 117 (114 + 3). Integration: core 41, synergy 186 (175 + 11), sandbox-notes 11, sandbox-tasks 11. The standard Verify passes (35 of 35 tasks, Prettier clean).

### Segment 6: The scenario tests and the exit check

**Model:** Sonnet 5.5, medium. **Brief step:** 5 and the exit check.

**Goal:** one file that tells the lesson's scenarios from a reader's view, then the code PR.

**Read first:** this brief's step 5 and the Handovers of segments 1 to 5; `tests/integration/staleness.test.ts` (the scenario style).

**Decide first:**

- **Overlap with segments 1 to 5.** Recommended: as in lesson 7, this file tells end-to-end scenarios and the earlier files keep the edge cases. Delete nothing.

**Steps:**

1. Test `packages/platform/synergy/tests/integration/lists-and-supersede.test.ts`, one `it` per scenario: a note's list keeps its order through an insert and two moves (read with `GET /relationships/:id`); the database refuses a member that points at a member or carries another `from` or `type` (one SQL check each, already proved in segment 1, referenced here only if it reads better); a task is superseded by two tasks after confirmation, and the note that cites the old task sees `urgent` on that link and in its roll-up; removing both successors sets the task `active` again and the note's link returns to no attention; a supersede loop is `cycle`.
2. Backlog items in `content/docs/04-phases/backlogged-unplanned.md` (next free B number): retyping a list (decision 5); the status a removed supersede returns to (decision 8). The close-out writes them up in full.
3. Push and open the code PR `feat(synergy): list relationships and supersede`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: passes; record each package's count in the Handover.
- The standard Verify above, then the PR's `checks` job green in CI (the exit check).

**Handover (segment 6, 2026-12-19):**

- **Built.** `tests/integration/lists-and-supersede.test.ts` (3 tests, scenario style, all through the real guard and handlers): a note's list keeps its order through an insert and two moves (read with `GET /relationships/:id`); a task is superseded after `confirmation_required` (`referencedBy` 1), a second successor needs no confirmation, the note that cites the task sees `urgent` on the link and in its roll-up, removing one successor keeps `superseded`, removing the last gives `active` and the note's link has no dot; a supersede loop is `cycle`. The database refusals (member of a member, another `from` or `type`) stay in `relationship-lists-schema.test.ts` and are named in a comment, not repeated. No production code changed. The earlier files keep the edge cases; nothing deleted.
- **Backlog.** B27 (retype a list) and B28 (the status a removed supersede returns to) in `backlogged-unplanned.md`; the close-out writes them up in full.
- **Counts.** Integration: core 41, synergy 189 (186 + 3), sandbox-notes 11, sandbox-tasks 11. The standard Verify passes (35 of 35 tasks, Prettier clean). The code PR is `feat(synergy): list relationships and supersede`; its `checks` job is the exit check.
- **Open for the close-out.** Everything in segment 5's "Open" list, plus the workflow-only relationship types question for the coordinator.
