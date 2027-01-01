---
publish: true
id: plan.phase-3.lesson-13-race-tests
title: "Synergy Lesson 13: Race Tests"
created: 2026-11-01
updated: 2027-01-01
kind: plan
version: 2.2.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - testing
   - postgresql
status: completed
---

> **Lesson 13 of 14 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]]. Next: [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief|lesson 14]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** tests that prove the lock-first rule and the stale-write check under real concurrency, with two database connections interleaved on purpose, and a measurement of the cycle check on a large synthetic graph.

**Implements:** the overview's Testing section ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]] (measure the cycle check before choosing a closure table).

**Learning payoff:** why sequential tests can't catch a race; forcing an interleaving with two connections and an explicit wait (one transaction holds the lock while the other starts); what `pg_advisory_xact_lock` serialises and what the `content_seq` check catches without it; measuring a query (`EXPLAIN ANALYZE`, timing at realistic and extreme sizes) before optimising it.

## Handover from lesson 12

Lesson 12 ([[04-phases/03-synergy/00-lessons/lesson-12-tags/01-walkthrough|walkthrough]], [sidekick#110](https://github.com/mehtapratik/sidekick/pull/110)) left the repo like this:

- **Tags exist.** `tags` and `tag_applications` (tombstones visible, ids made by the server). Routes: `POST /api/synergy/entities/:id/tags` with `{ name }`, `DELETE /api/synergy/entities/:id/tags/:tagId`, `GET /api/synergy/tags` and `PATCH /api/synergy/tags/:id`. `GET /api/synergy/entities/:id` and the status `PATCH` carry `tags`. The repository is `repository/tags.ts`.
- **A create with a natural key needs no client id and no `Idempotency-Key`.** `applyTag` finds or creates the tag, then inserts with `onConflictDoNothing` on the partial unique index (the `where` must repeat the index's condition). No row back means no event and no `updated_at` move.
- **The user lock is what makes "find or create" safe** when two tabs add the same new tag at once. It is the same lock-first rule that this lesson's races test. A race test for it (two connections add `deep-work`) is not in the steps; add it if Pratik asks.
- **A deleted entity's tag applications stay live.** `deleteEntity` does not touch them, and "in use" (`selectLiveTagUses`) ignores deleted entities.
- **Add and remove use `requireLiveEntity`**, so a module that is off answers 403 `locked`. `GET /tags` and a rename name no entity and need no entitlement ([[D324]]).
- **Outbox:** `entity.tagged`, `entity.untagged` (subject: the entity) and `tag.renamed` (subject: the tag), with no name in any payload.
- **Names.** `readEntityWithRollUp` is now `readEntityWithDetails`. `markEntityUpdated` moves `updated_at` for a change beside the content. `tag_name_in_use` is a new 409 code.
- **Dev:** migrated through Synergy `0025`. Tests: integration core 45, synergy 252, sandbox-notes 81, sandbox-tasks 14; unit synergy 217.
- **Open:** B38 (the rest of tags), B40 (show a tag as typed), B41 (lint for a package's own entry point), B36 (restore, with a note on tags), and the items of lesson 11's handover that still stand.

**Coach reads first:** the overview's Write path (the lock and the stale check), lessons 3, 10 and 11's code and tests, the connections in `@sidekick/test-utils/db` (`packages/test-utils/src/db.ts`, [[D261]]).

## Steps

**Good to write yourself:** the second race (step 3), after the coach's version of the first.

1. **A two-connection harness.** A test helper that opens two transactions for the same user and lets a test step them in a chosen order.
2. **A passage link on an old copy.** Connections A and B read the same note (its `content_seq`); B saves it; A saves on its old base with an anchor and its declared link. A gets 409 `stale_content`, and the link does not exist ([[D301]]).
3. **Delete racing a new reference.** A starts deleting a task; B creates a typed reference into it (an association, `untyped` included, does not block, [[D325]]); exactly one of them commits, and the other fails with `delete_blocked` or `not_found`, never both succeeding.
4. **Two references that close a loop.** A links note 1 to note 2 while B links note 2 to note 1, both with `cites`. Exactly one commits, and the other fails with `cycle`. (This replaces the restore race: restore is backlog B36, [[D323]].)
5. **Cycle-check timing.** Generate a large synthetic graph for one user (sizes decided in the lesson, from realistic to far beyond MVP), time the cycle check on create, and record the numbers in the walkthrough and in the store-choices decision. They decide whether a closure table is ever needed.
6. **Break it.** Remove the lock call from one write and watch the delete race let both commit; put it back.

**Exit check:** steps 2 to 4 green in CI, step 5's numbers recorded, step 6 seen to fail.

**Out of scope:** load testing the API, the story 71 search test (3b).

## As built

An agent-driven lesson (Pratik, 2026-12-26): the coach wrote everything. The [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/01-walkthrough|walkthrough]] was added on 2027-01-01, and there is no notes page. The code is [sidekick#112](https://github.com/mehtapratik/sidekick/pull/112).

- **Harness (step 1):** `packages/platform/synergy/tests/race.ts`. `holdTransaction` runs a write in `withRLS` and keeps the transaction open until `release()`. `runRace` starts A, waits for A's work, starts B, then waits until B is queued behind the user lock (it reads `pg_locks` from a second connection; no sleeps), lets A commit, and returns both outcomes. If B is never queued because its write takes no lock, the wait ends when B's work ends, so a missing lock shows up as a failed assertion and not a timeout. The races call the repository inside `withRLS` and not the HTTP handlers, because the guard owns its transaction and a test cannot pause it.
- **Races (steps 2 to 4):** `tests/integration/races.test.ts`. A save on an old copy answers `stale_content` and creates no link, both when B committed first and when A waits on B's lock. A delete against a new reference gives `not_found` when the delete is first and `delete_blocked` when the reference is first; a third test releases both at once and never sees two commits. Two `cites` references that close a loop commit one and answer `cycle` to the other; two `related-to` associations both ways commit both.
- **Timing (step 5):** `tests/integration/cycle-check-timing.test.ts`, skipped unless `CYCLE_TIMING=1` (`CYCLE_TIMING_MAX` raises the size). It prints a table and asserts nothing. Result: no closure table for the MVP. A tree of 100,000 entities takes 317 ms. A chain 1,000 deep takes 1.2 s and 10,000 deep takes 4.8 s, because the `CYCLE` clause keeps each row's path; 100,000 deep fills the temp disk. 20 stacked diamonds (2^20 paths) take 5 s, because the walk is `UNION ALL`. Table and revisit trigger: [[03-system-design/functional-design/04-synergy/synergy-store-choices#Cycle check: a recursive query under a per-user lock|Synergy store choices]].
- **Break it (step 6):** with `withUserLock` taken off `deleteEntity`, "the reference first" and "never lets both commit" failed with both writes committed. The lock is back.
- **Not done:** a race for tags (two tabs add `deep-work`), as the lesson 12 handover said: only if Pratik asks. The tests ran on PostgreSQL 16 on the agent's machine; CI runs 17.
- **Open for the checkpoint:** a walk that visits each entity once (`UNION` and a visited set) is the first fix if a real graph is ever deep or has many paths between the same two entities.
