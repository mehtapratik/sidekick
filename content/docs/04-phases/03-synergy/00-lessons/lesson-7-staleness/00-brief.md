---
publish: true
id: plan.phase-3.lesson-7-staleness
title: "Synergy Lesson 7: Staleness Dots and the Roll-Up"
created: 2026-11-01
updated: 2026-12-13
kind: plan
version: 1.9.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
status: completed
---

> **Post note (2026-12-13):** this lesson shipped in five segments as [sidekick#84](https://github.com/mehtapratik/sidekick/pull/84). Where this brief says "red", the code says `urgent`; where it says `null`, the field is left out ([[D283]]). The snapshot route is `PATCH /api/synergy/relationships/:id/snapshot` with `{ toVersion, toRevision }`, not `POST`; it answers 409 `snapshot_outdated` when the target moved on and 422 `not_a_reference` for an association. The roll-up ids hold only the strongest level, and the status `PATCH` answers the same body as the `GET`. A malformed id answers 404 ([[D282]]). The segment handovers below hold the details; the [[04-phases/03-synergy/00-lessons/lesson-7-staleness/01-walkthrough|walkthrough]] is the reproducible record.

> **Lesson 7 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-6-relationships/00-brief|lesson 6]]. Next: [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/00-brief|lesson 8]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** the dots that tell a reader a link's target moved on. Each reference compares its snapshot with the target's current version and revision and status, and gets its marks (edited, changed) on every read. The referencer can confirm "still holds" to move the snapshot. An entity's read response carries the roll-up of its outgoing references that need attention.

**Implements:** the overview's Read path (steps 2 and 5) and API (`POST /relationships/:id/snapshot`, the roll-up on `GET /entities/:id`) ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]); [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (only references carry the change rules; the roll-up); [[02-prd/03-features/01-synergy/04.prd.features.synergy.keeping-links-true|keeping links true]].

**Learning payoff:** snapshots versus live joins; state derived on read instead of stored (and why stored marks would drift); version (a change the author flags, red) versus revision (any other save, standard); computing a roll-up in one indexed query; why marks are read fresh even when render data is cached later.

**Coach reads first:** the keeping-links-true PRD page, [[03-system-design/functional-design/04-synergy/content-sequence|Content sequence]] (why `content_seq` drives no dot), the overview's Read path, lesson 6's relationships code.

## Handover from lesson 6

