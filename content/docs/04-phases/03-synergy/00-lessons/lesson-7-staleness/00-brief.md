---
publish: true
id: plan.phase-3.lesson-7-staleness
title: "Synergy Lesson 7: Staleness Dots and the Roll-Up"
created: 2026-11-01
updated: 2026-12-09
kind: plan
version: 1.3.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
status: planned
---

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
