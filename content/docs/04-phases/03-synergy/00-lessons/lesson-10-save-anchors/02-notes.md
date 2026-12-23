---
publish: false
id: notes.phase-3.lesson-10
title: "Synergy Lesson 10 Notes: Save Call, Anchors"
created: 2026-12-23
updated: 2026-12-23
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - api
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief]]"
---

These notes record what lesson 10 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|the walkthrough]]. The lesson ran as one session and shipped as [sidekick#101](https://github.com/mehtapratik/sidekick/pull/101).

## Mental models

- **Two marks, one id, two jobs.** Link R from A to B. A's `relationship` mark says "A mentions R" and R points at all of B. B's `anchor` mark says "these words of B are R's target". Both hold only R's id, and in both cases the note that holds the mark is the note being saved.
- **An anchor is modelled like a mention, but needs no table.** A link has many mentions (both ends' text can mention it), so `entity_mentions` has a row per (entity, link). A link has at most one anchored place, always in its target, so two columns on the link are enough ([[D300]]).
- **B's save declares the link.** Two requests would leave a wrong state: the link would point at all of B until the second request, and the save that adds the anchor would move B's revision and mark the new link "edited" at once ([[D301]]).
- **A reference relies on words, an association only relates.** A reference ("I rely on these words") refuses the save or shows a mark. An association ("see also") becomes a tombstone, because a warning would give its author a chore with no benefit ([[D302]]).
- **Refuse a revision, record a new version.** A revision is a small edit and must not silently break a reference, so it is refused with a list of the broken links. A new version is a deliberate change, so it goes through and the link keeps the version that removed the anchor.
- **"Already removed" must not refuse again.** Without `!isRemoved`, one removed anchor would refuse every later revision of B.
- **A column outlives the body.** `anchored_text` is the only place the words survive once B drops them. "Anchor removed: ships in May" needs them.
- **The stored words follow the anchor.** A normal save that puts the anchor on other words of B updates `anchored_text`, so the author can move an anchor without a new feature ([[D304]]).
- **Pure decision, thin shell, again.** `decideEntityAnchorRefusal` and `decideEntityAnchorChanges` return values. `saveEntityRefs` reads the rows, calls them, throws or writes, and records the events ([[D276]]).
- **Order inside the save.** Check the protection first, so a refused save stops before it creates anything. Create the declared links before the marks are checked, so their marks name rows that exist. The error response rolls everything back ([[D268]]).
- **One batch per save.** `deletionBatchId` is made once in `saveEntityRefs` and shared by the anchored associations and the unheld mentions, so one restore brings the whole save back ([[D297]]).
- **A tombstone cannot be updated.** So a save of B can record nothing on a tombstoned link. This is the open question for lesson 11.
- **A name that shows the side.** "Anchor" is only ever in a target, so the word carries the side. "Passage" is a plain word for any text ([[D305]]).

## Pratik's questions

- *Why is an association into removed words not marked `anchor_removed`?* The marks are for references only. An association has nothing in the source that relies on the words, so the link becomes a tombstone with reason `anchor_removed`. Pratik then asked why the panel can't show it as removed: it can, from the tombstone (it keeps the text, the actor `system` and the reason). That is backlog B34.
- *Should `quote` be optional in the 409 body?* No. It is the target's words that the source relies on, and a link into words always has them. Pratik's rename to `targetedQuote` led to the wider question of naming.
- *Don't we diverge from English with "passage" meaning only the target's side?* Yes. Pratik proposed reserving "passage" for any text. The pick was "anchor" for the target's side, `anchoredText` for the words, and `createAnchoredRelationshipSchema` for the declared link ([[D305]]). The rename ran before the migration, so no stored name changed.
- *What happens with a removed version but no text?* The CHECK refuses it. A removed anchor keeps its text.
- *Should the stored text follow the anchor, so a user can move an anchor?* Yes ([[D304]]). The button for a move is editor work, for later. A move to another entity is not included: `toId` never changes.
- *Limit an anchor to one paragraph?* No. Enter inside an anchored paragraph splits it into two, so a limit would refuse a normal edit. The editor can limit the selection later.
- *Why move the source's `updated_at` when an association's words go?* The PRD asks for it, and a source has no other sign that something happened. Pratik: then the notice can come from the tombstone and the write is not needed. B34 now includes dropping the write, with its test and four docs pages.
- *Is `completeRelationshipRemoval` needed for an anchored association?* It does nothing today (never a list, never `superseded-by`). It stays, as the one place that says how a removal ends.
- *Why not `deletionBatchId` in the payload of `updateAnchoredRelationships`?* It is: its own payload extends the save's. It is not on `SaveEntityRefsPayload`, because the provider fills that one.
- *Do we need `entity_anchors`?* Not for this lesson. A restore may need it: A cites words of B, A unlinks, B drops the words, A restores. The restored reference shows no mark and its words are gone, and B's next revision is refused. Open in lesson 11's brief.
- *Rename `createRelationshipsFromContent` and its pairs.* Yes, as the last commit, with the whole sweep of lesson 9's mention names (step 7 of the walkthrough).
- *Lessons mode.* Pratik asked for shorter steps: the whole new body of a changed function to replace, no imports, no "How" section, no test reports, point-by-point only for new or critical code. The coordinator proposed the skill change. The walkthrough still has "How" notes, because it must stand alone.

## Corrections and findings

- **The brief's `passage` names and `quote` changed to `anchor` and `anchoredText`** before the migration ran, so the migration never held the old names. The step 1 commit still has them. The squash merge removes the difference.
- **`ApiErrorDetails` could not carry a list.** `anchor_referenced` needed one, so the type now allows a list of flat objects.
- **A hard break was missing from the quote.** "ships in" and "May" joined as "ships inMay", so `hardBreak` is read as a line break.
- **Lint requires `withUserLock` on `updateAnchoredRelationships`,** although only `saveEntityRefs` calls it. The first version without it failed `sidekick/require-user-lock`. It takes the same lock again in one transaction and does not wait.
- **The self check moved before the first read.** `createRelationship` refuses a link to itself before `requireLiveEnds`.
- **The old self-link test changed.** `create-relationship.test.ts` expected 409 `cycle` for a reference to itself. It now expects 422 `self_relationship`, for a reference and an association.
- **A planted bug proves the guard.** Removing the call to `updateAnchoredRelationships` fails 10 of the 59 sandbox-notes tests.
- **Dev migration.** Pratik ran `db:migrate` for `0021` in step 2. The deploy order is the migration before the new code.
- **Who typed what:** Pratik typed the production code, including `decideEntityAnchorChanges` with his own local names. The coach wrote the tests (unit and integration) at Pratik's standing request, the rename of step 2 and the sweep of step 7, and the last two commits (reads and the sweep) to keep them apart.

## Decisions

| ID | Page | Decision |
| -- | ---- | -------- |
| [[D299]] | [[03-system-design/functional-design/04-synergy/anchors-in-content\|Anchors in Content]] | A passage is chosen on its own page; one end of a link is always a whole entity |
| [[D300]] | [[03-system-design/functional-design/04-synergy/anchors-in-content\|Anchors in Content]] | An anchor is a mark that holds only the relationship's id; no table |
| [[D301]] | [[03-system-design/functional-design/04-synergy/anchors-in-content\|Anchors in Content]] | The target's save declares the link, in one transaction, under its `content_seq` |
| [[D302]] | [[03-system-design/functional-design/04-synergy/anchors-in-content\|Anchors in Content]] | A dropped anchor refuses a revision, is recorded by a new version, tombstones an association |
| [[D303]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | No entity links to itself |
| [[D304]] | [[03-system-design/functional-design/04-synergy/anchors-in-content\|Anchors in Content]] | The stored text follows the anchor |
| [[D305]] | [[03-system-design/functional-design/04-synergy/anchors-in-content\|Anchors in Content]] | "Anchor" is the term for the target's side; "passage" is a plain word |

D299 to D303 were agreed when the lesson was planned (2026-12-22); D304 and D305 during the lesson. The next free datum is D306.

## Open

- **How does a restore know whether the anchor is still there?** Re-check B's body, or an `entity_anchors` table written like `entity_mentions` with tombstones included. Decide when lesson 11 is planned (its brief has the question).
- **B33:** choose words at both ends of a link, a guided flow that needs no change to stored data.
- **B34:** show the associations a target removed, from the tombstone, and drop the `updated_at` write.
- **B32** (explain a blocked delete) in [[backlogged-unplanned]]; direct mentions will be Tiptap nodes; `LINKABLE_TYPES` is copied into the integration test files.
- **Offline sync of a save that declares an anchored link:** replayed against the authoritative server like any request ([[D272]]); decide when the offline phase starts.
