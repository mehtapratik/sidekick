---
publish: true
id: plan.phase-3.lesson-11-delete-and-restore
title: "Synergy Lesson 11: Delete and Restore"
created: 2026-11-01
updated: 2026-12-23
kind: plan
version: 2.0.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - database
status: planned
---

> **Lesson 11 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief|lesson 10]]. Next: [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** deleting an entity, with the rule that keeps links true: a delete is refused while a live reference points at the entity. A delete that goes through tombstones the entity and its outgoing links as one batch. Restore of an entity and undo of an unlink bring back what was removed, but only after re-checking the rules, because the graph may have changed since.

**Implements:** the overview's Write path ("Delete", "Restore and undo") and Tombstones ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), [[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]], [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (only references block a delete).

**Learning payoff:** a delete as a guarded state change, not a row removal; grouping tombstones with a batch id; why a restore must re-check rules that held when the row was deleted (time-of-check versus time-of-use); naming every conflicting edge in an error so a client can explain it; what a person wrote (kept) versus what the server derives (worked out again).

**Coach reads first:** the overview sections above, lesson 3's restore-aware trigger and tests, lesson 6's cycle check, lesson 8's supersede (a replacement can't be deleted while an old entry points at it).

## Notes from lesson 3

Earlier notes, kept as they were written. Where they differ from **Decisions** below, the decisions win: 2 (strict restores), 1 (erasure), 9 (`list_deleted`), 4 and 5 (passages).

- **Restores are strict** ([[D263]]): the trigger refuses a restore that changes anything but `deleted_at` and the provenance columns. Give `restoreEntity` the signature `restoreEntity(tx, id, actor)`, with no field for edits, so the rule also holds at design time; a restore that edits is a restore, then a save, in one transaction.
- **Erasure and cascades:** deleting a profile cascades into `entity_index` and `version_log`, and the cascade fires `enforce_soft_delete`. Erasure must set `SET LOCAL app.allow_hard_delete = 'true'` first.

- **Lists (design session, 2026-12-19, [[D290]]):** a member has no lifetime of its own. Restoring a list restores its whole batch; restoring one member while its list is a tombstone answers 409 with its own code (for example `list_deleted`).
- **Passages (planning of lesson 10, 2026-12-22, [[D302]]):** an association becomes a tombstone when its passage goes. Decide what a restore of a link does when its passage is still gone. Recommended: refuse with `restore_conflict`, because a restored association would be removed again by the target's next save. **Open: how does the restore know?** (Pratik's question on `entity_anchors`, 2026-12-23.) A tombstone can't be updated, so a save of the target can't record on it that the anchor went or came back. Example: A's author unlinks, B drops the words in a revision, then A's author restores. The live reference would show no mark, and B's next revision would be refused. A small `entity_anchors` table, written like `entity_mentions` with tombstones included, answers it. Decide it when this lesson is planned; [[D300]] refused the table when nothing needed it.

## Handover from lesson 10

