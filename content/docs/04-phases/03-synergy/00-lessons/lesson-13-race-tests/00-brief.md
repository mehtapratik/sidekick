---
publish: true
id: plan.phase-3.lesson-13-race-tests
title: "Synergy Lesson 13: Race Tests"
created: 2026-11-01
updated: 2026-12-26
kind: plan
version: 2.1.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - testing
   - postgresql
status: planned
---

> **Lesson 13 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]]. Next: [[04-phases/03-synergy/01-checkpoint-3a/00-brief|Checkpoint 3a]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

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
