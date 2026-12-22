---
publish: true
id: plan.phase-3.lesson-10-save-anchors
title: "Synergy Lesson 10: Save Call, Anchors"
created: 2026-11-01
updated: 2026-12-22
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

> **Lesson 10 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief|lesson 9]]. Next: [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief|lesson 11]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** links to a passage of a note, not the whole note. Linking to a passage asks the note's provider to write an anchor mark into the note (`addAnchor`), records the passage in `entity_anchors`, and answers with an anchor receipt. Every later save of the note reports its block and anchor ids, so Synergy can refuse a save that drops a referenced passage, or mark the passage removed when the save is a new version.

**Implements:** [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]], [[03-system-design/functional-design/04-synergy/content-sequence|Content sequence]] (an anchor write moves `content_seq`, never the version or revision), the overview's Write path ("Save content" steps 2 to 4, "Every link create", the anchor receipt) ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), [[03-system-design/functional-design/04-synergy/anchors-survey|the anchors survey]].

**Learning payoff:** anchors stored in the target's own content, with a quote as the safety net; why the anchor write moves `content_seq` but not the revision (no false "edited" dot for every other referencer); passage protection that costs the size of the change, not the document; a provider callback (`addAnchor`) that Synergy calls without importing the provider; returning just enough (the receipt) to save a client a round trip.

**Coach reads first:** the anchors decision and survey, the content-sequence decision, lesson 9's save call and `extractRefs`.

## Handover from lesson 9

