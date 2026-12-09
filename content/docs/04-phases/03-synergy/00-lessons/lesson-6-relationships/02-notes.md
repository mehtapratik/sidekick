---
publish: false
id: notes.phase-3.lesson-6
title: "Synergy Lesson 6 Notes: Relationships, Relationship Types and Cycles"
created: 2026-12-09
updated: 2026-12-09
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - graph
   - postgresql
   - api
   - idempotency
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-6-relationships/00-brief]]"
---

These notes record what lesson 6 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-6-relationships/01-walkthrough|the walkthrough]]. The lesson ran as seven segments, each in a fresh session, and shipped as [sidekick#80](https://github.com/mehtapratik/sidekick/pull/80).

## Mental models

- **A relationship points at an id, not at a table.** Both ends are `entity_index` ids, so a relationship can join a note to a task without Synergy knowing either package. The registry hands Synergy a map (`provider/type` to entitlement) as data, and Synergy imports no feature ([[D200]]).
- **Reference or association.** A reference means "I rely on the target": it records the target's version and revision, goes stale, blocks the target's delete and may not form a loop. An association only connects, and may loop. The kind belongs to the relationship type, not to the relationship row.
- **Why a loop is wrong.** Lesson 7 follows "who relies on me" backwards from a changed entity. A loop would put an entity both above and below another, and deleting either would stay blocked forever.
- **Recursive CTE.** A query with a start set and a step that refers to its own result, repeated until nothing new appears. The `CYCLE` clause marks a row that revisits a node, so a walk over a graph that already has a loop still ends.
- **Two flags, not a subtype.** `attached` (held outside the text: a field, a panel or the API) and `mentioned` (the source's text mentions the target) are independent. A relationship lives while at least one is true. `POST` creates `attached = true`; lesson 9 sets `mentioned`.
- **Decide, then act.** A pure function (`createRelationshipUpdatePlan`) takes the current row and the requested change and returns the next row, the events and three verdicts. A thin shell reads, checks, writes and records. The rules get unit tests with no database ([[D276]]).
- **Add or change needs both ends; remove needs none.** If a feature is revoked, the user must still be able to remove a relationship that points into it. Reads stay open and report `locked` ([[D281]]).
- **An idempotent create has two keys.** The client's `id` (the repeat names the same row) and the optional `Idempotency-Key` header (a repeat of the same request). The id is the stronger one, because a required header would not fix a repeated id ([[D272]]).
- **One answer for three "taken" cases.** A live row with other content, a deleted row and another user's row all answer 409 `id_in_use` with the same body. A caller learns "taken" and nothing more.
- **The guard rolls back every error response** ([[D268]]), so a stored idempotency key never survives an error. That is why only 201 responses are stored.
- **A `jsonb` column is `unknown` to Drizzle.** The runtime check is a zod `parse` in one mapper (`toNote`). `$type<>()` would only claim a shape; `customType` would hide the parse in the schema and run it on every read ([[D278]]).

## Pratik's questions

**Segment 1**

- *Should `RELATION_TYPE_STATUSES` be `RELATIONSHIP_KIND_STATUSES`?* No. A constant is named for the table and column it constrains.

**Segment 2**

- *Should `OUTBOX_EVENT_KINDS` live in `contracts/`?* No. `contracts/` holds what crosses the API boundary, and no route accepts or returns an event kind. It moves when a non-database layer needs it.
- *Why does `updated` not carry `fromId` and `toId`?* It should: the two ends never change, so repeating them can never go stale. Fixed before it was typed.

**Segment 3**

- *Should `linkable-type.ts` live in `contracts/`?* No. It is server-only (`resolve` takes a transaction in phase 3b) and no route accepts or returns it. `RelationshipState` does cross the boundary, so it is in `contracts/`.

**Segment 4**

- *Should hand-written SQL (the seed) move to a `.ts` folder so a regeneration cannot lose it?* No. Reference data belongs in the migration that creates its table. The catalog test and the `relationship-types` test fail if a `FORCE`, trigger, policy, seed row or grant goes missing. The rule is never to regenerate or squash migration history ([[D280]]).
- *What does "staleness cannot walk upward" mean?* See the loop model above.
- *Why is `attached` set on create, not `mentioned`?* See "Two flags".
- *Is a missing `Idempotency-Key` a 400?* No. The 500 came from a repeated `id`, which a required header would not fix, and a required header would break curl and API-key callers.
- *Why check the source end for `locked` when the UI cannot reach it?* The API takes `fromId` from the body, and the route has no feature of its own. An entitlement revoked while a tab was open, or an API key, would otherwise write from a locked type.
- *Should two different reference types in a loop be refused?* They already are: the walk looks at `kind = reference`, not at the type.
- *Can the `cited` name change?* Yes, and it did: `attached`. The flag clashed with the relationship type `cites`. Pratik's suggestion (`mentions` and `links`) was rejected: a boolean called `links` on a relationship row repeats the table's own name.
- *Should the repeated-id fix come before lesson 7?* Yes. It became segment 7, so one code PR closes the open item.
- *Is idempotency only for creates?* For state, `PATCH` with absolute values and `DELETE` already end in the same state. But a retried update repeats its side effects (an outbox event, `updated_at`, a version bump), and a retried delete would answer `not_found` instead of success. [[D272]] covers all of them.
- *Why not cap the key at 36 characters, a UUID's length?* Length and format are different rules. 36 refuses a ULID and still accepts 36 characters of garbage. The 255 cap only stops abuse. A UUID-only contract is a three-line change later.
- *Why does the cycle query run only for a reference type?* It is a recursive walk. An association's answer would be thrown away, and the `&&` order keeps it from running.

**Segment 6**

- *Why not fetch both directions in one call?* Items would need a per-item direction, the panel shows two sections with two cursors, and a self relationship would match both columns. `direction` is an enum, so `both` can be added later.
- *What does `(a, b) < (c, d)` mean in the cursor SQL?* A row comparison: `a < c`, or `a = c` and `b < d`.
- *Why `min(1)` on `type` and not on `cursor`?* An empty `type` filters on a type nobody has and would answer an empty 200, so it is a 400. An empty cursor already fails to decode and answers `invalid_cursor`.
- *Is "the far end" the end of a traversal?* No. A relationship has two ends, and the related entity is the one that is not the entity you list. There is no traversal.
- *Is `Active` or `Edge` better than `Live` and `End`?* No. `active` is a status; `live` means not deleted and allowed. An edge is the whole relationship; an end is one side.
- *Are the extra blank lines Prettier's doing?* Prettier writes one final newline. The editor's "render final newline" setting only draws a dimmed line number for it.

**Segment 7**

- *Should the error be vague instead of `id_in_use`?* No. The 409 already says "taken". Only a rate limit stops probing.
- *The check repeats in every provider: a generic helper, in core?* Yes to both: `createOrReplay`, which returns a result and throws no Synergy type.
- *With a composite key, could `onConflictDoNothing` tell whose row or which state?* No, with either key. A composite key would not conflict across users at all.
- *What are `jsonb` and `parse`, and what about `customType`?* See the jsonb model above.
- *Are the "left out", "changed" and "self relationship" tests needed?* "Left out" yes: it is the only guard of `?? null` and the default type. "Changed" was redundant and was swapped for "no longer attached", the only guard of `existing.attached`. A self relationship is `cycle` for a reference type (already tested) and allowed for an association type (open item).

## Corrections and surprises

- **`ApiHandler<never>` passed typecheck, lint and tests, and failed `next build`.** Next calls every route with `{ params }`. Segment 1 got it wrong; segment 4 found it. Every segment's Verify now includes `build`.
- **The first cycle check had four faults**, found by running it against a planted graph: `deletedAt` for `deleted_at`, `firstRow[0]` for `firstRow?.forms_cycle` (always false), no join to the types (associations walked), and no self rule.
- **Cursor on raw `created_at` repeats a row.** Postgres keeps microseconds and a JavaScript `Date` keeps milliseconds. The query now compares `date_trunc('milliseconds', created_at)`. A planted `<` to `<=` change made the paging test fail with "expected length 1 but got 2".
- **A missing `[ ]` made a check dead.** `const createdRow = await …returning()` is an array, always truthy, so `id_in_use` never fired. Typecheck named the line.
- **Dead code after a `catch`** is flagged by neither typecheck nor lint.
- **Imports from Synergy's own `server.ts` inside `repository/`** create a cycle once `server.ts` exports a handler. This became [[D275]].
- **`lib` has no `toSorted` or `toReversed`.** Use `.sort()` and `.reverse()` on a copy.
- **A migration that changes a `FORCE`d table's rows must `NO FORCE` first.** Otherwise it runs as a role that bypasses RLS.
- **The seed comes before `FORCE ROW LEVEL SECURITY`.** `FORCE` binds the owner, and there is no insert policy.
- **A tombstone with both flags false cannot be restored** by the strict restore trigger, because the live-row CHECK refuses the result. Delete leaves the flags as they were, so lesson 11 can restore.
- **Sandbox creates answered 500 on a repeated id** since lesson 4. Segment 7 closed it for notes, tasks and relationships.
- **The coach's process.** The coach checked every file in a scratch worktree before handing it over, diffed Pratik's typed files against the checked copies, ran the query against a real database with a throwaway probe, and planted mistakes to watch the tests fail. The faults it caught are the list above.

## Decisions recorded

| Id     | Where                                                                                    | Decision                                                                                  |
| ------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [[D272]] | [[03-system-design/non-functional/api/idempotent-api\|Idempotent API]]                   | Every mutation is safe to repeat (creates by id or key, updates as end state, delete 200) |
| [[D276]] | [[08-ai-coding-harness/architecture-invariants\|Architecture Invariants]]               | Decide in a pure function, act in a thin shell; a generic helper by the rule of three     |
| [[D277]] | [[08-ai-coding-harness/architecture-invariants\|Architecture Invariants]]               | One noun: relationship, relationship type; `live` is not `active`; `get*` one, `list*` a page |
| [[D278]] | [[08-ai-coding-harness/architecture-invariants\|Architecture Invariants]]               | Read every jsonb column through one mapper that parses with the contracts schema          |
| [[D279]] | [[03-system-design/non-functional/security/with-api-guard\|withApiGuard]]               | Never cache an authorization decision across requests                                     |
| [[D280]] | [[03-system-design/non-functional/database/migration\|Migration]]                       | Never regenerate, squash or edit applied migration history                                |
| [[D281]] | [[03-system-design/functional-design/04-synergy/00-overview\|Synergy Overview]]         | A write that adds or changes a relationship needs both ends unlocked; a removal does not  |

Smaller rules went into [[08-ai-coding-harness/coding-standards|coding standards]] (items 12 and 13): comments only where they help and say why; a test earns its place by failing for a mistake no other test catches. The lesson also produced [[D273]] (verb function names, renamed in PR #74 before it), [[D274]] (`requireRow`) and [[D275]] (import the defining file).

Smaller choices without an id: page size 20, newest first, ties by `id` (each list keeps its own page size); `direction` is an enum without `both`; `label: null` clears a label; a malformed path id answers 404; the cursor compares milliseconds.

## Docs updated by this lesson

The README (status, what exists, layout); the Synergy overview (API table, errors); the PRD relationships, foundations and `spec.md` pages; `mentions-and-link-lifetime`, `anchors-survey`; the glossary (`mention`, new `attached`, `relationship-type`, `related-entity`); the plan and the lesson 7 and lesson 9 briefs; the idempotent API page, the migration page, the guard page, the architecture invariants, coding standards, best practices and the agent guide; and the decisions log. The lesson folder is now `lesson-6-relationships`.

## Open items

- **A rate limit on failed creates** (id probing) for the hardening phase.
- **A self relationship is allowed for association types** (`related-to`, `violates`: 201) and refused for reference types (409 `cycle`). A passage link inside one entity may need it. Decide in lesson 10 and add a test.
- **Pruning `idempotency_keys`** waits for the first pruning job.
- **Multi-user relationship removal** is an open question for the sharing phase (follow the right to edit the source end).
- **Candidates by the rule of three:** a `parseRouteId` helper (the UUID check sits in six handlers); one shared "conflict to response" line (three copies now); moving `decideRelationshipState` from `api/` into `registration/`; a `both` direction when a screen needs one merged list.
- **Optional:** delete the redundant "edited" tests in the notes and tasks tests.
