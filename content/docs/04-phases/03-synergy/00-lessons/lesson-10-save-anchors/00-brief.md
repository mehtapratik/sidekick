---
publish: true
id: plan.phase-3.lesson-10-save-anchors
title: "Synergy Lesson 10: Save Call, Anchors"
created: 2026-11-01
updated: 2026-12-23
kind: plan
version: 2.4.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
status: completed
---

> **Lesson 10 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief|lesson 9]]. Next: [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief|lesson 11]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** links to a passage of a note, not the whole note. On the target's page the author selects words and picks a source; the note's own save carries an `anchor` mark with the link's id and declares the link. Every later save reports the anchors its content still has, so Synergy can refuse a save that drops a passage a reference relies on, or mark the passage removed when the save is a new version.

**Implements:** [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]] ([[D299]] to [[D302]]), [[D303]], and the overview's Write path, "Save content" steps 2 to 4 ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]).

**Learning payoff:** an anchor stored in the target's own content, modelled like a mention; protecting data that others rely on, at the moment of the write; why one transaction beats two requests here; a "current set" that repairs a removed passage by itself; dropping a requirement that costs more than it gives.

**Coach reads first:** the anchors decision, lesson 9's save call and `extractRefs`.

## Handover from lesson 9

Lesson 9 ([[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/01-walkthrough|walkthrough]], [sidekick#97](https://github.com/mehtapratik/sidekick/pull/97)) left the repo like this:

- **The save is two calls in one transaction.** A provider calls `saveEntityContent` (the stale check, the version bump), then `saveEntityRefs(tx, { entityId, refs, newMentionedRelationships, actor, linkableTypes, enabledFeatures })` in `repository/entity-refs.ts`. `refs` is what `extractRefs` returns, parsed with `entityRefsSchema`: today `{ relationshipIds: string[] }`. This lesson adds block and anchor ids to `EntityRefs`, to `extractRefs` and to `saveEntityRefs`; the passage checks (steps 3 and 4) belong beside the mention part. Order inside it: create the declared links, refuse bad marks, make `entity_mentions` equal the marks, flip `mentioned`, tombstone what nothing holds.
- **The set comparison is the pattern to copy** for `entity_anchors`: `INSERT … SELECT … ON CONFLICT DO NOTHING` for `reported − stored`, `DELETE … NOT IN` for `stored − reported`. Drizzle writes `IN` an empty list as `false` and `NOT IN` as `true`, so no marks needs no special case. A CHECK cannot be deferred (`relationships_live_check`), so read the rows that disagree first, then write.
- **Tombstones go through one rule and one helper.** `isRelationshipUnheld(next)` in `relationship-update-plan.ts`; `removeUnheldRelationships(tx, { relationshipIds, actor })` (exported from `repository/relationships.ts`) writes the flag and the tombstone in one statement under one deletion batch id and runs `completeRelationshipRemoval` (private: a list takes its members, the last `superseded-by` marks the source active). An association into a gone anchor is a tombstone too; reuse `removeUnheldRelationships` only if it fits (it sets `mentioned = false` and says nothing of anchors), and keep one batch id per save ([[D297]]).
- **`createRelationship` takes a required `holder: 'attached' | 'mentioned'`**; `addAnchor` and any new caller must say which. `wouldCloseCycle(tx, ends, type)` walks one of two graphs ([[D295]]).
- **The note routes** are `createCreateNoteHandler(linkableTypes)` and `createSaveNoteHandler(linkableTypes)`; the app's routes pass `LINKABLE_TYPES` from the registry. `noteBodySchema` refuses a body with a non-uuid relationship mark (400). The body's block ids and the `anchor` mark are yours to add. The mark constant is `TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`; the `anchor` mark sits in the target's text and the relationship's row names it.
- **Codes:** `mention_not_allowed`, `member_not_mentionable` and `relationship_not_mentioned` (all 422). A mark on a tombstone stays in `entity_mentions` and changes nothing ([[D296]]). A declared link is a replay when its id names the same live solo ([[D298]]).
- **Dev:** migrated through Synergy `0020`. Tests: integration core 43, synergy 195, sandbox-notes 36, sandbox-tasks 11; unit synergy 146. The next free datum is D299. Every segment's Verify ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`; the cloud container needs Node 24 for pnpm.
- **Open:** B32; a `saveTask` split ([sidekick#98](https://github.com/mehtapratik/sidekick/pull/98)); direct mentions will be Tiptap nodes; `LINKABLE_TYPES` is copied into the integration test files.

The first two bullets describe an older design of this lesson (block ids, `entity_anchors`, `addAnchor`). The decisions below replace it.

## Steps

**Good to write yourself:** the passage check (step 4).

1. **The anchor mark.** `extractRefs` also reads `anchor` marks: the link each one names, and the text it covers.
2. **Two columns.** `relationships` gets the passage's quote and the version that removed it.
3. **Links into a passage.** A note's save declares links whose target is a passage of this note, a solo or a member of a list, and Synergy creates them in that transaction.
4. **The passage check on save.** A reference into a gone passage refuses the save with `anchor_referenced` unless the save is a new version, which records the removal instead. A passage that comes back is healed.
5. **Associations into a gone passage** become tombstones, moving only their sources' `updated_at` (actor `system`, with the reason).
6. **Reads, and prove it.** The list and the roll-up show `anchor_removed`. Integration tests through the note routes.

**Exit check:** step 6 green in CI.

**Unit-test candidates:** `extractRefs` with anchor marks; the passage check.

**Out of scope:** picking a passage of B from A's page (decision 1), the editor and its merge on 409 (the shared editor, decided at Checkpoint 3a), re-attaching passages after a Markdown import or a Refresh, the race version of these tests (lesson 13).

## Decisions (agreed 2026-12-22)

The first version of this plan let an author on A's page pick words in B. That made the server write into B's content, and everything hard came from it: `addAnchor`, a text search, block ids as anchors, `entity_anchors`, receipts. Pratik dropped that requirement on 2026-12-22: in the MVP one end of a link is always a whole entity. An anchor then works like a mention. Pratik agreed the decisions below on 2026-12-22. The design docs already say the same; this list adds what the code needs.

1. **A passage is chosen on its own page** ([[D299]])**.** On A's page, a mention points at the whole of B. On B's page, an anchor points back at the whole of A: the link is A to B, and B's selected words are its target. `POST /relationships` can't name a passage. A link from words in A to words in B takes two steps that already work: make the link on B's page, then mention that link in A's text (lesson 9). A guided flow for it comes later and needs no change to stored data.
2. **An anchor is modelled like a mention** ([[D300]])**.** The mark is `anchor`, with the attribute `relationshipId`, on the text that it covers. One link has one passage, so the link's id is the only id: no `anchor_id`, no block ids, no `entity_anchors` table. A whole paragraph is the mark on all its text, as for a mention. Two links to the same words are two marks on them. It is not the `relationship` mark, because a target may already carry that one for display only ([[D291]]), and display must not protect a passage.
3. **B's save declares the link, in one transaction** ([[D301]])**.** `newAnchoredRelationships` on the note's `POST` and `PUT`, default `[]`: `{ role: 'solo', id, fromId, type?, label? }`, or `{ role: 'member', id, parentId, after? }` for one more member of a list of A. Strict objects with no `toId`: the target is always the saved note. The link is `attached`, because A holds it and A's text does not mention it. `superseded-by` is refused by the schema (400). This differs from [[D292]] (a link from the target's text is a `POST`, then a save), by D292's own rule: here two requests leave a wrong state. The link would point at the whole of B until the save, and the save that adds the anchor would move B's revision and mark the new link "edited" at once.
4. **B's base `content_seq` guards the link** (Pratik, 2026-12-22). The save carries it, as every save does. If B moved on, the answer is 409 `stale_content` and neither the text nor the link is written. So there is no receipt.
5. **Two columns on `relationships`, no new table.** `anchored_text` (text; null means the whole entity) and `anchor_removed_in_version` (integer; null while the passage is there). CHECKs: a row with no `to_id` has no quote, and a row with no quote has no removed version. The server takes the quote from the marked text when it creates the link, cut at 500 characters. It must be a column: once the passage is gone, B's body no longer has the words, and "passage removed: ships in May" needs them. The context around the words (`prefix`, `suffix`) is not stored: while the mark is in the body, it can be read there when a feature needs it.
6. **Refusals.** 422 `anchor_not_allowed`: an anchor names a link that does not end at a passage of this note, or one that the caller can't see (for example, text pasted from another note). 422 `relationship_not_anchored`: a declared link has no anchor in the body. An anchor that names a tombstone stays in the body and changes nothing ([[D296]]). A repeated declaration is a replay, by the rules of [[D298]] and of a list member, and the row must have a passage.
7. **The passage check** ([[D302]])**.** For each live link into a passage of this note whose anchor is not reported: a reference refuses the save with 409 `anchor_referenced`, or, when the save is a new version, gets `anchor_removed_in_version`; an association becomes a tombstone. A row whose removed version is set, and whose anchor is reported again, is healed (set to null). An association that became a tombstone is not revived: only an explicit restore (lesson 11) does that. A row already marked removed does not refuse later saves.
8. **`anchor_removed` is a third mark, and the strongest.** `RELATIONSHIP_MARKS` becomes `anchor_removed`, `changed`, `edited`, with attention `urgent`. "Still holds" clears `changed`, but the passage is still gone, so the link stays `urgent` in the list and in the roll-up. The source's way out is to unlink, and nothing blocks it: a `DELETE` checks neither end ([[D281]]). The 3b panel offers "Unlink" beside this mark.
9. **The refusal names each link:** `anchors: [{ relationshipId, fromId, anchoredText }]`, one per live reference into a gone passage. The editor shows the list; a bot repairs its document from it.
10. **Two new outbox kinds:** `relationship.anchor_removed` and `relationship.anchor_restored`, with the link's ends. They say that a link someone relies on broke, or works again. There is no event for an anchor (Pratik, 2026-12-22): that is storage. An association's removal is already `relationship.deleted`.
11. **No link from an entity to itself** ([[D303]])**,** of any type or shape: 422 `self_relationship`. Lesson 6 left this open: a reference to itself answers `cycle` today and an association is allowed. A jump inside one note is navigation, not a relationship, and it puts the note in its own backlinks. To allow it later is a small change; to forbid it later needs a data cleanup.
12. **The stored quote follows the anchor** ([[D304]], Pratik, 2026-12-22, during the lesson)**.** When a reported anchor covers other words than the stored quote, the save updates the quote. So the author of B can move an anchor to other words of B in a normal save. This adds one output to `decideEntityAnchorChanges` and one `UPDATE` in unit 4. Moving to another entity is not included: `toId` never changes.

13. **"Anchor", not "passage", in every name** ([[D305]], Pratik, 2026-12-22, during the lesson)**.** `quote` is `anchoredText` everywhere: in `extractRefs`, in the column and in the API. In this brief "passage" and "quote" are plain words.

**What this costs, accepted for the MVP:**

- A paragraph that is deleted and typed again has lost its anchor, even in the same place. A block id would survive that. The save answers `anchor_referenced`, so nothing is lost without a warning.
- Adding an anchor is a normal save of B, so B's other referencers see the quiet `edited` dot, as they do when B gains a mention.
- Text without words (an image) can't be a passage, as it can't carry a mention.

## The session

**One session.** The application code is about 400 lines (an estimate), half of lesson 9, and most of it copies a pattern from lesson 9. If the session grows too long, stop after unit 3, where a link can point at a passage and nothing protects it yet, write the Handover, and run units 4 to 6 in a fresh session.

**How to run it:** a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`), Opus 5.6, medium effort, with this prompt: "Run Synergy lesson 10. Follow lessons mode. Read the lesson 10 brief (Handover from lesson 9, Decisions, The session) and only the files it lists." Open with the briefing, settle the **Decide first** items, then coach one unit at a time, each checked first in a scratch worktree. One branch, `feat/synergy/save-anchors`, from `main`, and one code PR. The close-out is its own session after the merge.

All commands run from the repo root, `~/Projects/sidekick`. **Counts at the start:** integration core 43, synergy 195, sandbox-notes 36, sandbox-tasks 11; unit synergy 146. To see them: `pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "`.

**Read first** (under `packages/platform/synergy/src/` unless another path is given): `contracts/entity-refs.ts` and its test, `contracts/relationship.ts`, `contracts/errors.ts`, `contracts/relationship-marks.ts`, `repository/entity-refs.ts`, `repository/entity-mention-plan.ts` and its test, `repository/relationships.ts` (`createRelationship`, `addListMember`, `removeUnheldRelationships`), `repository/outbox.ts`, `api/relationship-replay.ts`, `api/relationship-staleness.ts` and its test, `api/relationship.ts`, `db/schema/relationships.ts`, `db/schema/outbox.ts`; `packages/features/_sandbox/notes/src/server.ts` and `contracts.ts`; `packages/features/_sandbox/notes/tests/integration/note-mentions.test.ts` (the helpers).

**Concept first:** draw A and B with one link R. On A's page the `relationship` mark sits in A's text and R's target is all of B. On B's page the `anchor` mark sits in B's text and R's target is those words. Both marks hold only R's id, and in both cases the note that holds the mark is the note being saved. Then ask what a later save of B may do to those words: that is the passage check.

**Decide first:**

- **Where the passage check runs in `saveEntityRefs`.** Recommended: first, before the declared links, so a refused save stops early.
- **How the save says that it is a new version.** Recommended: a required `isNewVersion` on `SaveEntityRefsPayload`, no default (Pratik, lesson 9: nothing defaulted silently). A note create passes `false`; a note save passes `bump === 'version'`.
- **How the associations are tombstoned.** Recommended: a new `removeAnchoredAssociations` beside `removeUnheldRelationships`, not a flag on it: it keeps `mentioned` as it was, writes actor `system` with reason `anchor_removed`, and moves only `updated_at` of each live source. Both take one `deletionBatchId` from `saveEntityRefs` ([[D297]]).

**Units:**

1. **The mark and the contracts.** Branch first: `git switch main && git pull && git switch -c feat/synergy/save-anchors`. `contracts/entity-refs.ts`: `TIPTAP_MARK_TYPE_FOR_ANCHOR` (`'anchor'`); `entityRefsSchema` and `extractRefs` gain `anchors: [{ relationshipId, anchoredText }]`, one per link, with the text of all its marks in document order, a line break between blocks. `relationshipIds` stays mentions only. `contracts/relationship.ts`: `createAnchoredRelationshipSchema` (decision 3, a union on `role`), and `anchoredText` on `relationshipSchema`. `contracts/errors.ts`: `anchor_not_allowed`, `relationship_not_anchored`, `self_relationship` (422) and `anchor_referenced` (409) with its body schema. `packages/foundation/core/src/api/error-response.ts`: `ApiErrorDetails` must allow a list, because it takes only strings, numbers and booleans today. Export from `contracts/index.ts`. Unit tests: one anchor; an anchor over plain and bold text; a whole paragraph; two anchors on the same words; an anchor and a mention on the same words; a long quote is cut.
2. **The columns.** `db/schema/relationships.ts` (decision 5) and the two kinds in `db/schema/outbox.ts` and `repository/outbox.ts` (decision 10). Then `pnpm db:generate --filter=@sidekick/synergy -- --name=relationship_anchors`, read the `.sql`, and `pnpm db:migrate`. No new table, so no RLS or catalog change, and `relationships_to_id_idx` already serves the check.
3. **Links into a passage.** `repository/relationships.ts`: `createRelationship` and `addListMember` take an optional `anchoredText`; all three create paths refuse an entity linked to itself (decision 11). `repository/entity-refs.ts`: `saveEntityRefs` takes `newAnchoredRelationships`, creates each one or replays it, then refuses anchors it must refuse (decision 6, a pure `decideEntityAnchorRefusal` in a new `repository/entity-anchor-plan.ts`). `api/relationship-replay.ts`: the passage in the replay rules, with unit tests. `api/relationship.ts`: `anchoredText`. Notes: `newAnchoredRelationships` in `contracts.ts`, and both handlers pass it on. Tests in a new `packages/features/_sandbox/notes/tests/integration/note-anchors.test.ts`.
4. **The passage check** (Pratik writes it). `repository/entity-anchor-plan.ts`: a pure `decideEntityAnchorChanges` from the live links into passages of the note (with their kind), the reported anchors and `isNewVersion`: what to refuse, mark removed, heal and tombstone. Unit tests in `entity-anchor-plan.test.ts`. `saveEntityRefs` reads the rows, calls it, throws or writes, and records the events.
5. **Associations into a gone passage.** `removeAnchoredAssociations` in `repository/relationships.ts`, called by `saveEntityRefs`, with one `relationship.deleted` each.
6. **Reads, scenario tests, the PR.** `contracts/relationship-marks.ts` and `api/relationship-staleness.ts`: `anchor_removed` (decision 8), with unit tests. The list and the roll-up already read the row, so they need no new join. Write the missing tests, correct the comments that the lesson made false (`registration/linkable-type.ts` promises `addAnchor`, `contracts/entity-refs.ts` promises block ids), and open the code PR.

**Integration tests,** through the guarded note routes:

- **Create:** B's save with an anchor and its declared link creates A to B, attached, with the quote and B's new version and revision, and the link shows no mark; the same for a member of A's list; on an old base, 409 `stale_content`, and there is no link; the same save on the new base is a replay; the same id with another source is `id_in_use`; `anchor_not_allowed` for text pasted into another note, a whole-entity link and someone else's link; `relationship_not_anchored`; `superseded-by` and a body with `toId` are 400; `self_relationship` for a reference and an association; A's text can then mention the link, and it stays one link.
- **Protect:** a revision that drops a referenced passage answers 409 `anchor_referenced` with the quote and writes nothing; editing the words inside the anchor is allowed; a new version that drops it succeeds, and the link is `anchor_removed` and `urgent` in the list and the roll-up; "still holds" does not clear it; a `DELETE` of the link works, and B can then drop the words in a revision; the next revision is not refused again; a save that brings the anchor back clears the mark; an association's link becomes a tombstone by `system`, its source's `updated_at` moves and its revision does not, and a list and its other members stay; one save that drops a mention and a passage uses one batch id; the outbox shows the events in order.
- The test of a reference to itself in `create-relationship.test.ts` now expects `self_relationship`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: core 43, sandbox-tasks 11 and synergy 195 unchanged; sandbox-notes grows by the new tests.
- `pnpm turbo typecheck lint test build --force --output-logs=errors-only`, then `pnpm prettier:check`, and CI green on the PR.
- Break it once: remove the call to the passage check, and see the `anchor_referenced` tests fail. Put it back.

**Handover:** the lesson shipped as [sidekick#101](https://github.com/mehtapratik/sidekick/pull/101); [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|the walkthrough]] and [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/02-notes|the notes]] hold the final code and the questions. Lesson 11's brief has the handover for the next lesson. Notes from the session:

- **`EntityRefs` is `{ mentions: [{ relationshipId }], anchors: [{ relationshipId, anchoredText }] }`** (Pratik's proposal, unit 1): `relationshipIds` was unclear beside `anchors`.
- A hard break inside a paragraph is a line break in the quote. The quote is cut by code point.
- `anchoredText` on `relationshipSchema` moves from unit 1 to unit 3, where the row can fill it.
- Q: why is an association into a gone passage not marked `anchor_removed`? A: the marks are for references only; nothing in the source relies on an association.
- `ANCHORED_TEXT_MAX_LENGTH` is 500. The commit of unit 1 still has the old names; the commit of unit 2 renames them.
- Unit 3 ran as three steps: the create functions, the two pure decisions (`matchesAnchoredCreate`, `decideEntityAnchorRefusal`), then `saveEntityRefs` with the note routes.
- **The last commit before the PR is a rename** (Pratik's proposal, 2026-12-23): "from content" no longer tells the two kinds of declared link apart, because an anchored link is in the content too. `createRelationshipsFromContent` becomes `createMentionedRelationships`, `CreateRelationshipFromContent` becomes `CreateMentionedRelationship` (with its schema), `matchesSoloCreateFromContent` becomes `matchesMentionedCreate`, and `newRelationships`, on the note's requests and on `SaveEntityRefsPayload`, becomes `newMentionedRelationships`.
- **The same commit sweeps the lesson 9 names** (Pratik, 2026-12-23), so that each mention name has an anchor name of the same form: `decideEntityMentionFlags` and `decideAnchorChanges` become `decideEntityMentionChanges` and `decideEntityAnchorChanges`, and `EntityMentionFlagPlan` becomes `EntityMentionPlan`, beside `EntityAnchorPlan`. The sweep covers the tests, the comments and the live docs too. The error codes already pair and stay.
- `decideEntityAnchorChanges` names its lists `anchorRemovedIds`, `anchorRestoredIds` and `tombstoneIds`: in this package, "remove a relationship" means a tombstone.
- `deletionBatchId` is on `UpdateAnchoredRelationshipsPayload`, not a third argument (Pratik): every function takes `(tx, payload)`. It is not on `SaveEntityRefsPayload`, because the provider fills that one.
- Units 4 and 5 are one commit. Final counts: unit synergy 190; integration core 43, sandbox-tasks 11, sandbox-notes 59, synergy 199.
- Q: why does removing an association move its source's `updated_at`? A: the source's author did nothing, and an association has no marks, so the date is the one sign on the source. Today only the response and its ETag show it.
- Q: is `completeRelationshipRemoval` needed for an anchored association? A: it does nothing today (never a list, never `superseded-by`). It stays, because it is the one place that says how a removal ends.
- Q: can the reader see that an association's words were removed? A: yes, from the tombstone, which keeps the text and the reason: backlog B34.
- Q: do we need an `entity_anchors` table? A: not for this lesson, because one link has at most one anchored place, so columns are enough. A restore may need it: see the open question in lesson 11's brief.
- Q: limit an anchor to one paragraph? A: no. Enter inside an anchor splits it into two paragraphs, so the limit would refuse a normal edit.

## For the close-out

The design docs, the PRD, the glossary, the datums (D299 to D303), backlog B33 and the briefs of lessons 11 and 13 were updated with this plan. The close-out session:

- checks those pages against the merged code, and corrects what the lesson changed;
- moves the overview's "Built so far" paragraph on, with the names of the new functions;
- writes the walkthrough and the notes, marks the lesson ✅ in the plan, and writes lesson 11's Handover.

The next free datum is D306.
