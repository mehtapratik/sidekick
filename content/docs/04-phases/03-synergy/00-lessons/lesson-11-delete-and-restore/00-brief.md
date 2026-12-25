---
publish: true
id: plan.phase-3.lesson-11-delete-and-restore
title: "Synergy Lesson 11: Delete"
created: 2026-11-01
updated: 2026-12-24
kind: plan
version: 3.0.1
tags:
   - plan
   - phase-3
   - task
   - synergy
   - database
   - entitlements
status: planned
---

> **Lesson 11 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief|lesson 10]]. Next: [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** three things, after one cleanup (the table `entity_mentions` goes). A plain mention stops acting like a dependency. A user without a module gets no answer about that module's entities. And an entity can be deleted, unless a live reference points at it.

**Restore is not in this lesson** (Pratik, 2026-12-24, [[D323]]). The first plan (version 2.4.0 of this brief) also restored entities and links. That design is backlog B36. The folder keeps its old name so that the URL does not change.

**Implements:** the overview's Write path ("Delete") and [[D324]] ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), and [[D325]] ([[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]]).

**Learning payoff:** a delete as a guarded state change, not a row removal; how PostgreSQL applies a row-level security policy to the new version of a row; where an authorization check belongs when one route serves every module; an error that names each problem, so that a client can repair its request.

## Handover from lesson 10

Lesson 10 ([[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|walkthrough]], [sidekick#101](https://github.com/mehtapratik/sidekick/pull/101)) left the repo like this:

- **A link can point at words of its target.** `relationships` has `anchored_text` (null: the whole target) and `anchor_removed_in_version` (null: the anchor is there), migration `0021`, and a CHECK that a row with no target has no text and a row with no text has no removed version. There is no `entity_anchors` table ([[D300]]).
- **The save is one function with two halves.** `saveEntityRefs(tx, { entityId, refs, isNewVersion, newMentionedRelationships, newAnchoredRelationships, actor, linkableTypes, enabledFeatures })`. `refs` is `{ mentions: [{ relationshipId }], anchors: [{ relationshipId, anchoredText }] }`. One `deletionBatchId` per save goes to `updateAnchoredRelationships` (which tombstones associations whose anchor is gone, through `removeAnchoredAssociations`) and to `removeUnheldRelationships`, so one save that drops a mention and an anchor is one batch ([[D297]]).
- **Associations tombstoned by an anchor carry actor `system` and reason `anchor_removed`**, keep `attached` and `mentioned` as they were, and move their source's `updated_at` (B34 would remove that write). 
- **A reference whose anchor a new version removed stays live** with `anchor_removed_in_version` set, mark `anchor_removed`, attention `urgent`. "Still holds" does not clear it. A later save that reports the anchor again sets the column to null (`relationship.anchor_restored`); a revision never refuses again for an anchor already removed.
- **No entity links to itself** (`self_relationship`, 422, [[D303]]).
- **Names.** Mention and anchor names pair: `createMentionedRelationships` / `createAnchoredRelationships`, `decideEntityMentionChanges` / `decideEntityAnchorChanges`, `EntityMentionPlan` / `EntityAnchorPlan`, `newMentionedRelationships` / `newAnchoredRelationships`, `matchesMentionedCreate` / `matchesAnchoredCreate`.
- **Codes:** `anchor_not_allowed`, `relationship_not_anchored`, `self_relationship` (422); `anchor_referenced` (409, with `anchors: [{ relationshipId, fromId, anchoredText }]`). `ApiErrorDetails` may carry a list of flat objects.
- **Dev:** migrated through Synergy `0021`. Tests: integration core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11; unit synergy 190. Every unit's Verify ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`; the cloud container needs Node 24 for pnpm.
- **Open:** B33 (choose words at both ends), B34 (show removed associations), B32; direct mentions will be Tiptap nodes; `LINKABLE_TYPES` is copied into the integration test files.

## What the plan found in the merged code

1. **The app can't soft-delete a sandbox note** (checked on PostgreSQL 16, 2026-12-23). The policy hides rows with a `deleted_at`. PostgreSQL also applies that rule to the new version of the row when the `UPDATE` reads the table, so the soft delete answers "new row violates row-level security policy".
2. **A save answers 404 when a declared link's other end was deleted in another tab.** The whole save rolls back, and every later autosave fails the same way. A delete makes this possible for the first time.
3. **Four Synergy routes don't check the entity's own module** (read from the code, 2026-12-24): `GET /entities/:id`, `PATCH /entities/:id/status`, `GET /entities/:id/versions` and `GET /entities/:id/relationships`. Example: a user's Tasks module is off, and `GET /entities/<task id>` still answers with the task's name. `readEnabledFeatures` is used there only for the entities at the other end.
4. **A link into a locked target returns the target's words.** `toRelationship` always copies `anchoredText`, so the list and `GET /relationships/:id` show content of a module that the user does not have. [[D113]] allows name, type and status only.

## Decisions

Agreed with Pratik on 2026-12-23 and 2026-12-24.

1. **`untyped` becomes an association** ([[D325]]). "@Fix sink" in a daily note says "this note mentions the task", not "this note depends on it". As an association it never blocks a delete, never closes a cycle, never refuses an autosave and never shows a dot. The state `deleted` and the target's status still show. A user who wants a dot gives the link a type, such as `cites`.
2. **A locked module does not answer** ([[D324]]). Each of the four routes answers 403 `locked` when the caller lacks the entity's entitlement. An id that is missing, deleted, foreign or of an unregistered type stays 404. For an entity that is locked and deleted, the answer is `locked`, in the order `decideRelationshipState` already has. Two things stay as they are: a link seen from the side the user can open still shows the locked target's name, type and status, and an unlink needs no entitlement ([[D281]]). `anchoredText` is left out when the target is `locked` or `unknown`.
3. **A delete is refused while a live reference points at the entity:** 409 `delete_blocked` with `referencedBy`, the number of distinct source entities ([[D308]]). Associations never block, `untyped` included. The entity's own outgoing links never block. The user deprecates or supersedes the entity, or the sources unlink first.
4. **A delete takes the outgoing links with it.** The entity and its live outgoing links (solos, lists and members) become tombstones in one transaction. The links share one new `deletion_batch_id` and the reason `entity_deleted`. The status does not change. A link into the deleted entity that did not block stays live and shows the name with the state `deleted`.
5. **A repeated delete answers 200,** writes nothing and records nothing ([[D309]]).
6. **Two outbox kinds** ([[D310]]): `entity.deleted`, and one `relationship.deleted` for each link that goes with the entity.
7. **A save names the links that it can't create** ([[D320]]): 409 `save_conflict` with `conflicts: [{ relationshipId, reason }]`, for `newMentionedRelationships` and `newAnchoredRelationships`. The reasons are `locked`, `target_deleted` and `source_deleted`. The editor turns those marks into plain text and saves again. An unknown id or another user's id stays 404.
8. **The sandbox tables keep "tombstones hidden", with a policy that works.** The policy loses its `deleted_at` term, and each query asks for live rows. The trigger stays: a deleted row is frozen. No new trigger and no change to `entity_index` is needed.
9. **`entity_mentions` is dropped** ([[D314]]; Pratik, 2026-12-24). Lesson 9 added it to compare a save's marks with those of the save before. The comparison that was built uses `relationships.mentioned` instead, so every save writes the table and no application code reads it. The API does not change.

## The session

**One session, one branch, one code PR:** `feat/synergy/delete`. A fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`), Opus 5.6, medium effort, with this prompt: "Run Synergy lesson 11. Follow lessons mode. Read the lesson 11 brief and only the files it lists." Open with the briefing, then coach one unit at a time. The close-out is its own session after the merge.

All commands run from the repo root, `~/Projects/sidekick`. **Counts at the start:** integration core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11; unit synergy 190.

**Read first** (under `packages/platform/synergy/src/` unless another path is given): `repository/entities.ts`, `repository/relationships.ts` (`requireLiveEnd`, `countReferencers`, `createTombstone`, `removeUnheldRelationships`, `deleteRelationship`), `repository/entity-refs.ts`, `repository/outbox.ts`, `contracts/errors.ts`, `api/relationship-state.ts`, `api/relationship.ts`, `api/read-entity.ts`, `api/change-entity-status.ts`, `api/list-versions.ts`, `api/list-relationships.ts`, `api/read-relationship.ts`; `packages/features/_sandbox/notes/src/server.ts` and `db/schema/notes.ts`, and the same two for tasks; `packages/foundation/core/tests/integration/catalog.test.ts`.

**Good to write yourself:** the entitlement check (unit 2) and `deleteEntity` (unit 4).

**Units:**

1. **Cleanup, then `untyped` is an association** (decisions 9, 1). Branch first: `git switch main && git pull && git switch -c feat/synergy/delete`.

   **Drop `entity_mentions`:** delete `db/schema/entity-mentions.ts` and its export in `db/schema/index.ts`; in `saveEntityRefs`, delete the `insert`, the `delete` and what only they use, and correct its JSDoc (step 4 and the line on tombstones); delete its line in core's `catalog.test.ts`. Then `pnpm db:generate --filter=@sidekick/synergy -- --name=drop_entity_mentions`, and check that the migration only drops this table. In `note-mentions.test.ts`, delete the helper `mentionedIds` and correct the comment at the top. Where a test already checks `mentioned` on the row, delete the `mentionedIds` line. Where it checks a target's mark or a mark on a tombstone, check that the note's stored body still has the mark, because those marks never set `mentioned`.

   **`untyped`:** `pnpm db:generate --filter=@sidekick/synergy -- --custom --name=untyped_association`, with one statement: `UPDATE relationship_types SET kind = 'association' WHERE source_key = 'untyped';`. The migration role bypasses RLS, as in `0012`. No application code changes, because every rule reads `kind`. Correct the comments that call `untyped` a reference, and any test that fails for the same reason.
2. **A locked module does not answer** (decision 2). One helper in Synergy reads a live entity for a caller, or throws `not_found` or `locked`; it reuses `decideRelationshipState`, and `requireLiveEnd` uses it too, so there is one rule. The four handlers call it. `listEntityVersions` becomes `createListEntityVersionsHandler(linkableTypes)`, and `readRelationshipHandler` becomes a `create…Handler` too, so their route files pass `LINKABLE_TYPES`. `toRelationship` gets the target's state and leaves out `anchoredText` for a locked or unknown target; check every caller, the answers to `PATCH` and to a repeated `POST` included.
3. **Tables that can delete** (decisions 6, 8). In each sandbox package: the policy without its `deleted_at` term (renamed to `…_own_rows`), a migration, and `isNull(deletedAt)` in every query. In `catalog.test.ts`, "tombstones hidden" keeps its two triggers and now expects no `deleted_at` in the policy. In Synergy: the kind `entity.deleted` in `db/schema/outbox.ts` and `repository/outbox.ts`, with its migration for the CHECK.
4. **Delete an entity** (decisions 3, 4, 5). `contracts/errors.ts`: `delete_blocked` with its body schema. New `repository/entity-deletion.ts`: `deleteEntity(tx, { id, provider, type, actor })`. An entity of another provider or type is `not_found`, so a notes route can't delete a task. An entity that is already deleted returns before any `UPDATE`, because the trigger refuses a second one. `countReferencers` works as it is, because `untyped` is no longer a reference. One `UPDATE` on `from_id` covers solos, lists and members. The provider's `DELETE` handler calls it and soft-deletes its own row in the same transaction; `apps/app/src/app/api/sandbox/notes/[id]/route.ts` and the tasks one export `DELETE` with `feature` and `lockUser: true`.
5. **A save names the links it can't create** (decision 7). `contracts/errors.ts`: `save_conflict` with its body schema. In `repository/entity-refs.ts`, a save checks the other end of every declared link first and refuses the bad ones together.
6. **Scenario tests, the PR.** Write the missing tests below, correct the comments that this lesson makes false (both sandbox schemas), and open the code PR.

**Integration tests,** through the guarded routes:

- **Untyped:** a plain mention of a task does not block its delete; two notes that mention each other are both accepted; a revision that drops the words of an `untyped` anchored link is accepted, and the link becomes a tombstone; a new version of the target gives an `untyped` link no mark and no attention, also in `rollUp`; a retype from `untyped` to `cites` takes a fresh snapshot.
- **Entitlements,** each with the module turned off after the data was made:
   - each of the four entity routes answers 403 `locked` for a task and writes nothing; a deleted task is `locked` too; another user's task stays 404;
   - the note that links to the task still opens, lists the link as `locked`, and shows no `anchoredText`; `GET /relationships/:id` shows none either;
   - every sandbox route (create, save, delete) answers 403 from the guard;
   - the user can still unlink from the note, and can still delete the note;
   - turning the module on again brings every answer back.
- **Delete:** a task that a note cites is refused with `referencedBy`, and nothing is written; two links from one note count as one; deleting the note works, and then the task can go; an association does not block, and its source still reads the task's name with the state `deleted`; `violates` does not block and `exception-to` does ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]); a list goes with its members in one batch; a repeat is 200 with no event; the id of a task sent to the notes route is 404, and the task stays live; another user's id is 404; a deleted note answers 404 to a read and to a save; a `POST` of a new link into a deleted entity is 404.
- **Save after a delete:** a note declares two new links, one to a deleted task and one to a live task: `save_conflict` names the first only, and nothing is written; the same for an anchored link whose source is deleted, and `locked` for a target in a disabled module; an unknown id is 404.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`, then `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, and CI green on the PR.
- Break it once: remove the entitlement check from one handler, and see its test fail. Put it back.

**Exit check:** the tests above green in CI. Proves "deleting a referenced target is blocked", and completes "disabling a module makes its links locked".

**Out of scope:** restore and undo (B36), erasure (B1), the list of referencers behind a blocked delete (B30, B32), the race version of these tests (lesson 13), and any screen.

## For the close-out

Besides the walkthrough, the notes and the handover to lesson 12, these pages still describe the code before this lesson: [[03-system-design/non-functional/security/row-level-security|Row-level security]] and [[03-system-design/non-functional/database/delete-models|Delete models]] (the "tombstones hidden" policy), `entity_mentions` in the overview (Tables with its drawing, Tombstones, Indexes, Save content), in Delete models, in [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] and in [[03-system-design/non-functional/offline-ready|Offline ready]], and the overview's API section ("Built so far" notes, the new routes and codes). Three more places name the table or say what the code seeds until this lesson: the README's status, "Where things stand" in the [[08-ai-coding-harness/agent-guide|agent guide]], and "until lesson 11" (`untyped`, `entity_mentions`) in the overview, [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]] and the [[02-prd/03-features/01-synergy/spec|spec]]. Tell the 3b and editor lessons that a delete dialog must not say "permanently" while B1 is open.
