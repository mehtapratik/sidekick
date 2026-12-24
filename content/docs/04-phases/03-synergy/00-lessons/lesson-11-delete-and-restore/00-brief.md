---
publish: true
id: plan.phase-3.lesson-11-delete-and-restore
title: "Synergy Lesson 11: Delete and Restore"
created: 2026-11-01
updated: 2026-12-24
kind: plan
version: 2.4.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - database
status: planned
---

> **Lesson 11 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief|lesson 10]]. Next: [[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief|lesson 12]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** deleting an entity, with the rule that keeps links true: a delete is refused while a live typed reference points at the entity. A delete that goes through tombstones the entity and its outgoing links as one batch. Restore of an entity and undo of an unlink bring back what was removed, after re-checking the rules, because the graph may have changed since; what can't come back is reported.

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

The first version of this plan had an erasure step. Decision 1 moves it out.

**Good to write yourself:** the restore decision (unit 3).

1. **Tables that can restore.** The sandbox tables keep visible tombstones, and one shared trigger allows a restore.
2. **Delete an entity.** `DELETE` on the provider's route. Refused with `delete_blocked` while a live typed reference points at the entity; otherwise the entity and its outgoing links become tombstones in one batch.
3. **The restore decision.** A pure function: which links come back, with which values, and why the others can't.
4. **Undo an unlink.** `POST /api/synergy/relationships/:id/restore`.
5. **Restore an entity.** `POST` on the provider's `/:id/restore` route, with the links its delete removed.
6. **Prove it.** Scenario tests through the guarded routes.

**Exit check:** step 6 green in CI. Proves the exit criterion "deleting a referenced target is blocked", and with lesson 6, "reference cycles are rejected".

**Out of scope:** a Trash screen, a list of removed links (B34, B35), the list of referencers behind a blocked delete (B30, B32), the editor's undo, the race version of these tests (lesson 13), and erasure (B1).

## What the plan found in the merged code

Checked on 2026-12-23. The first three ran against the repo's migrations on a throwaway PostgreSQL 16; the fourth ran the repo's version of `fractional-indexing`. The fifth and sixth come from reading the code. The review of the plan (2026-12-24) added the seventh to ninth.

1. **A link that lost its last holder can't be restored today.** A save that drops the last mark, and `PATCH { attached: false }`, write a tombstone with `attached` and `mentioned` both false. Clearing `deleted_at` alone fails `relationships_live_check`. Setting a holder in the same update fails the strict restore trigger ([[D263]]).
2. **The app can't soft-delete a sandbox note today.** The policy hides rows with a `deleted_at`. PostgreSQL also applies that rule to the new version of the row when the `UPDATE` reads the table, so the soft delete itself answers "new row violates row-level security policy". [[03-system-design/non-functional/security/row-level-security|Row-level security]] says that this update works. That is wrong for every table in the "tombstones hidden" model.
3. **`markEntityStatus` can't move a tombstone,** although its comment says it does: the trigger refuses the update.
4. **A member's old position can be taken.** In a list `a0, a1, a2`, delete the middle member and add one after the first: the new member gets `a1`. Restoring the old member then breaks the unique index on `(parent_id, position)`.
5. **Restoring an entity can't close a cycle under today's rules, but it can after decision 11.** A cycle through A needs a live reference into A. None exists when A is deleted (the delete block), and none can be made while A is deleted (`requireLiveEnd` answers `not_found`). Only the undo of one link can close a cycle: unlink A to B, link B to A, then undo. Decision 11 changes this: an `untyped` link stays live into a deleted entity. A mentions E, and E cites B. Delete E, let B cite A, restore E: E, B, A, E is a cycle. So the restore of an entity runs the check for each reference.
6. **Erasing one entity would block saves of the notes that mention it.** Erasing the index row removes its links by cascade. A mark in another note then names a link that does not exist, and that note's next save answers 422 `mention_not_allowed`.
7. **No list member can be restored.** `parent_role` is a stored generated column. It is null in `NEW` in a `BEFORE` trigger, so the trigger sees a change and refuses, whatever extra columns the table names. The fix is in unit 1.
8. **A save answers 404 when a declared link's other end was deleted in another tab.** The whole save rolls back, and every later autosave fails the same way. A delete makes this possible for the first time.
9. **An attention level for a deleted target never goes away.** `decideRelationshipStaleness` answers `urgent` for it, and "Still holds" can't clear it. That is right for a citation and wrong for a plain mention.

## Decisions

Pratik agreed all 14 on 2026-12-23, and the corrections of the review on 2026-12-24. The datum in brackets is where each one lives.

1. **Erasure moves to backlog B1** ([[D311]]). A **delete** sets `deleted_at` and can be restored; this lesson builds it. An **erase** removes the row for good. No route, screen or user needs it now, B1 already holds the erasure job, and finding 6 shows that it needs its own design: what stays behind so that a mark can say "permanently removed". The first brief's step 4 and spec story 48 ([[D120]]) go there with that finding. Erasure is a prerequisite for the commercial launch (Pratik, 2026-12-23).
2. **What a restore may change** ([[D312]]) (amends [[D263]]). What a person wrote or chose stays: the ends, the type, the label, the snapshot and the pin (`attached`), which a restore may switch on but never off. What the server derives is worked out again, because it can be out of date: `mentioned`, `position`, `anchored_text`, `anchor_removed_in_version`. The trigger lists these five columns for `relationships` only. The alternative, "restore exactly, then update", fails on finding 1.
3. **One restore function in core.** ([[D313]]) Core gets `block_update_on_deleted_except_restore()`; a table names its extra columns when it binds the trigger. The function ignores generated columns (finding 7). `entity_index`, `relationships`, `sandbox_notes` and `sandbox_tasks` bind it, and Synergy's own function is dropped. [[03-system-design/non-functional/database/soft-delete-support|Soft-delete support]] planned this move for the second package that needs restores. The sandbox tables move to "tombstones visible", so their queries must ask for live rows.
4. **No table for mentions or anchors** ([[D314]]). The content's marks are the source of truth on both sides, and the relationship keeps what Synergy needs between saves (`mentioned`; `anchored_text`, `anchor_removed_in_version`). A restore reads the marks from the stored content: `LinkableTypeServer` gets `readRefs(tx, entityId)`, which returns what `extractRefs` finds. It is called for the source (does it mention the link?) and for the target of an anchored link (are the words still there, and what are they now?). A note reads its body; a task has no text and returns empty sets. **`entity_mentions` is dropped:** every save writes it and no application code reads it. An `entity_anchors` table would add two statements to every autosave to serve a rare restore. The cost: "which entities mention this link?" would need a read of the content; no planned feature asks it, and the table can be rebuilt from the content.
5. **An anchor that is gone** ([[D318]]). A reference comes back with the mark `anchor_removed`; `anchor_removed_in_version` keeps the version it had, or takes the target's version now. An association does not come back, because a live one would have been removed by the save that dropped the words ([[D302]]).
6. **Which holder a restored link has** ([[D316]]). `mentioned` is true when the source's content has the mark now. `attached` stays as it was. If the link has no mark, the restore sets `attached`, because a live link needs a holder and the user asked for this one. So after an undo in the text, an editor saves first and restores second; in the other order the link becomes attached. The app shows no "link removed" message with an undo: notifications are for what the user can't see or did not expect (Pratik, 2026-12-23). The case comes from the list of removed links (B34) and from the API.
7. **What one restore brings back** ([[D315]]). Restoring an entity brings back the links that its delete removed, with no choice for the user. Undoing one unlink brings back that link; a list brings back the members its own removal took; a member comes back into a live list only ([[D290]]). A save that removed two links is undone with two calls. This narrows the last sentence of [[D297]]: restoring a whole batch because of one id would bring back links that the user did not ask for.
8. **An entity remembers its batch.** ([[D315]]) `entity_index` gets `deletion_batch_id`. A restore brings back only the links with that batch, so a link that was unlinked before the delete stays unlinked. The entity gets the id at its first delete and keeps it through every restore and later delete. With a new id for each delete, a link left behind would be lost at the second one: A comes back without its link to T, A is deleted again, T is restored, A is restored, and nothing remembers the link.
9. **Restore what can come back, and report the rest** ([[D306]]) (Pratik's proposal; amends [[D207]]). Restoring an entity is never refused because of its links. A link that can't come back stays a tombstone, and the answer lists it: `notRestored: [{ relationshipId, toId, reason }]`. The UI tells the user, for example "Your link to T could not be restored". Once the cause is gone, undoing that link brings it back with its id. A list row has no target, so it always comes back with its source, also when it is empty; its members follow the rule one by one. So every entry of `notRestored` has a `toId`. Undoing a list answers 200 with `notRestored`, like an entity; 206 and 207 are for other cases (a range request, a batch of separate operations). 409 `restore_conflict`, with `conflicts: [{ relationshipId, reason }]`, remains for undoing one link that can't come back. [[D306]] has the reasons and their order: `source_deleted`, `list_deleted`, `locked`, `target_deleted`, `anchor_removed`, `cycle`, `confirmation_required`. A deprecated relationship type is no reason. `list_deleted` is a reason, not a code of its own as lesson 3's note suggested, so a client handles one body. A member whose old position is taken goes right after the member that has it.
10. **Entitlements.** ([[D307]]) Undoing one link needs both ends unlocked (`locked`, [[D281]]). Restoring an entity does not check its targets: its links were there before, and a link into a disabled module comes back, shown as locked ([[D121]]). When such a link can't come back for another reason that is about its target, the reason says `locked`, as a read does. [[D281]] now holds the whole rule set.
11. **`delete_blocked` carries `referencedBy`, a count,** ([[D308]]) as `confirmation_required` does and as [[D117]] asks. The first brief said "naming the referencing links"; `GET /entities/:id/relationships?direction=in` lists them, and stays as it is; B30 and B32 cover the screen. Only live typed references into the entity count. Associations and `untyped` links into it, and its own outgoing links, never block. An `untyped` link into a deleted entity stays live, shows the state `deleted` and gets no mark and no attention level ([[D319]], finding 9). `confirmation_required` still counts `untyped` links. The owner of a referenced entity deprecates or supersedes it, or the sources unlink first.
12. **Status and supersede.** ([[D317]]) A delete and a restore keep the entity's status, so a deprecated entity comes back deprecated. One exception, from [[D289]]: a superseded entity left with no live `superseded-by` becomes active. A restored `superseded-by` never supersedes an entity that is not superseded now without the confirmation of [[D288]]: v1 was superseded when 3 notes cited it, the link was removed, and 15 notes cite it now. The undo answers 409 `confirmation_required` with the current count until the request sends `confirm: true`. The restore of the entity leaves the link out with the reason `confirmation_required`; this happens only on a repeated restore, or after a second delete, when the entity came back active the first time.
13. **Repeats.** ([[D309]], from [[D272]]) A repeated delete answers 200, writes nothing and records nothing. A repeated restore of an entity runs the decision again for the links of its batch that are not back: it brings back what can come back now and lists the rest with the reasons of now. Example: A came back without its link to T, T is restored, and a second restore of A brings the link. Neither moves `version`, `revision` or `content_seq` ([[D119]]).
14. **Three outbox kinds:** ([[D310]]) `entity.deleted`, `entity.restored`, `relationship.restored`, plus one `relationship.deleted` for each link that goes with its entity. `entity.restored` carries `notRestored`, which a later screen needs (B35).
15. **A save names the links it can't create** ([[D320]], added by the review). 409 `save_conflict` with `conflicts: [{ relationshipId, reason }]`, for `newMentionedRelationships` and `newAnchoredRelationships`. It replaces today's 404 and 403 `locked` for those links. An unknown id or another user's stays 404.

## The session

**Two sessions, one branch, one code PR.** Session 1 builds units 1 and 2: the tables, the delete, and the save that names the links it can't create. Session 2 builds units 3 to 6: everything that restores, then the scenario tests and the PR. The application code is about 800 lines with comments (an estimate). Lesson 10 added about 950 lines outside its tests in one session, so the size alone fits one session. The review of the plan made the restore rules and the test list longer, and unit 3 is the part that Pratik writes, so it starts with a fresh context. Session 1 ends with its own integration tests green, the work committed and pushed, and the Handover below filled in.

**How to run it:** each time a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`), Opus 5.6, medium effort, with this prompt: "Run Synergy lesson 11, session 1 (units 1 and 2). Follow lessons mode. Read the lesson 11 brief (Handover from lesson 10, What the plan found, Decisions, The session) and only the files it lists." For session 2, the prompt says "session 2 (units 3 to 6)" and adds the Handover from session 1 to the list. Open with the briefing, then coach one unit at a time, each checked first in a scratch worktree. One branch, `feat/synergy/delete-and-restore`, from `main`, and one code PR. The close-out is its own session after the merge.

All commands run from the repo root, `~/Projects/sidekick`. **Counts at the start:** integration core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11; unit synergy 190.

**Read first** (under `packages/platform/synergy/src/` unless another path is given): `repository/entities.ts`, `repository/relationships.ts` (`countReferencers`, `requireLiveEnd`, `createTombstone`, `deleteListMembers`, `completeRelationshipRemoval`, `deleteRelationship`), `repository/entity-anchor-plan.ts`, `repository/relationship-list-neighbours.ts`, `repository/cycle-check.ts`, `repository/outbox.ts`, `contracts/errors.ts`, `registration/linkable-type.ts`, `api/delete-relationship.ts`, `api/relationship-staleness.ts`, `db/schema/entity-index.ts`, `db/schema/relationships.ts`, `db/migrations/0005_strict_restore.sql`; `packages/features/_sandbox/notes/src/server.ts` and `db/schema/notes.ts`, and the same two for tasks; `packages/foundation/core/tests/integration/catalog.test.ts`.

**Concept first:** note A cites task T (a typed reference). Delete A, then delete T (it is free now), then restore A. Each step was correct when it ran, and a plain restore would leave a live reference to a deleted task. So A comes back, its link does not, and the answer says so. A rule that held at the delete must be checked again at the restore, under the same lock.

**Units:**

1. **Tables that can restore** (decisions 2, 3, 8, 14). Branch first: `git switch main && git pull && git switch -c feat/synergy/delete-and-restore`. A core migration creates the function below (tested on PostgreSQL 16 on 2026-12-24, with a generated column and with no extra columns).

   ```sql
   -- A restore may change deleted_at, the provenance columns and the columns the
   -- table names when it binds the trigger. Generated columns are left out: they
   -- are null in NEW in a BEFORE trigger. A live row returns before the catalog
   -- read, so a normal save does not pay for it.
   CREATE FUNCTION block_update_on_deleted_except_restore()
   RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     ignored text[];
   BEGIN
     IF OLD.deleted_at IS NULL THEN
       RETURN NEW;
     END IF;

     IF NEW.deleted_at IS NOT NULL THEN
       RAISE EXCEPTION 'Cannot update a soft-deleted row in % (id: %). Restore it first.',
         TG_TABLE_NAME, OLD.id;
     END IF;

     ignored := ARRAY['deleted_at', 'updated_at', 'actor_kind', 'actor_id', 'reason']
       || TG_ARGV
       || ARRAY(
         SELECT attname::text FROM pg_attribute
         WHERE attrelid = TG_RELID AND attnum > 0
           AND NOT attisdropped AND attgenerated <> ''
       );

     IF to_jsonb(NEW) - ignored IS DISTINCT FROM to_jsonb(OLD) - ignored THEN
       RAISE EXCEPTION 'A restore in % (id: %) may change only deleted_at, the provenance columns and %.',
         TG_TABLE_NAME, OLD.id, TG_ARGV;
     END IF;

     RETURN NEW;
   END;
   $$;
   ```

   In Synergy: `deletion_batch_id` on `entity_index`, the three kinds in `db/schema/outbox.ts` and `repository/outbox.ts`, then a custom migration that binds the function to both tables (with the five columns for `relationships`) and drops `synergy_block_update_on_deleted`. In each sandbox package: the policy without its `deleted_at` term, the trigger, and `isNull(deletedAt)` in each query that wants live rows. `catalog.test.ts` checks today only that the old core trigger is absent; it must check that the new function is bound, with the expected extra columns. `restore-aware-trigger.test.ts` tests the core function with and without extra columns, and its probe table gets a generated column.
2. **Delete an entity** (decisions 8, 11, 12, 13, 15). `contracts/errors.ts`: `delete_blocked` and `save_conflict` with their body schemas. New `repository/entity-deletion.ts`: `deleteEntity(tx, { id, provider, type, actor })` counts the typed referencers, then writes the index row and every live outgoing link in one batch, with the reason `entity_deleted` on the links. An entity of another provider or type is `not_found`, so a notes route can't delete a task. The batch is the entity's `deletion_batch_id`, made at its first delete. An entity that is already deleted returns before any `UPDATE`, because the trigger refuses a second one. `countReferencers` keeps its count for the confirmation; the delete needs its own filter without `untyped`. One `UPDATE` on `from_id` covers solos, lists and members, and it does not touch the supersede status. The provider's `DELETE` handler calls it and soft-deletes its own row; the routes in `apps/app/src/app/api/sandbox/notes/[id]/route.ts` and the tasks one export `DELETE` with `lockUser: true`. In `api/relationship-staleness.ts`, an `untyped` link into a deleted target gets no mark and no attention. In `repository/entity-refs.ts`, a save collects the declared links it can't create and refuses them together.
3. **The restore decision** (Pratik writes it; decisions 4, 5, 6, 9). `registration/linkable-type.ts` gets `readRefs`, and both sandbox packages implement it. Drop `entity_mentions`: its schema file, a migration, the insert and the delete in `saveEntityRefs`, its line in `catalog.test.ts`, and the helper in `note-mentions.test.ts`, which then checks `mentioned` and the note's body. `contracts/errors.ts`: `restore_conflict` with its body schema. On `LinkableTypeServer`, say that a provider's table must keep its tombstones visible, because `readRefs` and the restore read a deleted row. New pure `repository/relationship-restore-plan.ts`: from a tombstone, its kind, its target's state, the marks and anchors that exist now and whether it would close a cycle, decide the reason it can't come back, or the values it comes back with. Unit tests beside it.
4. **Undo an unlink** (decisions 6, 7, 9, 10, 12). New `repository/restores.ts`: `restoreRelationship` reads what the decision needs, refuses when nothing can come back, writes, puts a member at a free position, marks a superseded source (after the confirmation) and records the events. New `api/restore-relationship.ts`, with an optional `confirm` in the body, and the route `relationships/[id]/restore/route.ts` with `lockUser: true`.
5. **Restore an entity** (decisions 5, 8, 9, 10, 12, 13). `restoreEntity(tx, { id, provider, type, actor, linkableTypes, enabledFeatures })` in `repository/restores.ts`: the index row and its batch, list rows before their members, with the cycle check for each reference (finding 5). `enabledFeatures` only chooses the reason `locked`. It returns the links that did not come back. A superseded entity with no live `superseded-by` becomes active in a second `UPDATE`, because the trigger refuses one that restores and changes the status. A live entity runs the same path for the rest of its batch (decision 13). The provider's restore handler clears its own row's `deleted_at` in the same transaction; routes `sandbox/notes/[id]/restore/route.ts` and the tasks one, with `lockUser: true`.
6. **Scenario tests, the PR.** Write the missing tests, correct the comments this lesson makes false (`markEntityStatus`, `requireLiveRelationship`, both sandbox schemas, `linkable-type.ts`), and open the code PR.

**Integration tests,** through the guarded routes:

- **Delete:** a task that a typed reference points at is refused with `referencedBy`, and nothing is written; an `untyped` mention does not block and is not counted, and its source shows the task as `deleted` with no attention, also in `rollUp`; the supersede confirmation still counts `untyped` links; deleting the note that references it works, and then the task can go; an association does not block, and its source still reads the task's name with the state `deleted`; `violates` does not block and `exception-to` does ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]); a list goes with its members in one batch; a repeat is 200 with no event; the id of a task sent to the notes route is 404, and the task stays live; another user's id is 404; a `POST` of a new link into a deleted entity is 404.
- **Save after a delete:** a note declares two new links, one to a deleted task and one to a live task: 409 `save_conflict` names the first only, and nothing is written; the same for an anchored link whose source is deleted, and `locked` for a target in a disabled module; an unknown id is 404.
- **Undo an unlink:** the same id, label, type and snapshot come back, for a link removed by `DELETE`, by `PATCH { attached: false }` and by a save that dropped its last mark (finding 1); it is mentioned when the mark is back and attached when it is not; the text saved first and the undo second gives mentioned only, and the other order gives attached; a link that was pinned and mentioned is both again; into a deleted target, `target_deleted` for a typed reference, and allowed for an association and an `untyped` link; a cycle is refused and names the link; `list_deleted`; a member whose position is taken (finding 4); a list brings back only the members its removal took, and answers 200 with the member it left out; `locked`; a removed `superseded-by` asks for the confirmation with the current count, and with `confirm: true` marks its source superseded again.
- **Anchors:** B drops the words while the link is a tombstone; undoing the reference shows `anchor_removed`, and B's next revision is not refused; undoing the association is refused; the words changed under the anchor, and the restored link has the new words.
- **Restore an entity:** its links come back and one removed earlier does not; the counters do not move; a reference into a deleted task stays a tombstone and is in `notRestored`, the note still comes back, and undoing that link works after the task is restored; the same for an association whose words are gone; a list comes back with its members, and without the one whose target is deleted; an empty list comes back; a deprecated note comes back deprecated; a superseded note comes back superseded, or active when its replacement is deleted; a repeat after the task is restored brings the link, and a `superseded-by` left behind is listed with `confirmation_required`; the same link is found after a second delete and restore of the note; a link into a disabled module comes back locked, and one whose target is also deleted has the reason `locked`; a cycle through an `untyped` link is found (finding 5); `entity.restored` carries `notRestored`; a mark in another note shows its link again.
- **Relink:** after a list is deleted and the source makes a new solo to the same target, a target save that swaps the old member's id in its mark for the solo's id is accepted, and the member stays a tombstone ([[D98]]).

**Verify:**

- `pnpm test:integration --output-logs=errors-only`, then `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, and CI green on the PR.
- Break it once: remove the `target_deleted` rule, and see the restore tests fail. Put it back.

**Handover from session 1:** (session 1 fills this in)

**Handover from session 2:** (session 2 fills this in, for the close-out)

## For the close-out

The decisions are already recorded as D306 to D320. Besides the walkthrough, the notes and the handover to lesson 12, these pages still describe the code before this lesson:

- [[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]] and [[03-system-design/non-functional/database/soft-delete-support|Soft-delete support]]: the trigger's name, where it lives, and its extra columns.
- [[03-system-design/non-functional/database/delete-models|Delete models]]: the sandbox tables become "tombstones visible", `entity_mentions` goes, and no table uses "tombstones hidden" any more. The same in [[03-system-design/non-functional/security/row-level-security|Row-level security]].
- The overview: `readRefs` in Type registration, `entity_mentions` in Tables, Tombstones, Indexes and Save content, `deletion_batch_id` on `entity_index`, the event kinds, and the new routes and codes in API. Two notes for the 3b screens go there too: an editor's undo saves the text first and restores the link second, and the delete dialog must not say "permanently" while B1 is open.
- `entity_mentions` in [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (its Rules) and [[03-system-design/non-functional/offline-ready|Offline ready]].

The next free datum is D321.