Lesson 6 ([[04-phases/03-synergy/00-lessons/lesson-6-relationships/01-walkthrough|walkthrough]], [sidekick#80](https://github.com/mehtapratik/sidekick/pull/80)) left the repo like this:

- **The noun is "relationship"** in code ([[D277]]): tables `relationships` and `relationship_types`, routes under `/api/synergy/relationships` and `/relationship-types`. This brief's older wording ("link", `/links`) means the same thing.
- **Reads exist.** `GET /entities/:id/relationships?direction=out|in&type=&cursor=` pages 20 at a time, newest first, each item with `state` (`live`, `unknown`, `locked`, `deleted`, from `decideRelationshipState` in `api/relationship-state.ts`) and `relatedEntity`. Add the marks to `toRelationshipListItem` in `api/relationship.ts` and to `RelationshipListRow` in `repository/relationships.ts`; the page helper is `api/paging.ts`, the query parser `parseQueryParams` in `@sidekick/core/api`.
- **The snapshot columns** are `relationships.to_version` and `to_revision`. A create writes the target's current counters; only a retype from association to reference moves them (`readMovedSnapshot`). The snapshot route is the second writer. It changes a relationship, so it needs both ends live and unlocked ([[D281]]) and, as a repeat-safe update ([[D272]]), writes nothing when the snapshot already matches.
- **Only references carry marks.** `relationship_types.kind` says which; `wouldCloseCycle` in `repository/cycle-check.ts` shows the join.
- **Write rules.** Every write is `withUserLock(...)` and records its events with `recordEvent` or `recordEvents` (in order). Add `relationship.snapshot_moved` to `OUTBOX_EVENT_KINDS` and `OutboxPayloads`; the CHECK regenerates with `db:generate`. Decide in a pure function and act in a thin shell ([[D276]]).
- **Create and update are repeat-safe** (`createOrReplay`, `Idempotency-Key`, `id_in_use` 409); a repeated delete is 200. Every new mutation's test runs it twice.
- **Dev:** migrated through Synergy `0017`. Tests (integration): core 41, synergy 90, sandbox-notes 11, sandbox-tasks 11. Segment verify lists include `pnpm turbo typecheck lint test build --force`, because `next build` catches route typing that typecheck misses.
- **Open:** a self relationship is allowed for association types (revisit in lesson 10); no rate limit on failed creates (hardening phase); `parseRouteId` helper candidate (the UUID check sits in six handlers); `decideRelationshipState` is imported by the repository from `api/` (candidate: move to `registration/`).

## Steps

**Good to write yourself:** the marks function (step 1); it is a small pure function and a good place for a unit test.

1. **Marks.** From a reference's snapshot and its target's index row: changed (target version is ahead, red), edited (only revision is ahead, standard), and the target states that also call for attention (deprecated, superseded, deleted). Associations never get a mark.
2. **Relationships read.** `GET /entities/:id/relationships` (built in lesson 6) returns each relationship's marks beside its state.
3. **Snapshot.** `POST /api/synergy/relationships/:id/snapshot` moves the snapshot to the target's current version and revision ("the link still holds") and emits snapshot moved. Metadata only: no counter moves on either end.
4. **Roll-up.** `GET /entities/:id` carries the roll-up: whether any outgoing reference needs attention, red or standard, and which links are the reason. One query, not one per link.
5. **Prove it.** Integration tests: a version save on the task with a change note gives the note's reference a red mark and a red roll-up; a revision save gives a standard one; a status change to deprecated gives red; moving the snapshot clears it; an association to the same task never shows a mark, `violates` included; an `exception-to` link shows red when its rule gets a new version, and none right after a `violates` link is retyped to it ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]).
6. **The ETag covers the roll-up: settled in lesson 5.** [[D271]] made the ETag a hash of the whole response, so the roll-up is covered with no change here. Add one test: a change that moves only the roll-up gives a new ETag and a 200 to the old `If-None-Match`.

**Exit check:** steps 5 and 6 green in CI. Proves the exit criterion "a version bump with a change note shows the red dot".

**Unit-test candidates:** the marks function.

**Out of scope:** dots inside a live preview (3b, with render data), notifications to referencers (post-MVP).

## Decisions settled before the segments

Pratik agreed these in the planning session (2026-12-09):

1. **Two fields, not a list of marks.** Each reference item gets `mark: 'changed' | 'edited' | null` and `attention: 'red' | 'standard' | null`. Changed and edited never hold together, so a list is the wrong shape. The mark says what moved in the target's content; attention is the one colour the reader sees, from the mark, the target's status and its state.
2. **The rules.** The counters are independent (a version save keeps `revision`), so: changed when `target.version > to_version`; edited when the version is not ahead and `target.revision > to_revision`. Attention is red for changed, deprecated, superseded or deleted, standard for edited, null otherwise.
3. **No mark and no attention** for an association, a `locked` target or an `unknown` target. A red dot on a locked target would tell the reader it changed or was deleted.
4. **The roll-up is one query and the same function.** One query reads every live outgoing reference joined to its target (on `relationships_from_id_idx`); the marks function decides each one in TypeScript, so the rule has one home. Moving the rule into SQL becomes a backlog item, for when profiling asks for it.
5. **`rollUp: { attention, relationshipIds }`** rides only on the `GET /entities/:id` response, with no cap on the ids for now. Red wins over standard.
6. **The snapshot route refuses an association** with a new code `not_a_reference` (422). A repeat when the snapshot already matches answers 200, writes nothing and records no event. It takes no `Idempotency-Key`: the call is repeat-safe by nature ([[D272]]).
7. **`direction=in` items get marks too**, decided against the listed entity, which the handler already loads.

## Segments

This lesson runs in five segments, each a fresh session (the lessons-mode skill's session economy). The Steps above say what gets built; the segments say in which order and how each piece is checked.

**How to run a segment:**

1. Start a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`) with the segment's model, and this prompt: "Run Synergy lesson 7, segment N. Follow lessons mode. Read the lesson 7 brief (Handover from lesson 6, Decisions settled before the segments, segment N, and the Handover of every earlier segment) and only the files segment N lists."
2. Open with the segment briefing, then settle the segment's **Decide first** items with Pratik before the first step. Each one has a recommendation.
3. Coach the steps one at a time, each checked first in a scratch worktree. Run tests with `--output-logs=errors-only` and show only failures; show diffs, not whole files.
4. When **Verify** passes, Pratik commits and pushes to `feat/synergy/staleness`. The coach then fills in the segment's **Handover** in this file and ends the session.

All commands run from the repo root, `~/Projects/sidekick`. One branch for the lesson, `feat/synergy/staleness`, created from `main` in segment 1; one code PR, opened in segment 5. The close-out (walkthrough, notes, plan ✅, Handover in lesson 8's brief, live docs) is its own session after the PR merges.

**Models:** Sonnet 5.5 at medium effort, except segment 4 (the roll-up) at high effort. Move one segment to Opus only when a design question stalls it.

**Every Verify** ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, because `next build` catches route typing that typecheck misses.

### Segment 1: The marks function

**Model:** Sonnet 5.5, medium. **Brief step:** 1. **Pratik designs and writes it** (the brief's "good to write yourself").

**Goal:** a pure function that decides a relationship's mark and attention, and its unit tests. No database.

**Decide first:**

- **The input.** Recommended: `decideRelationshipMarks({ kind, state, snapshot: { version, revision }, target: { version, revision, status } })`, returning `{ mark, attention }`. It takes the state `decideRelationshipState` already decided, so the locked-before-deleted order stays in one place.
- **Where it lives.** Recommended: `src/api/relationship-marks.ts`, beside `relationship-state.ts`, with the contracts in `src/contracts/relationship-marks.ts`.
- **The roll-up reducer** (`decideRollUp(items)`: red beats standard, the ids of every item with attention). Recommended: write it here too, because it is the same rule and a pure function; segment 4 only calls it.

**Steps:**

1. Create the branch: `git switch main && git pull && git switch -c feat/synergy/staleness`. Run the baseline `pnpm test:integration --output-logs=errors-only` and record each package's count in the Handover (lesson 6 ended at core 41, synergy 90, sandbox-notes 11, sandbox-tasks 11).
2. Contracts `packages/platform/synergy/src/contracts/relationship-marks.ts`: `RELATIONSHIP_MARKS` (`changed`, `edited`), `ATTENTION_LEVELS` (`red`, `standard`), their types, and `rollUpSchema` (`attention` nullable, `relationshipIds: z.array(z.uuid())`). Export from `src/contracts/index.ts`.
3. `packages/platform/synergy/src/api/relationship-marks.ts`: `decideRelationshipMarks` and `decideRollUp`.
4. Unit tests `packages/platform/synergy/src/api/relationship-marks.test.ts`: fresh; edited; changed; version and revision both ahead gives changed; deprecated, superseded and deleted give red with any mark; deprecated and edited gives mark `edited`, attention red; an association gives nulls whatever moved; locked and unknown give nulls; the roll-up of none, of standard only, and of red with standard.

**Verify:**

- `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`: the new unit tests pass.
- The standard Verify above.

**Handover:**

Segment 1 ran 2026-12-10 to 2026-12-11, commit `a6f327c` on `feat/synergy/staleness` (pushed).

**Built:**

- `src/contracts/relationship-marks.ts`: `RELATIONSHIP_MARKS` (`changed`, `edited`), `RELATIONSHIP_ATTENTION_LEVELS` (`urgent`, `standard`), their types `RelationshipMark` and `RelationshipAttentionLevel`, and `relationshipRollUpSchema` / `RelationshipRollUp` (`attention` optional, `relationshipIds`). Exported from `src/contracts/index.ts`.
- `src/api/relationship-staleness.ts`: `decideRelationshipStaleness({ kind, state, snapshot, target })` returns `RelationshipStaleness` (`{ mark?, attention? }`; `{}` for an association or a `locked`/`unknown` target). `decideRollUp(items: RelationshipRollUpItem[])` (`RelationshipStaleness` plus `id`) returns `{ attention?, relationshipIds }`. The input counters type is `Counter`.
- `src/api/relationship-staleness.test.ts`: 16 unit tests (12 staleness, 4 roll-up). Synergy unit tests 35 → 51.
- Verify: `pnpm turbo typecheck lint test build --force` 35/35, `prettier:check` clean. Baseline `pnpm test:integration` was green before the segment (Pratik did not record the counts; lesson 6 ended at core 41, synergy 90, sandbox-notes 11, sandbox-tasks 11).

**Departures from the plan (segments 2 to 5 must use the new names):**

- **`urgent`, not `red`** (Pratik): the API says how much attention is needed and the UI picks the colour. Decisions 1, 2 and 5 and step 5's "red" read as `urgent`. Close-out updates the brief, the PRD page and the Synergy docs.
- **`undefined`, not `null`** (Pratik, per `coding-standards.md`): `mark` and `attention` are optional fields and are left out of the JSON when there is nothing to show. Segment 2's `relationshipListItemSchema` gets `.optional()`, not `.nullable()`.
- **Names:** `decideRelationshipMarks` is `decideRelationshipStaleness` (the result is one object, not a list of marks), in `api/relationship-staleness.ts`. The contracts file keeps `relationship-marks.ts` (it holds the vocabulary).
- **Roll-up ids are the references at the strongest level only**, not every reference with attention (decision 5 said "which links are the reason"; a standard reference is not the reason for an urgent roll-up). The list endpoint still carries each item's own attention.
- **`decideRollUp` reads `ATTENTION_STRONGEST_FIRST`**, a local constant, with `find`/`some` then `filter`/`map`. Pratik tried a single-pass mutating `reduce` (it leaked a `strength` field into the contract) and asked for readability over the earlier `flatMap`/`sort` chain.
- **Steps are now one functional unit each** (a function with its types and tests, across files), not one file each (Pratik). The coordinator was asked to update the lessons-mode skill.

**Pratik's questions:**

- Rename `decide*` to `identify*`? No: `decide*` is D276's named pattern; a rename is its own change.
- Should the staleness function compute `state` itself? No: `state` is needed on its own (a list field, hides `relatedEntity`), and passing it keeps the function free of the registry and entitlements.
- Rename `contracts/relationship-marks.ts` to `relationship-staleness.ts`? No: the file defines the vocabulary, not the verdict.
- Is ordering by tuple fragile? Yes when the order lived in the shared contract; now it is a local constant named for its order, pinned by the urgent-beats-standard test.

**Open:**

- **Backlog: rename `RelationshipState` to `RelationshipAvailability`** (field `availability`): `state` sits next to the entity `status` and confuses. Its own PR and decision entry after lesson 7; Pratik to confirm the word. This lesson keeps `state`.
- Close-out doc edits: red → urgent, null → left out, the roll-up ids rule, the renamed function.

### Segment 2: Marks in the relationships list

**Model:** Sonnet 5.5, medium. **Brief step:** 2.

**Goal:** every item of `GET /api/synergy/entities/:id/relationships` carries `mark` and `attention`.

**Read first:** `src/repository/relationships.ts` (`listRelationships`, `RelationshipListRow`), `src/api/relationship.ts` (`toRelationshipListItem`), `src/api/list-relationships.ts`, `tests/integration/list-relationships.test.ts`.

**Decide first:**

- **How the list learns `kind`.** Recommended: an inner join to `relationship_types` on `relationships.type = relationship_types.source_key`, selecting only `kind` into `RelationshipListRow`. `wouldCloseCycle` in `repository/cycle-check.ts` shows the same join.
- **Which entity is the target for `direction=in`.** Recommended: the listed entity, which the handler already reads with `getEntity`; pass it to `toRelationshipListItem` as the target when the direction is `in`.

**Steps:**

1. `src/repository/relationships.ts`: join `relationship_types` in `listRelationships` and add `kind` to `RelationshipListRow`.
2. `src/contracts/relationship.ts`: `relationshipListItemSchema` gets `mark` and `attention` (nullable, from segment 1's enums).
3. `src/api/relationship.ts`: `toRelationshipListItem` takes the target row and calls `decideRelationshipMarks` after `decideRelationshipState`.
4. `src/api/list-relationships.ts`: pass the target for each direction.
5. `tests/integration/list-relationships.test.ts`: a revision save on the target gives `edited` and standard; a version save gives `changed` and red; an association to the same target shows nulls; a `direction=in` list shows the same marks from the target's side.

**Verify:**

- `pnpm test:integration --filter=@sidekick/synergy --output-logs=errors-only`: passes; Synergy goes up by the new tests only.
- The standard Verify above.

**Handover:**

Segment 2 ran 2026-12-11, commit `94414ff` on `feat/synergy/staleness` (pushed).

**Built:**

- `src/repository/relationships.ts`: `listRelationships` inner-joins `relationship_types` on `relationships.type = relationship_types.source_key` (a foreign key, so no row drops out) and selects `kind`; `RelationshipListRow` gains `kind: RelationshipKind`.
- `src/contracts/relationship.ts`: `relationshipListItemSchema` gains `mark` and `attention`, both `.optional()`.
- `src/api/relationship.ts`: `toRelationshipListItem(row, target, linkableTypes, enabledFeatures)` decides the target's state with `decideRelationshipState`, then calls `decideRelationshipStaleness` with the snapshot (`toVersion`, `toRevision`) and the target's index row, and spreads the result into the item.
- `src/api/list-relationships.ts`: the handler passes `target = direction === 'out' ? row.relatedEntity : entity` (Pratik's named `const`, plainer than the inline ternary).
- `tests/integration/list-relationships.test.ts`: a `saveEntity` helper and a `staleness` describe with 4 tests: a revision gives `edited`/`standard` (and none before the save, the fields absent from the JSON); a version gives `changed`/`urgent`; an association (`related-to`) never gets a mark; a `direction=in` list shows the same marks. A planted bug (always passing `row.relatedEntity`) fails only the backlink test.
- Verify: `pnpm test:integration`: core 41, synergy 94 (90 + 4), sandbox-notes 11, sandbox-tasks 11; synergy unit 51; `pnpm turbo typecheck lint test build --force` 35/35; `prettier:check` clean.

**Departures from the plan:**

- **For `direction=in`, the marks use the target's own state** (agreed with Pratik): the item's `state` is the related entity's (the source's), but the staleness input needs the state of the target (the listed entity), so `toRelationshipListItem` decides it separately. For `direction=out` the two are the same computation, run twice; it is a cheap pure call and keeps one path for both directions.
- **Three steps, not five:** the repository join (1); the contract, mapper and handler together (2), because the mapper's new parameter breaks the handler until both change; the integration tests (3). Deprecated, deleted and locked targets are covered by segment 1's unit tests, not repeated here.

**Pratik's questions:**

- Which "state" does a list item carry? The related entity's availability for this caller (`live`, `deleted`, `locked`, `unknown`), not the relationship row's: `listRelationships` drops deleted relationships but keeps a relationship whose related entity is a tombstone. The name confuses; see segment 1's backlog item (`availability`).
- Does `out` on NoteA list both its reference to TaskA and its association to PlanZ? Yes, with each target as `relatedEntity`; only the reference can carry marks.
- Why do backlinks get marks when TaskA does not depend on NoteA? The mark belongs to the relationship, not an entity: it always says "the target moved past the snapshot". On TaskA's `in` list it tells TaskA's author that NoteA relies on it and has not seen the change.
- Does `decideRollUp` hold TaskA's id? No: the roll-up (segment 4) holds relationship ids, from the entity's outgoing references only. The target's counters are the input of `decideRelationshipStaleness`, the same TaskA for both directions.

**Open:**

- Segment 4's roll-up reads only outgoing references, so `target` is always the related end there; reuse the same `decideRelationshipState(target)` then `decideRelationshipStaleness` order.
- Close-out: the walkthrough explains the backlink rule with the NoteA/TaskA table from this segment (one row, two readers).

### Segment 3: The snapshot route

**Model:** Sonnet 5.5, medium. **Brief step:** 3.

**Goal:** `POST /api/synergy/relationships/:id/snapshot` moves a reference's snapshot to its target's current version and revision and records `relationship.snapshot_moved`.

**Read first:** `src/repository/relationships.ts` (`requireLiveRelationship`, `requireLiveEnds`, `updateRelationship`), `src/repository/relationship-update-plan.ts`, `src/repository/outbox.ts`, `src/db/schema/outbox.ts`, `src/contracts/errors.ts`, `src/api/update-relationship.ts`.

**Decide first:**

- **The payload of `relationship.snapshot_moved`.** Recommended: the relationship's ends and the snapshot before and after (`{ fromId, toId, from: { version, revision }, to: { version, revision } }`). Counters are not user content.
- **The response.** Recommended: 200 with the relationship (`toRelationship`), the same shape `PATCH` returns, for both a move and a no-op.
- **The pure decision.** Recommended: `decideSnapshotMove(current, target)` returns `'move'` or `'unchanged'`, in `src/repository/relationship-snapshot-plan.ts` beside `relationship-update-plan.ts` ([[D276]]), with a unit test.

**Steps:**

1. `src/db/schema/outbox.ts`: add `relationship.snapshot_moved` to `OUTBOX_EVENT_KINDS`; `src/repository/outbox.ts`: its payload in `OutboxPayloads`.
2. `pnpm db:generate --filter=@sidekick/synergy` writes `0018_*.sql` (the CHECK regenerates) with its snapshot and journal entry; they move together. Then `pnpm db:migrate`.
3. `src/contracts/errors.ts`: `NOT_A_REFERENCE: 'not_a_reference'`, 422 in `SYNERGY_ERROR_STATUS`.
4. `src/repository/relationship-snapshot-plan.ts` and its unit test.
5. `src/repository/relationships.ts`: `moveRelationshipSnapshot`, wrapped in `withUserLock`: `requireLiveRelationship`, `requireLiveEnds` ([[D281]]), refuse an association, decide, and on `'move'` update `to_version`, `to_revision`, `updated_at` and the actor columns, then `recordEvent`. No counter moves on either end.
6. Handler `src/api/move-relationship-snapshot.ts` (a factory taking `LINKABLE_TYPES`, like the other relationship handlers), exported from `src/server.ts`. Route `apps/app/src/app/api/synergy/relationships/[id]/snapshot/route.ts`.
7. Test `tests/integration/move-relationship-snapshot.test.ts`: a move after a version save clears the mark and writes one event; the same call twice writes one event and answers the same body ([[D272]]); an association gets 422 `not_a_reference`; a deleted target gets 404; a locked end gets 403; neither entity's counters or `content_seq` move.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: passes.
- The standard Verify above.

**Handover:**

Segment 3 ran 2026-12-11 to 2026-12-12 on `feat/synergy/staleness` (Pratik commits and pushes).

**Built:**

- `src/db/schema/outbox.ts`, `src/repository/outbox.ts`: event kind `relationship.snapshot_moved`, payload `RelationshipEnds & { from: Snapshot; to: Snapshot }` (`Snapshot` = `{ version, revision }`). Migration `0018_vengeful_moonstone.sql` (drop and re-add `outbox_kind_check`), with its snapshot and journal entry; dev migrated.
- `src/contracts/errors.ts`: `NOT_A_REFERENCE` (422) and `SNAPSHOT_OUTDATED` (409).
- `src/contracts/relationship.ts`: `moveRelationshipSnapshotRequestSchema` (`toVersion` int ≥ 1, `toRevision` int ≥ 0) and `MoveRelationshipSnapshotRequest`.
- `src/repository/relationship-snapshot-plan.ts`: `decideSnapshotMove({ requested, current, target })` returns `'move' | 'unchanged' | 'outdated'` (outdated is checked first), with `SnapshotCounters` and `SnapshotMoveInput`; 6 unit tests in its `.test.ts` (synergy unit 51 → 57).
- `src/repository/relationships.ts`: `moveRelationshipSnapshot` (in `withUserLock`): `requireLiveRelationship`, association gives `not_a_reference`, `requireLiveEnds` (D281), decide, write only `to_version`, `to_revision`, `updated_at` and the actor columns, then `recordEvent`. Nothing on `entity_index` is touched.
- `src/api/move-relationship-snapshot.ts` (`createMoveRelationshipSnapshotHandler(linkableTypes)`), exported from `src/server.ts`; route `apps/app/src/app/api/synergy/relationships/[id]/snapshot/route.ts` (`PATCH`, `lockUser: true`).
- `tests/integration/move-relationship-snapshot.test.ts`: 6 tests (move plus repeat plus event payload plus entity counters untouched; association 422; outdated 409 with nothing written; 404 for deleted target, unknown id and malformed id; locked 403; bad body 400). A planted bug (the `unchanged` branch removed) fails the first test.
- Verify: `pnpm test:integration`: core 41, synergy 100 (94 + 6), sandbox-notes 11, sandbox-tasks 11; `pnpm turbo typecheck lint test build --force` 35/35; `prettier:check` clean.

**Departures from the plan (segments 4 and 5 and the close-out must use these):**

- **`PATCH`, not `POST`, with a body** (Pratik, after discussion). The route is `PATCH /api/synergy/relationships/:id/snapshot` with `{ toVersion, toRevision }`: the target's counters the author saw. The server moves the snapshot there only while the target still has exactly those counters, else 409 `snapshot_outdated`. This closes the race "the author confirms a version they never saw" at once instead of in a later change. The brief's "POST, move to current" and decision 6 read as this. Rule for the walkthrough: PATCH when the client sends the end state, POST for an action whose values the server decides.
- **A new code, `snapshot_outdated` (409)**, and a request schema, so segment 3 has six steps: event and migration, errors and request schema, decision, repository function, handler and route, integration test.
- **The repeat is `unchanged` only while the target still holds the counters**: a repeat after the target moved on answers 409, not 200 (the author must look again).
- **`decideSnapshotMove` has three answers** (`outdated` first), not two.
- **Event payload** keeps `from` and `to` (the old snapshot is overwritten in the row, so the event is the only history). The counters do not prevent a race: the user lock and the 409 do.
- **A malformed id answers 404** (the project convention, six handlers): Pratik asked for 400; kept as is.

**Pratik's questions:**

- Why POST and not PATCH? PATCH carries the end state the client wants; a POST names an action the server decides. Once the request carries the counters, PATCH fits ([[D272]]).
- Do `from` and `to` in the payload prevent the race? No: the request does (409). The payload is history.
- Does the relationship row have a race of its own? Two tabs: `withUserLock` serialises them; the second finds the snapshot already equal and writes nothing.
- Should `OUTBOX_EVENT_KINDS` move to `contracts/`? No: contracts hold vocabulary clients see; the schema and the payload types are its only users.
- Why 404 for a malformed id, not 400? Convention (Postgres would throw on the cast; same answer for malformed, missing and foreign ids).

**Open:**

- **Close-out docs (Pratik, 2026-12-12):** write the malformed-id convention (404, like missing and foreign; 400 considered) into the agent harness docs and the decision log. Also the PATCH versus POST rule above, and the PRD and Synergy overview wording for the route (`PATCH`, body, `snapshot_outdated`, `not_a_reference`).
- **Candidate:** a `parseRouteId` helper for the UUID check in seven handlers now (lesson 6 listed six).
- Segment 4's roll-up reads outgoing references and reuses `decideRelationshipState` then `decideRelationshipStaleness`; the integration test for "moving the snapshot clears the roll-up" (segment 5) calls this route with the target's counters.

### Segment 4: The roll-up on the entity read

**Model:** Sonnet 5.5, **high**. **Brief steps:** 4 and 6.

**Goal:** `GET /api/synergy/entities/:id` carries `rollUp: { attention, relationshipIds }`, computed with one query, and the ETag covers it.

**Read first:** `src/api/read-entity.ts`, `src/api/entity.ts`, `src/contracts/entity.ts`, `apps/app/src/app/api/synergy/entities/[id]/route.ts`, `tests/integration/read-entities.test.ts`, and `listRelationships` for the join.

**Decide first:**

- **The query.** Recommended: `listOutgoingReferences(tx, entityId)` in `src/repository/relationships.ts`: live relationships from the entity, inner join `relationship_types` with `kind = 'reference'`, inner join the target's index row (tombstones included). One statement, on `relationships_from_id_idx`. Check its plan once with `EXPLAIN` in the test database and record it in the Handover.
- **The read contract.** Recommended: `entityReadSchema = entitySchema.extend({ rollUp: rollUpSchema })` in `src/contracts/entity.ts`; `toEntity` stays as it is for the create and status responses.
- **The handler needs the registry** to decide `locked` and `unknown`. Recommended: `readEntity` becomes `createReadEntityHandler(linkableTypes)`, like the list handler, and the route passes `LINKABLE_TYPES`.

**Steps:**

1. `src/repository/relationships.ts`: `listOutgoingReferences`.
2. `src/contracts/entity.ts`: `entityReadSchema` and `EntityRead`.
3. `src/api/read-entity.ts`: `createReadEntityHandler`: read the entity, read its outgoing references, decide each with `decideRelationshipState` and `decideRelationshipMarks`, combine with `decideRollUp`, then hash the whole response for the ETag as now. Update `src/server.ts` and the route.
4. `tests/integration/read-entities.test.ts`: the roll-up is null with no references; standard after a revision save on a target; red after a version save, a status change to deprecated, or a delete of a target; red wins over standard and both ids are listed; a locked target adds nothing. The ETag test (brief step 6): a change that moves only the roll-up (a version save on a target) gives a new ETag and a 200 to the old `If-None-Match`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: passes.
- The standard Verify above.

**Handover:**

Segment 4 ran 2026-12-12 to 2026-12-13, commit `13647e6` on `feat/synergy/staleness` (pushed).

**Built:**

- `src/repository/relationships.ts`: `listOutgoingReferences(tx, entityId)` returns `OutgoingReferenceRow[]` (`{ relationship, target }`): live relationships from the entity, inner join `relationship_types` with `kind = 'reference'`, inner join the target's index row (tombstones included), `ORDER BY created_at, id`. `EXPLAIN` on the test database (with `enable_seqscan = off`, because the tables are nearly empty): an index scan on `relationships_from_id_idx` (filter `deleted_at IS NULL`), then `entity_index_pkey` and `relationship_types_pkey` (filter `kind = 'reference'`) in nested loops, then a sort.
- `src/contracts/entity.ts`: `entityReadSchema = entitySchema.extend({ rollUp: relationshipRollUpSchema })` and `EntityRead`, exported from `src/contracts/index.ts`.
- `src/api/relationship.ts`: `toRollUpItem(row, linkableTypes, enabledFeatures)` returns `RelationshipRollUpItem`: `decideRelationshipState(target)`, then `decideRelationshipStaleness` (kind `reference`).
- `src/api/read-entity.ts`: `readEntityWithRollUp(tx, row, linkableTypes, enabledFeatures)` returns `EntityRead` (the query, `toRollUpItem`, `decideRollUp`); `createReadEntityHandler(linkableTypes)` replaces `readEntity` and hashes the whole body, roll-up included, before the `If-None-Match` check.
- `src/api/change-entity-status.ts`: `createChangeEntityStatusHandler(linkableTypes)` replaces `changeEntityStatus` and answers `readEntityWithRollUp` after the write, so its ETag is the one the next GET gives.
- `src/server.ts` exports both factories; routes `apps/app/.../entities/[id]/route.ts` and `.../[id]/status/route.ts` pass `LINKABLE_TYPES`.
- `tests/integration/read-entities.test.ts`: linkable types, entitlements, references made through the real POST, and a roll-up describe with 8 tests: no attention while fresh; standard after a revision; urgent after a version, deprecated or deleted (`it.each`); urgent over standard lists only the urgent id; a locked target adds nothing; the ETag changes (200 to the old one) when only the roll-up moves, with the note's own counters at 1/0/0. The first test now parses with `entityReadSchema`. A planted bug (dropping deleted targets in the query) fails only the deleted test.
- `tests/integration/entity-status.test.ts`: both handlers built with an empty `LinkableTypes` (its notes have no references) and parsed with `entityReadSchema`.
- Verify: `pnpm test:integration`: core 41, synergy 108 (100 + 8), sandbox-notes 11, sandbox-tasks 11; synergy unit 57; `pnpm turbo typecheck lint test build --force` 35/35; `prettier:check` clean.

**Departures from the plan (segment 5 and the close-out must use these):**

- **The status `PATCH` answers the same body as `GET`, roll-up included** (agreed with Pratik). Found when the existing D271 test ("the PATCH answer carries the same new ETag a GET gives") failed: an ETag names one representation of a resource, so both routes must agree. Removing the ETag from the PATCH would break D271, and a different ETag would give the client a validator that never matches. Cost: one indexed query per status change. This added a step, and `changeEntityStatus` is now `createChangeEntityStatusHandler`. Close-out updates the brief's decision 5 ("rides only on the `GET` response") and the Synergy overview's API section.
- **`ORDER BY created_at, id`** in `listOutgoingReferences`: the ids are hashed into the ETag, and without a stable order an `UPDATE` (which writes a new row version elsewhere on disk) could flip `[L1, L2]` to `[L2, L1]` and give a 200 where a 304 was correct. `created_at` does not change on an edit; `id` breaks ties.
- **The roll-up ids hold only the strongest level** (segment 1's rule); this segment's step 4 in the plan said "both ids are listed".
- **The mapping is `toRollUpItem` in `api/relationship.ts`** beside `toRelationshipListItem`, and the body is built by `readEntityWithRollUp`, shared by both handlers.
- **Four steps:** the query; the read route (contract, mapper, handler, export, route, two test imports); the status route; the tests.

**Pratik's questions:**

- Does the roll-up hide edited references while an urgent one exists? Yes in the roll-up; the relationships list still shows each reference's marks, and once the urgent one is confirmed the next read rolls up to standard with the others.
- Why a roll-up when the list has the marks? The list is paged (20) and loaded only when the links panel opens; the title dot needs one answer on every read; a client-side copy of the rule would drift and every client (AI agent, MCP) would need one.
- How does a user resolve stale links? One at a time with `PATCH .../snapshot`: "still holds" is a judgement per link, and a confirm-all would clear an urgent dot unread. A batch route is possible later; nothing asks for it.
- Show dots on each link too? Already the design: the list carries marks (segment 2); inline mentions get theirs from 3b's render data, after lesson 9's `mentioned` flag.
- Reuse `createListRelationshipsHandler` for the query? No: it is an HTTP handler, and `listRelationships` is paged and returns associations.
- Why no `listIncomingReferences`? Being cited does not make a target stale, and only the source's author acts; counting incoming references is lesson 11's delete block, a different question.

**Open:**

- **Roll-up shape for the 3b UI:** a client with only the entity read cannot highlight the standard references while an urgent one exists. If the UI needs it, the shape becomes ids per level (`{ attention, urgent: [...], standard: [...] }`), not one list of every id. Revisit when a screen consumes the roll-up.
- **Test helper candidate:** `LINKABLE_TYPES` is now copied into six integration test files; move it to `tests/helpers.ts` (its own small refactor).
- Segment 5's backlog item (the attention rule in SQL if the roll-up gets slow) stands; the roll-up now also runs on every status change.
- Close-out: the walkthrough shows the `EXPLAIN` plan in plain words and the ETag-order story; the API docs note that a status change answers the read representation.

### Segment 5: The scenario tests and the exit check

**Model:** Sonnet 5.5, medium. **Brief step:** 5 and the exit check.

**Goal:** one test file that proves the lesson's rules from a reader's view, then the code PR.

**Read first:** this brief's Steps 5 and the Handovers of segments 1 to 4. The test helpers in `@sidekick/test-utils` and the sandbox note and task routes the earlier tests use.

**Decide first:**

- **Overlap with segments 2 to 4.** Recommended: this file tells the scenarios end to end (note cites task, task moves, note sees it, author confirms); keep the earlier files for the edge cases of each route, and delete nothing.

**Steps:**

1. Test `packages/platform/synergy/tests/integration/staleness.test.ts`, one `it` per scenario: a version save on the task with a change note gives the note's reference a red mark and a red roll-up; a revision save gives standard; a status change to deprecated gives red; moving the snapshot clears the mark and the roll-up; an association to the same task never shows a mark, `violates` included; an `exception-to` link shows red when its rule gets a new version, and none right after a `violates` link is retyped to it; a target set to `superseded` directly in SQL gives red (nothing sets it before lesson 8).
2. Add the backlog item for moving the attention rule into SQL if the roll-up gets slow (next free B number in [[backlogged-unplanned]]); the close-out writes it up.
3. Push and open the code PR `feat(synergy): staleness marks, the snapshot route and the roll-up`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: passes; record each package's count in the Handover.
- The standard Verify above, then the PR's `checks` job green in CI (the exit check).

**Handover:**

Segment 5 ran 2026-12-13 on `feat/synergy/staleness` (Pratik commits and pushes; the code PR is opened after the push).

**Built:**

- `packages/platform/synergy/tests/integration/staleness.test.ts`: 8 scenario tests in two `describe`s, from the note author's view (`viewNote` reads `GET /entities/:id` for the roll-up and `GET .../relationships?direction=out` for each link). All calls go through the real guard and handlers: create, update, snapshot, status, read and list. Revision and version saves go through `saveEntityContent`.
  - A note cites a task that moves on: a version save gives `changed`/`urgent` on the link and an `urgent` roll-up; a revision save gives `edited`/`standard`; a status change to `deprecated` gives `urgent` with no mark; `superseded` set in SQL as the database owner (nothing sets it before lesson 8) gives `urgent`; confirming with `PATCH .../snapshot` `{ toVersion: 2, toRevision: 0 }` clears the link and the roll-up.
  - Associations and exceptions: `related-to` and `violates` to the same task never show a mark, even after a version save and a deprecation; an `exception-to` link shows `changed`/`urgent` when its rule gets a new version; a `violates` link retyped to `exception-to` after the rule moved shows nothing, because the retype takes the target's current counters.
- Mutation check: making `readMovedSnapshot` never return a snapshot fails the retype scenario here and the older retype test in `update-relationship.test.ts`.
- `content/docs/04-phases/backlogged-unplanned.md`: B26, move the attention rule into SQL if the roll-up gets slow (version 1.7.0).
- Verify: `pnpm test:integration`: synergy 116 (108 + 8), others unchanged (core 41, sandbox-notes 11, sandbox-tasks 11).

**Departures from the plan:**

- **Eight tests, not nine.** The brief's step 5 lists the ETag test (step 6) separately; segment 4 already wrote it, so it is not repeated. `confirmSnapshot` sends the counters (PATCH with a body), as segment 3 changed it.
- **`urgent`, not red,** in every title and assertion. Fields with nothing to show are checked with `toBeUndefined()`.
- **Five steps, not three:** the file's setup and the first scenario (5a); revision, deprecated and superseded (5b); the confirm (5c); associations and exceptions (5d); the backlog item (5e). Pratik asked me to write the doc edits (5e and this handover) instead of typing them.
- **Overlap with segments 2 to 4:** this file tells the scenarios; the route files keep their edge cases; nothing was deleted (agreed with Pratik).

**Pratik's questions:** none in this segment.

**Open:**

- Code PR `feat(synergy): staleness marks, the snapshot route and the roll-up`: Pratik pushes, then the PR is opened; its `checks` job is the exit check.
- Close-out (own session): everything recorded in the handovers of segments 1 to 5, plus "a malformed path id answers 404 in all handlers" in `AGENTS.md` and the decision log (coordinator's note), the PATCH versus POST rule, the `urgent`/`standard` wording in the PRD and Synergy overview, the status route's read body, and B26 in the plan.
