---
publish: true
id: plan.phase-3.lesson-11-delete-and-restore
title: "Synergy Lesson 11: Delete and Restore"
created: 2026-11-01
updated: 2026-12-23
kind: plan
version: 1.4.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - database
status: planned
---

> **Lesson 11 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief|lesson 10]]. Next: [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** deleting an entity, with the rule that keeps links true: a delete is refused while a live reference points at the entity. A delete that goes through tombstones the entity and its outgoing links as one batch. Restore and undo of an unlink bring back exactly what was removed, but only after re-running the delete block and the cycle check, because the graph may have changed since.

**Implements:** the overview's Write path ("Delete", "Restore and undo") and Tombstones ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), [[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]], [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (only references block a delete).

**Learning payoff:** a delete as a guarded state change, not a row removal; grouping tombstones with a batch id; why a restore must re-check rules that held when the row was deleted (time-of-check versus time-of-use); naming every conflicting edge in an error so a client can explain it; erasure as the override.

**Coach reads first:** the overview sections above, lesson 3's restore-aware trigger and tests, lesson 6's cycle check, lesson 8's supersede (a replacement can't be deleted while an old entry points at it).

## Notes from lesson 3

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

**Good to write yourself:** the restore re-check (step 3).

1. **Delete.** The provider's delete route (sandbox notes and tasks) soft-deletes its row and calls Synergy in the same transaction. Synergy refuses with `delete_blocked` (naming the referencing links) while a live reference points at the entity; otherwise it sets `deleted_at` on the index row and tombstones the outgoing links under one `deletion_batch_id`. Associations never block.
2. **Restore an entity.** The provider's restore route and Synergy bring back the index row and exactly that batch of links.
3. **Re-check.** Before any restore or undo (`POST /links/:id/restore`), under the user lock: a restored reference into a deleted entity, or one that would close a cycle, is refused with `restore_conflict`, naming each edge.
   Relink is not a restore ([[D98]], overview "Relink"): it is a target save whose mark swaps a tombstone's id for a live link's id, so it needs nothing new on the server after lesson 9. Prove it in step 5.
4. **Erasure.** Permanent erasure overrides the delete block and leaves referencers a "permanently removed" placeholder (spec story 48). Emits entity erased.
5. **Prove it.** Integration tests: deleting a referenced task is refused, and deleting the note that references it is allowed; the deleted target still shows its name and the `deleted` state on the note's links read; restoring the note brings back its links; a restore that would close a cycle (because a new reference was added meanwhile) is refused and names the edge; undoing an unlink brings back the same relationship id, and undoing one into a now-deleted target is refused; erasing a referenced task leaves the note's link a placeholder; a task that only a `violates` link points at can be deleted, and one with an `exception-to` link pointing at it can't ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]); outbox events for each step; relink: after a list is deleted and the source makes a new solo to the same target, a target save that swaps the old member's id in its mark for the solo's id is accepted, and the member stays a tombstone.

**Exit check:** step 5 green in CI. Proves the exit criterion "deleting a referenced target is blocked", and with lesson 6, "reference cycles are rejected".

**Out of scope:** a Trash UI, the race version of these tests (lesson 13).