Lesson 9 ([[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/01-walkthrough|walkthrough]], [sidekick#97](https://github.com/mehtapratik/sidekick/pull/97)) left the repo like this:

- **The save is two calls in one transaction.** A provider calls `saveEntityContent` (the stale check, the version bump), then `saveEntityRefs(tx, { entityId, refs, newRelationships, actor, linkableTypes, enabledFeatures })` in `repository/entity-refs.ts`. `refs` is what `extractRefs` returns, parsed with `entityRefsSchema`: today `{ relationshipIds: string[] }`. This lesson adds block and anchor ids to `EntityRefs`, to `extractRefs` and to `saveEntityRefs`; the passage checks (steps 3 and 4) belong beside the mention part. Order inside it: create the declared links, refuse bad marks, make `entity_mentions` equal the marks, flip `mentioned`, tombstone what nothing holds.
- **The set comparison is the pattern to copy** for `entity_anchors`: `INSERT … SELECT … ON CONFLICT DO NOTHING` for `reported − stored`, `DELETE … NOT IN` for `stored − reported`. Drizzle writes `IN` an empty list as `false` and `NOT IN` as `true`, so no marks needs no special case. A CHECK cannot be deferred (`relationships_live_check`), so read the rows that disagree first, then write.
- **Tombstones go through one rule and one helper.** `isRelationshipUnheld(next)` in `relationship-update-plan.ts`; `removeUnheldRelationships(tx, { relationshipIds, actor })` (exported from `repository/relationships.ts`) writes the flag and the tombstone in one statement under one deletion batch id and runs `completeRelationshipRemoval` (private: a list takes its members, the last `superseded-by` marks the source active). An association into a gone anchor is a tombstone too; reuse `removeUnheldRelationships` only if it fits (it sets `mentioned = false` and says nothing of anchors), and keep one batch id per save ([[D297]]).
- **`createRelationship` takes a required `holder: 'attached' | 'mentioned'`**; `addAnchor` and any new caller must say which. `wouldCloseCycle(tx, ends, type)` walks one of two graphs ([[D295]]).
- **The note routes** are `createCreateNoteHandler(linkableTypes)` and `createSaveNoteHandler(linkableTypes)`; the app's routes pass `LINKABLE_TYPES` from the registry. `noteBodySchema` refuses a body with a non-uuid relationship mark (400). The body's block ids and the `anchor` mark are yours to add. The mark constant is `TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`; the `anchor` mark sits in the target's text and the relationship's row names it.
- **Codes:** `mention_not_allowed`, `member_not_mentionable` and `relationship_not_mentioned` (all 422). A mark on a tombstone stays in `entity_mentions` and changes nothing ([[D296]]). A declared link is a replay when its id names the same live solo ([[D298]]).
- **Dev:** migrated through Synergy `0020`. Tests: integration core 43, synergy 195, sandbox-notes 36, sandbox-tasks 11; unit synergy 146. The next free datum is D299. Every segment's Verify ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`; the cloud container needs Node 24 for pnpm.
- **Open:** B32; a `saveTask` split ([sidekick#98](https://github.com/mehtapratik/sidekick/pull/98)); direct mentions will be Tiptap nodes; `LINKABLE_TYPES` is copied into the integration test files.

## Steps

**Good to write yourself:** the passage check (step 4).

Where the decisions below differ from these steps, the decisions win.

1. **Block ids.** Every block in a sandbox note's body carries a stable `id` attribute (as Tiptap's UniqueID extension does). `extractRefs` now returns block and anchor ids too.
2. **Link columns and anchors table.** `relationships.to_anchor_id` and `to_anchor_quote` (`exact`, `prefix`, `suffix`; empty for a whole-entity target), an index on `(to_id, to_anchor_id)`, and `entity_anchors` (entity, anchor id, `removed_in_version`).
3. **`addAnchor`.** Added to `LinkableTypeServer`. The sandbox note implements it: given a passage address (block id plus quoted text), it writes an anchor mark into the note's body and bumps the note's `content_seq` and `updated_at`, never its version or revision. Later links to the same passage reuse the anchor.
4. **Passage checks on save.** Synergy compares the reported ids with `entity_anchors`: a reference into a gone anchor refuses the save with `passage_referenced` (with the quotes) unless the save is a new version, which sets `removed_in_version` instead; associations into gone anchors are tombstoned, moving only their sources' `updated_at` (actor system, with the reason).
5. **The receipt.** `POST /relationships` to a passage answers with `{ targetId, contentSeq, anchor: { id, blockId, quote } }`, and a save that creates links returns one per passage target. Links read shows `passage_removed` from `entity_anchors`.
6. **Prove it.** Integration tests: linking to a passage writes the anchor and returns the receipt, and the note's `content_seq` moves while its revision doesn't; an editor save based on the old `content_seq` gets 409 `stale_content`, and one based on the receipt's `contentSeq` succeeds; a revision save that drops a referenced anchor gets `passage_referenced`; a version save that drops it marks the link `passage_removed`; an association into a dropped passage is tombstoned and its source's revision doesn't move.

**Exit check:** step 6 green in CI.

**Unit-test candidates:** `extractRefs` with block and anchor ids.

**Out of scope:** the editor's automatic merge on 409 and word-level anchors in an editor (the shared editor, decided at Checkpoint 3a), the quote re-matcher (Markdown import and Refresh, later), the race version of this test (lesson 13).

## Decisions to settle before session 1

Pratik reviewed them on 2026-12-22 and asked for changes in 1, 4 and 11, which are in the text below. The coach does not start session 1 before Pratik confirms this version.

1. **Every row with a target can point at a passage:** a `solo`, a member of a list, and a link that a save declares (members added at Pratik's request, 2026-12-22). `toPassage` sits beside each `toId`: on the solo and member requests, on each entry of a list's `members`, and on a declared link. A list row has no target, so it has no passage, and a CHECK enforces that. All three create paths use one helper. A `superseded-by` link with `toPassage` is refused by the schema (400): an entity is replaced by an entity, not by a paragraph.
2. **A block id is an anchor id.** A whole-block passage uses the block's `id` attribute, so it writes no mark, and the target's `content_seq` does not move. Only a passage of some words writes an `anchor` mark (attribute `id`, a UUID) and moves `content_seq`. Synergy treats both the same way: an id that the content must still hold. So `extractRefs` returns one new list, `anchorIds` (block ids and anchor marks together), not two. Block ids are UUIDs, the default of Tiptap's UniqueID (`attributeName: 'id'`, `uuidv4()`); a body with another kind of id answers 400, as for relationship marks.
3. **A block without an id is accepted.** It can't be a passage target, and that is all. If the schema refused it, `toNote` (which parses the stored body with the same schema) would answer 500 for every note stored before this lesson. The editor adds the ids.
4. **The client names the passage; the provider finds it.** `toPassage: { blockId, quote?: { exact, prefix, suffix, start? } }`. No `quote` means the whole block, and the server takes the block's text as `exact`. `prefix` and `suffix` are the text around the words, and `start` is the position of the first character in the block (ProseMirror's `parentOffset`). The server tries, in order:
   1. `start`, when it is sent: the words and their surroundings must be at that position. The editor always sends it, so repeated words in a long paragraph work.
   2. The one place in the block where `prefix + exact + suffix` occurs.
   3. No place: 409 `passage_not_found`. The text changed; a new read fixes it ([[D287]]).
   4. More than one place: 422 `passage_ambiguous`. The client must send more of the surrounding text, or `start`. Only a client without an editor (a bot) can get this.

   The position alone is not enough: it is only right for the exact text the client saw, and after an edit it points at other words with no error. So it is a hint that the quote confirms, and it is never stored. The server never guesses ([[D211]]).
5. **One shared pure function finds and marks a passage:** `anchorPassage(content, passage, newAnchorId)` in `@sidekick/synergy/contracts`, beside `extractRefs`. It answers the new content and the anchor, or which of the two failures it was. It reuses an anchor that covers exactly the same words. A provider's `addAnchor` is then a thin shell: read, call, write. Without it, each content module writes the text search again, and each one gets a different answer. `addAnchor` is optional on `LinkableTypeServer`: tasks have no Tiptap body, and a passage link to a type without it answers 422 `passages_not_supported`.
6. **`entity_anchors` holds only linked passages, never every block.** The handover from lesson 9 says to copy the `entity_mentions` set comparison. That is wrong here: a save must not insert the ids it reports, or each block of each note gets a row. A row is written when the first link to the passage is made. A save reads the entity's few rows and compares them in a pure function. Columns: `user_id`, `entity_id`, `anchor_id`, `removed_in_version`, `created_at`, `updated_at`; primary key `(entity_id, anchor_id)`; hard delete, non-syncable (the anchors sync inside the content), own-rows policy, FORCE RLS. A row is never deleted by a save, because a tombstoned link still names it. `relationships (to_id, to_anchor_id)` is a composite FK to it, so a link can't name an anchor that has no row.
7. **A passage that comes back is healed.** When a save reports an anchor whose `removed_in_version` is set (the author pasted the paragraph back), Synergy clears it, and the reference stops showing "passage removed". The reference was never a tombstone, so nothing is restored. An association into the passage was a tombstone, and it stays one, as in [[D296]]: only an explicit restore (lesson 11) brings it back. This is the reason to send the current set. `removed_in_version` is the entity's version after the save. A gone anchor that no live reference protects is marked too.
8. **`passage_removed` is a third mark, and the strongest.** `RELATIONSHIP_MARKS` becomes `passage_removed`, `changed`, `edited`, with attention `urgent`. A new version that drops a passage also makes the link `changed`; "still holds" clears `changed`, but the passage is still gone, so the link must stay `urgent` in the list and in the roll-up. An association gets no mark, as today. Rejected: a separate boolean, which each reader must combine with `mark` and `attention`. The source's way out is to unlink, and nothing blocks it: a `DELETE` checks neither end ([[D281]]), and a link that only the text holds goes when its mark goes. The 3b panel offers "Unlink" beside this mark.
9. **The refusal names each link.** 409 `passage_referenced` with `passages: [{ relationshipId, fromId, anchor: { id, quote } }]`, one per live reference into a gone passage. The editor shows the list; a bot repairs its document from the quotes.
10. **The receipt is for the first answer only.** Every create, and every note save, answers `anchorReceipts`, a list with one `{ targetId, contentSeq, anchor: { id, blockId, quote } }` per passage link that it made, in order. A replay by id answers an empty list, because it wrote nothing (an `Idempotency-Key` replay sends the stored body, receipts included). **Rule for the editor lesson,** for an editor that has the target open with base N:
   - `contentSeq` is N: a whole block or a reused anchor, nothing was written. Do nothing.
   - `contentSeq` is N + 1: only the anchor was written. Add the mark and move the base to N + 1.
   - `contentSeq` is higher: another tab or device saved in between, and this editor has not seen that text. Ignore the receipt and keep base N. The next save answers 409, and the merge brings in both changes. Moving the base here tells the server "I have seen everything", and the next save overwrites the other device's text.
11. **Two new outbox kinds, about the passage and not about the anchor:** `entity.passage_removed` and `entity.passage_restored`, with the anchor id, written only when a live reference points at the passage. They say that a link someone relies on broke, or works again; a notification needs both, or it stays wrong after the paragraph comes back. There is no event for an anchor that is added or removed (Pratik, 2026-12-22): that is storage, not a fact about the product. `relationship.created` carries `toAnchorId` instead, and an association's removal is already `relationship.deleted`. The CHECK changes in the same migration as the table.
12. **No link from an entity to itself,** of any type or shape: 422 `self_relationship`. Lesson 6 left this open: a reference to itself answers `cycle`, an association is allowed, and "a passage link inside one entity may need it". It does not: a jump inside one note is navigation, not a relationship, and it puts the note in its own backlinks. It also makes a save change the body that it just wrote. To allow it later is a small change; to forbid it later needs a data cleanup.

**Not in this lesson:** a route that moves an existing link to another passage (the PRD's "re-anchor it, or point it at the whole entity"). Until then the user deletes the link and makes a new one. Goes to the backlog as B33 at close-out.

## Sessions

**Two sessions, not one and not six.** Application code only (no tests, snapshots or docs), merged diffs:

| Lesson | Lines added | Sessions | Lines per session |
| ------ | ----------- | -------- | ----------------- |
| 7      | 524         | 5        | about 105         |
| 8      | 1,557       | 6        | about 260         |
| 9      | 798         | 6        | about 133         |
| 10     | about 800 (estimate) | 2 | about 400         |

One session would hold eleven units, their tests and Pratik's questions, and each message sends all of it again. Six sessions would spend more on briefings and handovers than the lesson needs. The cut is where the code is complete on both sides: after session 1 a link can point at a passage, and nothing protects the passage yet; session 2 adds list members, protects and reads. The members unit stands alone: if session 2 grows too long, end it after that unit and run the rest as a third session.

**How to run a session:**

1. Start a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`), Opus 5.6, medium effort, with this prompt: "Run Synergy lesson 10, session N. Follow lessons mode. Read the lesson 10 brief (Handover from lesson 9, Decisions, session N, and the Handover of the earlier session) and only the files session N lists."
2. Open with the briefing, then settle the **Decide first** items, then coach one unit at a time, each checked first in a scratch worktree.
3. When **Verify** passes, Pratik commits and pushes to `feat/synergy/save-anchors`. The coach fills in the session's Handover here and ends the session.

All commands run from the repo root, `~/Projects/sidekick`. One branch, `feat/synergy/save-anchors`, from `main`; one code PR, opened at the end of session 2. The close-out (walkthrough, notes, plan ✅, Handover in lesson 11's brief, live docs, datums from D299) is its own session after the merge.

**The standard Verify:** `pnpm turbo typecheck lint test build --force --output-logs=errors-only`, then `pnpm prettier:check`. **Counts at the start:** integration core 43, synergy 195, sandbox-notes 36, sandbox-tasks 11; unit synergy 146. To see them: `pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "`.

### Session 1: Link to a passage

**Brief steps:** 1, 2, 3, 5. **Goal:** a link can point at a block, or at words in a block; the anchor is in the target's content, the row is in `entity_anchors`, and the caller gets the receipt.

**Read first** (under `packages/platform/synergy/src/` unless another path is given): `contracts/entity-refs.ts` and its test, `contracts/relationship.ts`, `contracts/errors.ts`, `registration/linkable-type.ts`, `repository/entities.ts` (`saveEntityContent`), `repository/relationships.ts` (`createRelationship`, `requireLiveEnd`), `repository/entity-refs.ts` (`createRelationshipsFromContent`), `repository/outbox.ts`, `api/create-relationship.ts`, `api/relationship-replay.ts`, `api/relationship.ts`, `db/schema/relationships.ts`, `db/schema/entity-mentions.ts`, `db/schema/outbox.ts`; `packages/features/_sandbox/notes/src/server.ts` and `contracts.ts`; `packages/features/_sandbox/notes/tests/integration/note-mentions.test.ts` (the helpers).

**Concept first:** follow one link from note A to the words "ships in May" in note B. Show B's paragraph as JSON before and after: one text node becomes three, and the middle one carries the `anchor` mark. Then show the four places that change: B's body, B's `content_seq`, a row in `entity_anchors`, and A's link with `to_anchor_id` and the quote. B's version and revision do not move, so no other referencer gets a false "edited" dot.

**Decide first:**

- **How inline nodes that are not text count in the search.** Recommended: a `hardBreak` reads as `\n`, and any other inline node reads as one U+FFFC character. A quote then never joins words that a node separates.
- **The longest quote.** Recommended: `exact` at most 2,000 characters and `prefix` and `suffix` at most 100 in a request. A longer passage is a whole block, whose text the server reads itself with no limit.

**Steps:**

1. **Passage contracts.** Branch first: `git switch main && git pull && git switch -c feat/synergy/save-anchors`. New `contracts/passage.ts`: `passageQuoteSchema`, `passageAddressSchema` (`{ blockId, quote? }`, decision 4), `relationshipAnchorSchema` (`{ id, quote }`), `anchorReceiptSchema`, with their interfaces. `contracts/entity-refs.ts`: `TIPTAP_MARK_TYPE_FOR_ANCHOR` (`'anchor'`), and `anchorIds` in `entityRefsSchema` and `extractRefs` (decision 2). `contracts/errors.ts`: `passage_not_found` (409), `passage_ambiguous` (422), `passages_not_supported` (422), `self_relationship` (422). Export from `contracts/index.ts`. Unit tests in `entity-refs.test.ts`: block ids, anchor marks, both on one block, an id once, a block with no id.
2. **`anchorPassage`.** New `contracts/anchor-passage.ts` (decisions 4 and 5) and `anchor-passage.test.ts`: a whole block changes no content; words in the middle, at the start and at the end of a text node; words across a bold and a plain node keep the bold; a repeated phrase is found by `start`, or by its prefix or suffix, and is ambiguous without them; a `start` that no longer fits falls back to the search; the same words again reuse the anchor; overlapping words get a second anchor beside the first; a list item's paragraph; no such block; no such words; the input is not changed.
3. **The table and the columns.** New `db/schema/entity-anchors.ts` (decision 6), exported from `db/schema/index.ts`. `db/schema/relationships.ts`: `to_anchor_id` (uuid) and `to_anchor_quote` (jsonb), the composite FK to `entity_anchors` with `ON DELETE CASCADE`, a CHECK that both are null or both are set, a CHECK that a row without `to_id` has no anchor, and the index `(to_id, to_anchor_id)`, which replaces `relationships_to_id_idx` (an index on `(a, b)` also serves a search on `a`). `db/schema/outbox.ts` and `repository/outbox.ts`: the two kinds, and `toAnchorId` on `relationship.created` (decision 11). Then `pnpm db:generate --filter=@sidekick/synergy -- --name=entity_anchors`. Read the `.sql`: move the FK below the table and key it needs, and add `ALTER TABLE entity_anchors FORCE ROW LEVEL SECURITY;` by hand, as `0020` does. Then `pnpm db:migrate`. Add `entity_anchors: 'hard delete'` to `packages/foundation/core/tests/integration/catalog.test.ts`, and the table to `content/docs/03-system-design/non-functional/database/delete-models.md`.
4. **`addAnchor`.** `registration/linkable-type.ts`: `addAnchor?(tx, { entityId, passage, actor })`, which answers `{ id, blockId, quote, contentSeq }`, or throws `passage_not_found` or `passage_ambiguous`. `repository/entities.ts`: `recordAnchorWrite(tx, { id, anchorId, actor })` moves `content_seq` and `updated_at` only, and records no event; exported from `server.ts`. `packages/features/_sandbox/notes/src/server.ts`: the note's `addAnchor` reads the body, calls `anchorPassage`, and, only when the content changed, writes the body and calls `recordAnchorWrite`; registered in `LINKABLE_TYPES`.
5. **`POST /relationships` with `toPassage`.** `contracts/relationship.ts`: `toPassage` on the solo request, `toAnchor` on `relationshipSchema`, and the create response with `anchorReceipts`. `repository/relationships.ts`: `createRelationship` refuses an entity linked to itself (decision 12; `addListMember` and `createRelationshipList` too), and after its other checks calls one private helper, `createTargetAnchor`, which calls the target's `addAnchor` and writes the `entity_anchors` row (`ON CONFLICT` clears `removed_in_version`). It then inserts the link with its anchor and answers `{ relationship, anchorReceipts }`. `api/relationship.ts`: `toRelationship` reads the quote through `passageQuoteSchema` ([[D278]]). `api/relationship-replay.ts`: `matchesSoloCreateFromContent` compares the passage too (the same quote, or the same block id for a whole block), with unit tests.
6. **Declared links into a passage.** `toPassage` on `createRelationshipFromContentSchema`; `createRelationshipsFromContent` passes it on; `saveEntityRefs` answers `{ anchorReceipts }`; the two note handlers add `anchorReceipts` to their response, and the note's response schema gets the field.

**Integration tests,** new `packages/features/_sandbox/notes/tests/integration/note-anchors.test.ts`, through the guarded routes: a link to words writes the mark, the row and the quote, answers the receipt, and moves B's `content_seq` but not its version, revision or `edited_at`; a link to a block writes no content; a second link to the same words reuses the anchor and moves nothing; `passage_not_found` and `passage_ambiguous`, and nothing is written; the second of two equal phrases in one block, by `start`; `passages_not_supported` with a second linkable type that has no `addAnchor`; `self_relationship` for a reference and an association; `superseded-by` with `toPassage` is 400; a repeated create is a replay with no receipt, and the same id with other words is `id_in_use`; a repeated `Idempotency-Key` answers the same receipt; a declared link into a passage answers its receipt in the save; two declared links into one note answer two receipts in order. The test of a reference to itself in `create-relationship.test.ts` now expects `self_relationship`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: core 45 (two checks for the new table), synergy unchanged, sandbox-notes grows by the new tests, sandbox-tasks 11.
- The standard Verify.

**Handover (session 1):** _empty until the session ends._

### Session 2: Protect the passage

**Brief steps:** 4, 6, the read half of 5, and list members. **Pratik writes the passage check.** **Goal:** a save can't silently drop a passage that others rely on, and each reader sees a passage that is gone.

**Read first:** session 1's Handover; `repository/entity-refs.ts`, `repository/entity-mention-plan.ts` and its test (the pattern: decide in a pure function), `repository/relationships.ts` (`removeUnheldRelationships`, `listRelationships`, `listOutgoingReferences`), `repository/actor.ts`, `contracts/relationship-marks.ts`, `api/relationship-staleness.ts` and its test, `api/relationship.ts`, `api/read-entity.ts`; `packages/features/_sandbox/notes/src/server.ts`.

**Concept first:** one table with the three questions for each stored anchor of the saved note. Is it in the reported ids? If not, does a live reference point at it? If yes, is this a new version? Fill it in for four notes: nothing dropped, an association's passage dropped, a reference's passage dropped in a revision, and the same in a version.

**Decide first:**

- **Where the check runs in `saveEntityRefs`.** Recommended: first, before the declared links. A refused save then stops early, and the check never sees an anchor that this same save adds.
- **How the save tells Synergy that it is a new version.** Recommended: a required `isNewVersion` on `SaveEntityRefsPayload`, no default (Pratik, lesson 9: nothing defaulted silently). A note create passes `false`; a note save passes `bump === 'version'`.
- **How the associations are tombstoned.** Recommended: a new `removeAssociationsIntoPassages` beside `removeUnheldRelationships`, not a flag on it. It keeps `mentioned` as it was, writes actor `system` with reason `passage_removed`, and moves only `updated_at` of each live source. Both take the save's one `deletionBatchId` ([[D297]]) from `saveEntityRefs`.

**Steps:**

1. **List members into a passage.** `toPassage` on each entry of a list's `members` and on the member request (`contracts/relationship.ts`); `createRelationshipList` and `addListMember` call `createTargetAnchor`; `matchesListCreate` and `matchesMemberCreate` compare the passage with the same rule as a solo. Two members may point at two passages of one note: each write moves its `content_seq`, so the receipts come in order. Tests in `note-anchors.test.ts`: a list with a whole-entity member and two passage members, its repeat, one more member into a passage, and a member whose passage isn't there, which writes no row of the list.
2. **The passage check.** New `repository/entity-anchor-plan.ts`, pure: from the stored anchors, the reported `anchorIds`, the live links into the gone ones (with their kind) and `isNewVersion`, decide what to refuse, which anchors to mark removed, which to heal, and which associations to tombstone. Unit tests in `entity-anchor-plan.test.ts`. New `repository/entity-anchors.ts`: reads the rows, calls the plan, throws `passage_referenced` (409, decision 9; its body schema goes in `contracts/errors.ts`, and `ApiErrorDetails` in `packages/foundation/core/src/api/error-response.ts` must allow a list, because it takes only strings, numbers and booleans today), writes `removed_in_version` and records `entity.passage_removed` and `entity.passage_restored`. `saveEntityRefs` calls it; the note handlers pass `isNewVersion`.
3. **Associations into a gone passage.** `removeAssociationsIntoPassages` in `repository/relationships.ts`, called from the same place, with one `relationship.deleted` each.
4. **Reads.** `contracts/relationship-marks.ts` and `api/relationship-staleness.ts`: `passage_removed` (decision 8), with unit tests: it wins over `changed`, it is `urgent`, and a locked target or an association shows nothing. `listRelationships` and `listOutgoingReferences` left-join `entity_anchors` on `(to_id, to_anchor_id)`, so the list and the roll-up both see it. The page still costs one query.
5. **Prove it, then the PR.** Map each case of brief step 6 to a test, write what is missing in `note-anchors.test.ts`, correct the code comments that the lesson made false (`contracts/entity-refs.ts` and `registration/linkable-type.ts` say "lesson 10"), and open the code PR.

**Integration tests,** in `note-anchors.test.ts`: an editor save on the old `content_seq` answers 409 `stale_content`, and one on the receipt's `contentSeq` with the anchor in the body succeeds; a revision that drops a referenced passage answers 409 `passage_referenced` with the quote and writes nothing; the same for a dropped block; a version that drops it succeeds, and the link shows `passage_removed` and `urgent` in the list and the roll-up; "still holds" does not clear it; a `DELETE` of that link works; the next revision is not refused again; a save that brings the passage back clears the mark; an association into a dropped passage is tombstoned by `system` with the reason, a member of an association list too (its list and the other members stay), its source's `updated_at` moves and its revision does not; an anchor that only a tombstone names does not block; one save that drops a mention and a passage uses one batch id; the outbox shows the events in order.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: record the final counts per package in the Handover.
- The standard Verify, and CI green on the PR.
- Break it once: remove the call to the passage check, and see the `passage_referenced` tests fail. Put it back.

**Handover (session 2):** _empty until the session ends._

## For the close-out

- **Docs to correct:** the overview (`addAnchor` is optional and answers more than an id; "Save content" steps 2 to 4 as built; the index list; the error table; `passage_removed` as a mark; receipts), [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]] (a block passage writes nothing; a passage can come back; `start`), and the glossary pages `passage` and `mark`.
- **For the editor lesson:** the receipt rule (decision 10); the `anchor` mark needs `inclusive: false` and `excludes: ''`; Tiptap's `code` mark excludes other marks by default, so an anchor in inline code needs `code` to allow it.
- **For lesson 11:** a restored link into a passage that is gone needs a rule (`restore_conflict`, or restore it with the `passage_removed` mark).
- **Backlog B33:** move a link to another passage.
