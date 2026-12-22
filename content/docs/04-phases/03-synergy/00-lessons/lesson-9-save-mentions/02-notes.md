---
publish: false
id: notes.phase-3.lesson-9
title: "Synergy Lesson 9 Notes: Save Call, Mentions"
created: 2026-12-22
updated: 2026-12-22
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - api
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief]]"
---

These notes record what lesson 9 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/01-walkthrough|the walkthrough]]. The lesson ran as six segments, each in a fresh session, and shipped as [sidekick#97](https://github.com/mehtapratik/sidekick/pull/97).

## Mental models

- **Send the current set, not the changes.** A save reports every relationship id its body mentions. Synergy computes the difference itself, once. Send the same set twice and both differences are empty, so the second save writes nothing; lose a save and the next one repairs it. A list of changes has neither property.
- **Three sets, two differences.** `reported` (the body's marks), `stored` (the entity's `entity_mentions`), `own` (its live solo and list rows). Insert `reported − stored`, delete `stored − reported`, and set each own row's `mentioned` to "its id is in `reported`".
- **A mark is formatting on text, not a node.** It sits on each text node it covers, so it has no start or end tag and one word can carry `relationship` and `bold` together. The mark names the relationship; the relationship's row names the anchor (lesson 10).
- **Two holders, not three mentions.** A link lives while the source attaches it (`attached`) or its content mentions it (`mentioned`). Attaching is not a kind of mention. Both flags describe the source, and only a save writes `mentioned` ([[D291]]).
- **A target's mark is a view.** It goes in `entity_mentions` for display, and never sets a flag on the row.
- **The tombstone rule has two parts.** The row ends with neither holder, and this write changed a holder. The first part is one pure function shared by every write; the second belongs to each write ([[D297]]).
- **A CHECK is not deferrable.** `relationships_live_check` runs for each row inside the statement, so "clear `mentioned`, then tombstone" in one `UPDATE` fails. The save reads the rows that disagree first, then writes flips and tombstones as two statements.
- **A derived table can be hard delete and local to the server.** `entity_mentions` is rebuilt from every save and carries only `created_at`: rows are inserted and deleted, never updated ([[D264]]).
- **A mark that names a tombstone changes nothing.** It stays in `entity_mentions`, so the target shows "No longer linked", and an undo in the editor cannot revive a link by accident ([[D296]]).
- **Create first, check second, roll back on error.** The declared links are created before the marks are checked so their marks name rows that exist. The error response rolls everything back ([[D268]]).
- **A mark holds only an id, so equality of bodies is not equality of saves.** A repeated note `POST` compares the declared links too ([[D298]]).
- **Decide in a pure function, again.** `decideEntityMentionRefusal`, `decideEntityMentionFlags` and `isRelationshipUnheld` return values; the repository reads, calls them, writes and records ([[D276]]). `decide*` returns a verdict and `require*` throws.
- **One helper for the aftermath.** Three paths remove a link (`DELETE`, a detaching `PATCH`, a save), so `completeRelationshipRemoval` runs the list cascade and the supersede status in one place (rule of three, [[D276]]).
- **Two graphs, one fragment.** The cycle query's two halves share one `sql` fragment for "which graph", so they cannot walk different ones ([[D295]]).

## Pratik's questions

**Segment 1**

- *`Set` or `Map` for `relationshipIds`?* Neither in the contract: zod and JSON need an array, and segment 4's SQL takes one (`unnest`, `ANY`). Build a local `Set` where TypeScript looks ids up (segment 5).
- *Why `TIPTAP_MARK_TYPE_FOR_RELATIONSHIP` and not `RELATIONSHIP_MARK_TYPE`?* Pratik's name. The shorter one reads as part of the staleness list `RELATIONSHIP_MARKS`, where "mark" means `changed` or `edited`.
- *Names for the new-link schema.* Refused: `createMentionRelationshipRequestSchema` (reads as a fourth `role` of `POST /relationships`, and it is not a request body), `newMentionsFromTiptapSchema` ("mention" is an `entity_mentions` row; nothing in the shape is Tiptap), `createRelationshipFromMentionSchema` (a mark can mention a link that exists already, and then nothing is created). The pick, 2026-12-21: `createRelationshipFromContentSchema`.

**Segment 2**

- *Why did the first version fail a test?* It filtered only the first half of the recursive query. The recursive half still walked every reference, and the "path through a supersede" test caught a wrong `cycle` on the second hop. That is why one fragment serves both halves.

**Segment 3**

- *A separate `entity_marks` table?* No. The marks live in the content. `entity_mentions` is one row per (entity, relationship), however many marks there are.
- *Why only `created_at`?* Rows are inserted and deleted, never updated, so `updated_at` and provenance would repeat the insert. Hard delete needs no `deleted_at`.
- *A `changesMentioned` field in the `PATCH` plan?* No. A `PATCH` never writes `mentioned`, so it would always be false. The save compares the flags.
- *Can a tombstone come with other changes?* Yes: `{ type, attached: false }` retypes and tombstones in one write. On a live row `!changesNothing && unheld` and `attachedChanges && unheld` always agree; they differ only on a tombstone sent `{ label }`, where only the second is right. The plan reads no `deleted_at`: `requireLiveRelationship` answers 404 first, and the update trigger refuses any non-restore update of a tombstone.
- *Does `DELETE` of a mentioned link work?* Yes. `relationships_live_check` is `deleted_at IS NOT NULL OR attached OR mentioned`: it forces a tombstone on a live row with no holder and never blocks a delete. The row keeps both flags for restore, and its mark shows "No longer linked".

**Segment 4**

- *Where is a link written, and where does it land?* Two marks, two jobs: the `relationship` mark is in the source's text where the link is written; the `anchor` mark (lesson 10) is in the target's text where the link lands. The mark names R, and R's row names the anchor.
- *May a target carry a mark for the same relationship?* Yes, for display only ([[D291]]).
- *Is a repeated note save replayed?* There is no `Idempotency-Key` replay. With the new baseline it bumps `content_seq` and records `entity.content_saved`, and the comparison writes nothing. With the old baseline it answers 409 `stale_content`.
- *Does a change of `mentioned` record an event?* No (decision 7): `entity.content_saved` already records that the content changed.
- *Why not `[...ids]` for Drizzle's `inArray`?* It takes a `ReadonlyArray` for a column. A copy is only needed where a parameter is a mutable array.

**Segment 5**

- *Can a sentence carry a `superseded-by` link?* Yes, but the save does not create it ([[D293]] stands). The editor sends `POST /relationships` with `confirm`, then saves the note with the mark. That link is attached and mentioned, so deleting the sentence never reactivates the note, and the confirmation never blocks an autosave.
- *Is every mentioned link also attached?* No. Every other type is created by the save with `attached: false`, so it goes when its mark goes.
- *Is a second mention of the same link compared?* No. A mark is only an id; the server compares only when `newRelationships` names an id that exists.
- *How does a user repoint a link?* Not by changing it (`toId` cannot change). The client declares a new link to the new target and marks it, and the old link loses its mark.
- *`holder`, not `held`, and required?* The glossary word is "holder". Pratik: nothing is defaulted silently, so a caller must say who holds the link it creates.
- *Why no throw for `holder: 'mentioned'` with `superseded-by`?* The schema refuses the type and a first supersede without `confirm` is refused in `createRelationship`, so no route reaches the branch.

## Corrections and findings

- **The brief's single `UPDATE … RETURNING` cannot work.** `relationships_live_check` fails a row that loses its last holder inside the statement. Planted: three tests fail with "violates check constraint".
- **The tombstone rule in the brief was one part short.** `!changesNothing && …` tombstones a tombstone again on a `{ label }` change (segment 3).
- **A wrong 409 hid in the second hop of the cycle query** (segment 2): see above.
- **D292 said 422; the schema answers 400.** A declared link has no `fromId` field at all, so a body that sends one fails the strict schema. No rule ever sees a link with another source. The text is corrected.
- **"Refusals first, writes after" did not survive segment 5.** Declared links are created before the marks are checked.
- **The `db:migrate` error was drizzle-kit's bare "exit code 1".** The real message was the pooler's "tenant/user not found": the dev project had been paused (segment 3).
- **drizzle-kit does not write `FORCE ROW LEVEL SECURITY`.** Without the hand-added line, core's catalog test fails.
- **A planted bug proves each test** (every segment): ten in segment 4, seven in segment 5, three in segment 6. One in segment 4 passes on purpose: the SQL filter on rows whose flag disagrees only saves reads.
- **Docs fixed with the code:** "attached" is not a kind of mention (glossary `mention`, the PRD, [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] with a dated amendment of [[D67]], the anchors survey); new glossary pages `mark` and `holder`.
- **Who typed what:** Pratik typed the production code of segments 1 to 5, including the cycle walk (segment 2) and the comparison (segment 4). The coach wrote the cycle tests, the plan tests of segment 3, the integration tests of segments 4 and 5, and all of segment 6 (two tests and two comments, no production code), at Pratik's request. The split of `updateNote` was Pratik's request. From 2026-12-21 the coach writes and updates tests when Pratik asks.

## Decisions

| ID | Page | Decision |
| -- | ---- | -------- |
| [[D296]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | A mark that names a tombstone is kept and changes nothing on the relationship |
| [[D297]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | One rule and one removal helper decide every tombstone; one save shares one deletion batch |
| [[D298]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | A declared link is a replay when its id names the same live solo; anything else is 409 `id_in_use`; a declared link needs its mark |

The ten decisions of the brief's "Decisions settled before the segments" stand. The ones that carry a rule are in the datums above; the rest (the `entity_mentions` table, the three 422 codes, no new outbox kinds) are in [[03-system-design/functional-design/04-synergy/00-overview|the overview]] and [[03-system-design/non-functional/database/delete-models|Delete models]].

## Open

- **Direct mentions** (a Sneak Peek Link in the content) will be Tiptap nodes, not marks. The editor lesson defines the node, and `extractRefs` then reads its `relationshipId` too.
- **The editor creates a note on New** (empty body, a default title from `packages/copy`), so its marks always arrive in a `PUT`; it must also handle notes that were never edited. The API keeps the 422 for a create with an unknown mark, and `newRelationships` covers API clients.
- **A late retry of a note `POST` answers 409** if its declared link changed or was deleted since, as it does when the body changed.
- **Sync (Pratik's question, 2026-12-20):** an offline phone links A to B while the laptop deletes B. Synergy's sync is queued requests replayed against the authoritative server (UUIDs, [[D272]], the same checks under the lock), not a row merge, and `entity_mentions` is rebuilt from content. Recorded as open question 2 in [[03-system-design/non-functional/offline-ready|Offline ready]]; decide when the offline phase starts.
- **A `saveTask` split** into `updateTask` and its handler, as `updateNote`: [sidekick#98](https://github.com/mehtapratik/sidekick/pull/98).
- **B32** (explain a blocked delete) in [[backlogged-unplanned]].
- **`LINKABLE_TYPES`** is copied into the integration test files; `RelationshipState` may become `RelationshipAvailability`; `parseRouteId` stays a rule-of-three candidate.