Lesson 10 ([[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|walkthrough]], [sidekick#101](https://github.com/mehtapratik/sidekick/pull/101)) left the repo like this:

- **A link can point at words of its target.** `relationships` has `anchored_text` (null: the whole target) and `anchor_removed_in_version` (null: the anchor is there), migration `0021`, and a CHECK that a row with no target has no text and a row with no text has no removed version. There is no `entity_anchors` table ([[D300]]).
- **The save is one function with two halves.** `saveEntityRefs(tx, { entityId, refs, isNewVersion, newMentionedRelationships, newAnchoredRelationships, actor, linkableTypes, enabledFeatures })`. `refs` is `{ mentions: [{ relationshipId }], anchors: [{ relationshipId, anchoredText }] }`. One `deletionBatchId` per save goes to `updateAnchoredRelationships` (which tombstones associations whose anchor is gone, through `removeAnchoredAssociations`) and to `removeUnheldRelationships`, so one save that drops a mention and an anchor is one batch ([[D297]]). A restore of that batch (this lesson) brings both back.
- **Associations tombstoned by an anchor carry actor `system` and reason `anchor_removed`**, keep `attached` and `mentioned` as they were, and move their source's `updated_at` (B34 would remove that write). Restoring such a link is the open question below.
- **A reference whose anchor a new version removed stays live** with `anchor_removed_in_version` set, mark `anchor_removed`, attention `urgent`. "Still holds" does not clear it. A later save that reports the anchor again sets the column to null (`relationship.anchor_restored`); a revision never refuses again for an anchor already removed.
- **A tombstone cannot be updated** (the restore-aware trigger), so a save of the target records nothing on a tombstoned link. This is the gap under "Passages" above: restore must re-check whether the anchor is still in the target's body, or an `entity_anchors` table must answer it. Decide when this lesson is planned.
- **No entity links to itself** (`self_relationship`, 422, [[D303]]): restore needs no new check for it.
- **Names.** Mention and anchor names pair: `createMentionedRelationships` / `createAnchoredRelationships`, `decideEntityMentionChanges` / `decideEntityAnchorChanges`, `EntityMentionPlan` / `EntityAnchorPlan`, `newMentionedRelationships` / `newAnchoredRelationships`, `matchesMentionedCreate` / `matchesAnchoredCreate`.
- **Codes:** `anchor_not_allowed`, `relationship_not_anchored`, `self_relationship` (422); `anchor_referenced` (409, with `anchors: [{ relationshipId, fromId, anchoredText }]`). `ApiErrorDetails` may carry a list of flat objects.
- **Dev:** migrated through Synergy `0021`. Tests: integration core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11; unit synergy 190. The next free datum is D306. Every unit's Verify ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`; the cloud container needs Node 24 for pnpm.
- **Open:** B33 (choose words at both ends), B34 (show removed associations), B32; direct mentions will be Tiptap nodes; `LINKABLE_TYPES` is copied into the integration test files.

## Steps

The first version of this plan had an erasure step. Decision 1 proposes to move it out.

**Good to write yourself:** the restore decision (unit 3).

1. **Tables that can restore.** The sandbox tables keep visible tombstones, and one shared trigger allows a restore.
2. **Delete an entity.** `DELETE` on the provider's route. Refused with `delete_blocked` while a live reference points at the entity; otherwise the entity and its outgoing links become tombstones in one batch.
3. **The restore decision.** A pure function: which links come back, with which values, and what refuses.
4. **Undo an unlink.** `POST /api/synergy/relationships/:id/restore`.
5. **Restore an entity.** `POST` on the provider's `/:id/restore` route, with the links its delete removed.
6. **Prove it.** Scenario tests through the guarded routes.

**Exit check:** step 6 green in CI. Proves the exit criterion "deleting a referenced target is blocked", and with lesson 6, "reference cycles are rejected".

**Out of scope:** a Trash screen, a list of removed links (B34), the list of referencers behind a blocked delete (B30, B32), the editor's undo, the race version of these tests (lesson 13), and erasure if decision 1 is agreed.

## What the plan found in the merged code

Checked on 2026-12-23. The first three ran against the repo's migrations on a throwaway PostgreSQL 16; the fourth ran the repo's version of `fractional-indexing`. The fifth and sixth come from reading the code.

1. **A link that lost its last holder can't be restored today.** A save that drops the last mark, and `PATCH { attached: false }`, write a tombstone with `attached` and `mentioned` both false. Clearing `deleted_at` alone fails `relationships_live_check`. Setting a holder in the same update fails the strict restore trigger ([[D263]]).
2. **The app can't soft-delete a sandbox note today.** The policy hides rows with a `deleted_at`. PostgreSQL also applies that rule to the new version of the row when the `UPDATE` reads the table, so the soft delete itself answers "new row violates row-level security policy". [[03-system-design/non-functional/security/row-level-security|Row-level security]] says that this update works. That is wrong for every table in the "tombstones hidden" model.
3. **`markEntityStatus` can't move a tombstone,** although its comment says it does: the trigger refuses the update.
4. **A member's old position can be taken.** In a list `a0, a1, a2`, delete the middle member and add one after the first: the new member gets `a1`. Restoring the old member then breaks the unique index on `(parent_id, position)`.
5. **Restoring an entity can never close a cycle.** A cycle through A needs a live reference into A. None exists when A is deleted (the delete block), and none can be made while A is deleted (`requireLiveEnd` answers `not_found`). Only the undo of one link can close a cycle: unlink A to B, link B to A, then undo. The earlier briefs of this lesson and of lesson 13 tested a case that can't happen.
6. **Erasing one entity would block saves of the notes that mention it.** Erasing the index row removes its links by cascade. A mark in another note then names a link that does not exist, and that note's next save answers 422 `mention_not_allowed`.

## Decisions (proposed 2026-12-23, not agreed yet)

1. **Erasure moves to backlog B1.** No route, screen or user needs it now, B1 already holds the erasure job, and finding 6 shows that it needs its own design: what stays behind so that a mark can say "permanently removed". The brief's step 4 and spec story 48 ([[D120]]) go there with that finding.
2. **What a restore may change (amends [[D263]]).** What a person wrote or chose never changes: the ends, the type, the label, the snapshot. What the server derives is worked out again, because it can be out of date: `attached`, `mentioned`, `position`, `anchored_text`, `anchor_removed_in_version`. The trigger lists these five columns for `relationships` only. The alternative, "restore exactly, then update", fails on finding 1.
3. **One restore function in core.** Core gets `block_update_on_deleted_except_restore()`; a table names its extra columns when it binds the trigger. `entity_index`, `relationships`, `sandbox_notes` and `sandbox_tasks` bind it, and Synergy's own function is dropped. [[03-system-design/non-functional/database/soft-delete-support|Soft-delete support]] planned this move for the second package that needs restores. The sandbox tables move to "tombstones visible", so their queries must ask for live rows.
4. **How a restore knows whether the anchor is still there: it asks the target's provider.** `LinkableTypeServer` gets `readRefs(tx, entityId)`, which returns what `extractRefs` finds in the stored body. A note reads its body; a task has no text and returns empty sets. No `entity_anchors` table. The table would add two statements to every autosave to serve a rare restore, need a backfill, and be a second copy of what the body says. The method also gives the current words, so `anchored_text` is right at once. Its cost: one body read for each target with an anchored link, and one more method for each provider.
5. **An anchor that is gone.** A reference comes back with the mark `anchor_removed`, as if it had stayed live. An association: undoing it is refused, because the target's next save would remove it again ([[D302]]); when its entity is restored, that one link stays a tombstone and the rest comes back. A "see also" must not stop a user from getting a note back.
6. **Which holder a restored link has.** `mentioned` is true when the source's content has the mark now (`entity_mentions`). If it has none, the link is `attached`: the user asked for the link, and that is what "attached" means. So after an undo in the text, an editor saves first and restores second; in the other order the link becomes attached.
7. **The id names what comes back.** A solo restores itself. A list restores itself and the members its own removal took. A member restores itself, into a live list only ([[D290]]). A save that removed two links is undone with two calls. This narrows the last sentence of [[D297]]: restoring a whole batch because of one id would bring back links that the user did not ask for.
8. **An entity remembers its batch.** `entity_index` gets `deletion_batch_id`. A restore brings back only the links with that batch, so a link that was unlinked before the delete stays unlinked.
9. **What refuses a restore.** 409 `restore_conflict` with `conflicts: [{ relationshipId, reason }]`, every conflict at once and nothing written. Reasons: `target_deleted` (references only; an association may point at a deleted entity, as a live one may), `cycle`, `anchor_removed` (associations), `source_deleted` and `list_deleted`. `list_deleted` is a reason, not a code of its own as lesson 3's note suggested, so a client handles one body. A member whose old position is taken goes right after the member that has it.
10. **Entitlements.** Undoing one link needs both ends unlocked (`locked`, [[D281]]). Restoring an entity does not check its targets: its links were there before, and a link into a disabled module stays ([[D121]]).
11. **`delete_blocked` carries `referencedBy`, a count,** as `confirmation_required` does and as [[D117]] asks. The first brief said "naming the referencing links"; `GET /entities/:id/relationships?direction=in` lists them, and B30 and B32 cover the screen.
12. **Supersede.** Deleting a superseded entity keeps its status, so a restore brings it back superseded with its `superseded-by` links. Undoing a removed `superseded-by` marks the source superseded again and does not ask for a confirmation, because it returns to a state the user already confirmed.
13. **Repeats ([[D272]]).** A repeated delete or restore answers 200, writes nothing and records nothing. Neither moves `version`, `revision` or `content_seq` ([[D119]]).
14. **Three outbox kinds:** `entity.deleted`, `entity.restored`, `relationship.restored`, plus one `relationship.deleted` for each link that goes with its entity.

**What this costs, accepted for the MVP:** if a note references a task and both are deleted, the note can't come back before the task does. The answer names the link, so the user knows what to restore first.

## The session

**One session.** The application code is about 700 lines with comments (an estimate). Lesson 10 added about 950 lines outside its tests, in one session. If the session grows too long, stop after unit 2, where a delete works and nothing restores yet, write the Handover, and run units 3 to 6 in a fresh session.

**How to run it:** a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`), Opus 5.6, medium effort, with this prompt: "Run Synergy lesson 11. Follow lessons mode. Read the lesson 11 brief (Handover from lesson 10, What the plan found, Decisions, The session) and only the files it lists." Open with the briefing, then coach one unit at a time, each checked first in a scratch worktree. One branch, `feat/synergy/delete-and-restore`, from `main`, and one code PR. The close-out is its own session after the merge.

All commands run from the repo root, `~/Projects/sidekick`. **Counts at the start:** integration core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11; unit synergy 190.

**Read first** (under `packages/platform/synergy/src/` unless another path is given): `repository/entities.ts`, `repository/relationships.ts` (`countReferencers`, `requireLiveEnd`, `createTombstone`, `deleteListMembers`, `completeRelationshipRemoval`, `deleteRelationship`), `repository/entity-anchor-plan.ts`, `repository/relationship-list-neighbours.ts`, `repository/cycle-check.ts`, `repository/outbox.ts`, `contracts/errors.ts`, `registration/linkable-type.ts`, `api/delete-relationship.ts`, `db/schema/entity-index.ts`, `db/schema/relationships.ts`, `db/migrations/0005_strict_restore.sql`; `packages/features/_sandbox/notes/src/server.ts` and `db/schema/notes.ts`, and the same two for tasks; `packages/foundation/core/tests/integration/catalog.test.ts`.

**Concept first:** note A references task T. Delete A, then delete T (it is free now), then restore A. Each step was correct when it ran, and the last one would leave a live reference to a deleted task. A rule that held at the delete must be checked again at the restore, under the same lock.

**Units:**

1. **Tables that can restore** (decisions 2, 3, 8, 14). Branch first: `git switch main && git pull && git switch -c feat/synergy/delete-and-restore`. A core migration creates the function. In Synergy: `deletion_batch_id` on `entity_index`, the three kinds in `db/schema/outbox.ts` and `repository/outbox.ts`, then a custom migration that binds the function to both tables (with the five columns for `relationships`) and drops `synergy_block_update_on_deleted`. In each sandbox package: the policy without its `deleted_at` term, the trigger, and `isNull(deletedAt)` in each query that wants live rows. `catalog.test.ts` expects the new model, and `restore-aware-trigger.test.ts` tests the core function, with and without extra columns.
2. **Delete an entity** (decisions 11, 12, 13). `contracts/errors.ts`: `delete_blocked` with its body schema. New `repository/entity-deletion.ts`: `deleteEntity(tx, { id, actor })` counts the referencers, then writes the index row and every live outgoing link in one batch. One `UPDATE` on `from_id` covers solos, lists and members, and it does not touch the supersede status. The provider's `DELETE` handler calls it and soft-deletes its own row; the routes in `apps/app/src/app/api/sandbox/notes/[id]/route.ts` and the tasks one export `DELETE` with `lockUser: true`.
3. **The restore decision** (Pratik writes it; decisions 5, 6, 9). `registration/linkable-type.ts` gets `readRefs`, and both sandbox packages implement it. `contracts/errors.ts`: `restore_conflict` with its body schema. New pure `repository/relationship-restore-plan.ts`: from a tombstone, its kind, its target's state, the marks and anchors that exist now and whether it would close a cycle, decide the conflict, the skip, or the values it comes back with. Unit tests beside it.
4. **Undo an unlink** (decisions 7, 9, 10, 12). New `repository/restores.ts`: `restoreRelationship` reads what the decision needs, refuses with every conflict, writes, puts a member at a free position, marks a superseded source and records the events. New `api/restore-relationship.ts` and the route `relationships/[id]/restore/route.ts`.
5. **Restore an entity** (decisions 5, 8, 10). `restoreEntity(tx, { id, actor, linkableTypes })` in `repository/restores.ts`: the index row and its batch, with no cycle check and a comment that says why (finding 5). The provider's restore handler clears its own row's `deleted_at` in the same transaction; routes `sandbox/notes/[id]/restore/route.ts` and the tasks one.
6. **Scenario tests, the PR.** Write the missing tests, correct the comments this lesson makes false (`markEntityStatus`, `requireLiveRelationship`, both sandbox schemas, `linkable-type.ts`), and open the code PR.

**Integration tests,** through the guarded routes:

- **Delete:** a referenced task is refused with `referencedBy`, and nothing is written; deleting the note that references it works, and then the task can go; an association does not block, and its source still reads the task's name with the state `deleted`; `violates` does not block and `exception-to` does ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]); a list goes with its members in one batch; a repeat is 200 with no event; another user's id is 404; a new reference into a deleted entity is 404.
- **Undo an unlink:** the same id, label, type and snapshot come back, for a link removed by `DELETE`, by `PATCH { attached: false }` and by a save that dropped its last mark (finding 1); it is mentioned when the mark is back and attached when it is not; into a deleted target, `target_deleted` for a reference and allowed for an association; a cycle is refused and names the link; `list_deleted`; a member whose position is taken (finding 4); a list brings back only the members its removal took; `locked`; a `superseded-by` marks its source superseded again.
- **Anchors:** B drops the words while the link is a tombstone; undoing the reference shows `anchor_removed`, and B's next revision is not refused; undoing the association is refused; the words changed under the anchor, and the restored link has the new words.
- **Restore an entity:** its links come back and one removed earlier does not; the counters do not move; a reference into a deleted task is refused, and works after the task is restored; an association whose words are gone stays a tombstone and the note still comes back; a superseded note comes back superseded; a mark in another note shows its link again.
- **Relink:** after a list is deleted and the source makes a new solo to the same target, a target save that swaps the old member's id in its mark for the solo's id is accepted, and the member stays a tombstone ([[D98]]).

**Verify:**

- `pnpm test:integration --output-logs=errors-only`, then `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, and CI green on the PR.
- Break it once: remove the `target_deleted` check, and see the restore tests fail. Put it back.

**Handover:** (the session fills this in)

## For the close-out

Besides the walkthrough, the notes and the handover to lesson 12, these pages become false: [[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]] (D263), [[03-system-design/non-functional/database/soft-delete-support|Soft-delete support]], [[03-system-design/non-functional/database/delete-models|Delete models]] (the sandbox tables; and no table uses "tombstones hidden" any more), [[03-system-design/non-functional/security/row-level-security|Row-level security]] (finding 2: correct the template), the overview's Delete, Restore and API sections, [[D297]], and backlog B1. The next free datum is D306.
