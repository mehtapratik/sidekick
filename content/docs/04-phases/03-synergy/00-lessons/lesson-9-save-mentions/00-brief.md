---
publish: true
id: plan.phase-3.lesson-9-save-mentions
title: "Synergy Lesson 9: Save Call, Mentions"
created: 2026-11-01
updated: 2026-12-22
kind: plan
version: 1.10.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
status: completed
---

> **Lesson 9 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/00-brief|lesson 8]]. Next: [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief|lesson 10]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** links that live in content. A note's body can mention a link (a mark carrying the relationship id), and the note's save tells Synergy every relationship id its content now mentions. Synergy compares that set with what it stored, keeps `mentioned` true or false on each link, creates the links the save declares, and tombstones a link once its source neither cites nor mentions it.

**Implements:** [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]], [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]] ("one save call, reporting the current set"), the overview's Write path ("Save content" steps 5 and 6, "Link from content") and Content helpers ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]).

**Learning payoff:** sending the current set instead of the changes, and why that makes a write self-healing and safe to retry; computing a set difference in SQL; Tiptap's JSON document shape (nodes, marks, attributes) without an editor; one helper (`extractRefs`) shared by every provider; a rule enforced on the server that the client can't skip ("a save may only mention links with one end at this entity").

**Coach reads first:** the two decisions above, the overview's save steps, lesson 4's note save route, lesson 6's relationships code, [Tiptap's JSON format](https://tiptap.dev/docs/editor/core-concepts/schema).

## Handover from lesson 8

Lesson 8 ([[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/01-walkthrough|walkthrough]], [sidekick#90](https://github.com/mehtapratik/sidekick/pull/90)) left the repo like this:

- **Two design sessions come first (Pratik, 2026-12-17 and 2026-12-19).** Their answers change steps 3 to 5:
   1. **How users link lists: decided (2026-12-19, [[D290]], [[D291]], [[D292]]).** A source attaches and mentions only a `solo` or a `list`, never a `member`; members live and die with their list, so a list's tombstone still cascades. A target may mention a `member`, for display only. Only Synergy writes `mentioned`, from the full set of marks a source save reports. A link from the source's text is created in that save (`mentioned`, not `attached`); a link from the target's text is a `POST`, then the target's save, so a save declares only links whose source is its own entity. B31 stays in the backlog as an in-place "dissolve a list". The `relationship_groups` alternative stays unused.
   2. **Workflow-only relationship types: decided (2026-12-20, [[D293]], [[D294]], [[D295]]).** Supersede stays `POST /relationships` with `type: 'superseded-by'` and `confirm`, for every client; a save's declared links refuse that type (step 4), as lists and retypes already do. `is_system` only keeps a type out of the picker; write rules stay in code by key, with a revisit trigger in D294. No other workflow type is planned. New in this lesson: the cycle check walks two graphs (step 5), because `B derived-from A` then `A superseded-by B` answers `cycle` today. B32 (explain a blocked delete) is in the backlog.
- **Rows have a role.** `relationships.role` is `solo`, `list` or `member`. A list row has no `to_id`, `to_version` or `to_revision`; a member has `parent_id`, `parent_role` (generated, always `list`) and `position`, and copies its list's `from_id` and `type` (composite FK, [[D285]]). `TargetedRelationshipRow`, `MemberRelationshipRow`, `hasTarget`, `requireTarget` and `requireMember` in `repository/relationships.ts` narrow the types. Queries that join on `to_id` leave list rows out.
- **A mention of a list points at the list row** ([[D65]]). A list row is created `attached: true` (`relationships_live_check` needs `attached` or `mentioned`). If a save tombstones a list (neither attached nor mentioned), `deleteListMembers` must run as it does for `DELETE` and `PATCH { attached: false }`. The replay rules in `api/relationship-replay.ts` assume a create makes an attached row; a create from content (`mentioned`, not `attached`) needs its own rule.
- **Two removal paths, one aftermath.** `deleteRelationship` and an `updateRelationship` that tombstones both call `deleteListMembers` for a list and `markSourceActiveIfLastSupersedeRemoved`. A save that tombstones links is a third path and needs both.
- **Status codes** ([[D287]]): 400 for shape, 422 for a rule with its own code, 409 for a row's state. `createErrorResponse(code, status, details?)` and `SynergyError(code, details?)` put details beside the code.
- **Supersede** ([[D288]], [[D289]]): `markEntitySuperseded` and `markEntityActive` in `repository/entities.ts` are the only status writers besides the status `PATCH`; a superseded entity's status `PATCH` answers `entity_superseded`.
- **Dev:** migrated through Synergy `0019`. Tests: integration core 41, synergy 189, sandbox-notes 11, sandbox-tasks 11; unit core 43, synergy 117. Every segment's Verify ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`. drizzle-kit may write an FK before the UNIQUE it needs: read the generated SQL.
- **Open:** B27 to B32 in [[backlogged-unplanned]]; `parseRouteId` (the `z.uuid()` check is in eight handlers); `LINKABLE_TYPES` is copied into eleven integration test files; `RelationshipState` may become `RelationshipAvailability`.

## Steps

**Good to write yourself:** the set comparison (step 3), first as a sketch of which rows change, then as SQL; the two-graph cycle check (step 5).

1. **The mark.** Decide the minimal Tiptap JSON for a note body: paragraphs with text, and a link mark whose attributes carry the relationship id. Only what tests need; the real editor comes later.
2. **`extractRefs`, mentions part.** In `@sidekick/synergy/contracts`: walk the JSON and return the mentioned relationship ids (block and anchor ids join in lesson 10).
3. **`entity_mentions` and the comparison.** The table (entity, relationship id). On save, Synergy takes the reported set, refuses a mention whose relationship has neither end at this entity, refuses a member's id when this entity is the source (422, own code, [[D290]]), inserts and deletes `entity_mentions` rows, sets `mentioned` only on links whose source is this entity ([[D291]]), and tombstones links with neither `attached` nor `mentioned`. A tombstoned list runs `deleteListMembers`, and every tombstone runs `markSourceActiveIfLastSupersedeRemoved`, as `DELETE` and `PATCH` do. Write the tombstone rule once, as a pure check of the row after the write (`!changesNothing && !next.attached && !next.mentioned`), and use it in the `PATCH` plan and the save; today's `PATCH` rule reads what changed instead. All under the user lock, in the provider's transaction.
4. **Links from content.** The save may declare new links (id generated by the client, target, type, label), always `solo` and always with this entity as the source; any other declared link is refused with a 422 ([[D292]]). A declared link never has the type `superseded-by`: the schema refuses it (400), as the list schema already does ([[D293]]). Synergy creates each with `mentioned = true` and `attached = false`, with the cycle check for references. Removing the text later removes the link. Linking from the target's text needs nothing new: the client sends `POST /relationships` first, then saves the target with the mark.
5. **Two cycle graphs** ([[D295]]). `wouldCloseCycle` in `repository/cycle-check.ts` takes the new edge's type: for `superseded-by` it walks only live `superseded-by` links; for any other reference it walks only live references that are not `superseded-by`. Every caller passes the type: a solo create, a list and its members, a member add, a retype, and this lesson's declared links. The link picker ([[D94]]) and restore ([[D207]], lesson 11) use the same function later.
6. **Wire the provider.** The note's save route calls `extractRefs` on the new body and sends the set and the declared links with the save.
7. **Prove it.** Integration tests through the note routes: a save that adds a mark and declares the link creates it, mentioned and unattached; a later save without the mark tombstones it; a link that is also attached survives losing its mention; a save that mentions someone else's link is refused; re-sending the same save twice changes nothing the second time; a link mentioned from both ends stays one relationship and creates no cycle; removing the source's last mention leaves the target's mentions showing the tombstone ("No longer linked"); a source mark with a member's id is refused; a target mark on a member is accepted and leaves `mentioned` unchanged; a save that drops the last mark of an unattached list tombstones its members in the same batch; a declared link whose source is another entity is refused; a declared `superseded-by` link is refused (400); B `derived-from` A, then A `superseded-by` B succeeds (mixed loop); A `superseded-by` B, then B `superseded-by` A answers `cycle`; a loop of other references still answers `cycle`; the outbox shows `relationship.created` and `relationship.deleted` events as expected (decision 7).

**Exit check:** step 7 green in CI.

**Unit-test candidates:** `extractRefs` on hand-written Tiptap JSON.

**Out of scope:** anchors and block ids (lesson 10), the editor and its marks UI (Phase 4 or 5, decided at Checkpoint 3a).

## Decisions settled before the segments

Pratik agreed to all ten as recommended in the planning session (2026-12-20). Where they differ from the Steps above, they win.

1. **One Synergy function for the content's refs: `saveEntityRefs`.** The provider calls it after `registerEntity` (create) or `saveEntityContent` (save), in the same transaction: `saveEntityRefs(tx, { entityId, refs, newRelationships, actor, linkableTypes, enabledFeatures })`, where `refs` is what `extractRefs` returns. Lesson 10 adds block and anchor ids to the same `refs`, so the name already fits. `saveEntityContent` and `registerEntity` do not change. Rejected: new required fields on `saveEntityContent` (about 15 test call sites change, the tasks sandbox must send an empty set, and a note's create path still has no call). The cost: a provider can forget the call; the provider's own integration tests catch that.
2. **The note routes send the mark set; the client does not.** The route runs `extractRefs` on the body it stores, so the set can never differ from the content. The client sends only the new links: `newRelationships` on `POST` and `PUT /api/sandbox/notes`, default `[]`.
3. **A new link from content has no `fromId`.** Its shape is `{ id, toId, type?, label? }`, a strict object: the source is always the saved entity, so the server writes `fromId` itself. A body that sends `fromId` is refused by the schema (400 `validation_failed`), not by a rule (422). This makes the "source is another entity" case impossible to express; the close-out corrects the "422" in [[D292]]'s text to say how it is refused. `type` defaults to `untyped`; `superseded-by` is refused by the schema (400, [[D293]]). Every new link's id must also be in the body's marks, or the save answers 422 `relationship_not_mentioned` (a mention-only link with no mark is a wrong state).
4. **Error codes** (all 422, [[D287]]): `mention_not_allowed`, a mark names a relationship that has neither end at this entity, or that the caller cannot see (no difference, as with `not_found`); `member_not_mentionable`, a source mark names a member ([[D290]]); `relationship_not_mentioned` (decision 3). A target mark on a list needs no code: a list has no `to_id`, so "neither end" already refuses it.
5. **Repeat-safe new links ([[D272]]).** A new link whose id already exists is a replay, and writes nothing, when the stored row is a live solo from this entity with the same `toId`, `type` and `label`, attached or not; anything else is 409 `id_in_use`. A tombstone is `id_in_use` too (bringing one back is lesson 11). This rule covers only new links, which are always solo. A mark that names an existing link made in the links panel (a solo, a list or a member) is not a new link: the comparison handles it, and a source mark on a member answers `member_not_mentionable` ([[D290]]), while a target mark on a member is accepted for display. Step 7's "re-sending the same save twice" means: the second save uses the `contentSeq` the first one returned and the same body; it bumps `content_seq` as every save does, and writes no relationship, no `entity_mentions` row and no relationship event. The same body with the old baseline answers 409 `stale_content`, as today.
6. **A mark that names a tombstone** stays in `entity_mentions` and changes nothing on the row: no revive, no `mentioned`. The target's "No longer linked" mark needs it, and a source's undo in the editor must not bring a link back by accident (restore is lesson 11, with its checks).
7. **No new outbox kinds.** A new link records `relationship.created`; a tombstone records `relationship.deleted` (and one per list member). A change of `mentioned` on a link that stays live records nothing: `mentioned` is derived from the source's content, and `entity.content_saved` already records that fact. Alternative: `relationship.mentioned` and `relationship.unmentioned` (a migration that widens `outbox_kind_check`); choose it only when an outbox reader must rebuild the two flags. No reader in Phase 3a does.
8. **One `deletion_batch_id` per save.** Every link that one save tombstones, with the members of a tombstoned list, gets the same batch id, so undoing that save in lesson 11 brings back exactly what it removed. The actor is the user who saved; `reason` stays null, as for `DELETE`.
9. **`entity_mentions` is hard delete and not syncable** ([[D264]]). It is a server-side index derived from the content, like `relationships.mentioned`: the marks themselves live in the content, which syncs, and the server rebuilds the index from each save. No device needs to learn that a row went, and a device never writes the index. It joins the outbox and idempotency keys in the overview's list of non-syncable tables, and like them it has no `updated_at` or provenance (rows are only inserted and deleted). Columns: `user_id`, `entity_id` (FK `entity_index`, cascade), `relationship_id` (FK `relationships`, cascade), `created_at`; primary key `(entity_id, relationship_id)`; index on `relationship_id` (the overview's index list). The own-rows policy, FORCE RLS, an entry in core's catalog test and a line in [[03-system-design/non-functional/database/delete-models|Delete models]].
10. **One helper for the removal aftermath** (rule of three, [[D276]]). `DELETE` and the `PATCH` that tombstones both run `deleteListMembers` for a list and `markSourceActiveIfLastSupersedeRemoved`; the save is the third path. Segment 3 moves both calls into one private helper in `repository/relationships.ts`, and all three paths call it.

## Segments

This lesson runs in six segments, each a fresh session (the lessons-mode skill's session economy). The Steps above say what gets built; the decisions above say the shape; the segments say in which order and how each piece is checked.

**How to run a segment:**

1. Start a fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`) with the segment's model, and this prompt: "Run Synergy lesson 9, segment N. Follow lessons mode. Read the lesson 9 brief (Handover from lesson 8, Decisions settled before the segments, segment N, and the Handover of every earlier segment) and only the files segment N lists."
2. Open with the segment briefing, then settle the segment's **Decide first** items with Pratik before the first step. Each one has a recommendation.
3. Coach one functional unit at a time, each checked first in a scratch worktree. Run tests with `--output-logs=errors-only` and show only failures; show diffs, not whole files.
4. When **Verify** passes, Pratik commits and pushes to `feat/synergy/save-mentions`. The coach then fills in the segment's **Handover** in this file and ends the session.

All commands run from the repo root, `~/Projects/sidekick`. One branch for the lesson, `feat/synergy/save-mentions`, created from `main` in segment 1; one code PR, opened in segment 6. The close-out (walkthrough, notes, plan ✅, Handover in lesson 10's brief, live docs, datums from D296) is its own session after the PR merges.

**Models** (Pratik, 2026-12-20; Opus 5.6 in place of Opus 5.5 from 2026-12-21): Opus 5.6, medium effort, for every segment except segment 4, which runs on Opus 5.6 with high effort (the set comparison in SQL). Segments 1 to 3 and step 1 of segment 4 ran before the change, on Opus 5.5.

**Every Verify** ends with `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, because `next build` catches route typing that typecheck misses.

**Every new migration** comes from `pnpm db:generate` at the root (its `.sql`, snapshot and journal move together), then `pnpm db:migrate`. Read the generated SQL: drizzle-kit may write an FK before the key it needs (lesson 8, segment 1). When drizzle-kit asks a question, run it from `packages/platform/synergy` instead, because Turbo blocks the arrow keys. Never edit an applied migration ([[D280]]).

**Counts at the start** (lesson 8 Handover): integration core 41, synergy 189, sandbox-notes 11, sandbox-tasks 11; unit core 43, synergy 117. To see pass counts: `pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "`.

### Segment 1: The mark, `extractRefs` and the save contracts

**Model:** Opus 5.5, medium. **Brief steps:** 1, 2, and the contracts for 3 and 4. No database change.

**Goal:** a pure, unit-tested way to read the marks out of a note body, and the zod shapes the save path needs.

**Read first:** `packages/platform/synergy/src/contracts/relationship.ts`, `src/contracts/errors.ts`, `src/contracts/index.ts`, `src/contracts/relationship.test.ts` (unit-test style), `packages/features/_sandbox/notes/src/contracts.ts`, [Tiptap's JSON format](https://tiptap.dev/docs/editor/core-concepts/schema).

**Concept lesson first:** a Tiptap document is a tree. Nodes (`doc`, `paragraph`, `text`) hold `content`; a `text` node holds `marks`; a mark has a `type` and `attrs`. Show one paragraph with a marked word, and why a mark on text (not a node) lets the same word carry a link and bold at once.

**Decide first:**

- **The mark's name and attribute.** Recommended: mark type `relationship`, attribute `relationshipId` ([[D277]]: one noun in code). Not `link`: Tiptap's own `link` mark is for URLs and would collide in the editor later.
- **What `extractRefs` returns.** Recommended: `extractRefs(content: unknown): EntityRefs` with `EntityRefs = { relationshipIds: string[] }`, each id once, in first-seen order. It walks any JSON and never throws; it does not check ids. The route parses the result with `entityRefsSchema` (`relationshipIds: z.array(z.uuid())`), so a mark with a bad id answers 400 before any SQL runs.

**Steps:**

1. Create the branch: `git switch main && git pull && git switch -c feat/synergy/save-mentions`. Run the baseline `pnpm test:integration --output-logs=errors-only` and record the counts in the Handover.
2. `packages/platform/synergy/src/contracts/refs.ts`: `RELATIONSHIP_MARK_TYPE`, `entityRefsSchema`, `EntityRefs`, `extractRefs`. Export from `src/contracts/index.ts`.
3. Unit tests `packages/platform/synergy/src/contracts/refs.test.ts`, on hand-written Tiptap JSON: an empty doc; one mark; the same id twice gives it once; a mark nested in a list item and in a table cell; other marks (`bold`) are ignored; a `relationship` mark without `attrs` is ignored; a non-object input gives no ids.
4. `src/contracts/relationship.ts`: `newRelationshipFromContentSchema` (decision 3: `z.strictObject`, `type` defaults to `untyped`, `superseded-by` refused the same way the list schema refuses it). Add tests to `relationship.test.ts`: a body with `fromId` is refused; `superseded-by` is refused; no `type` gives `untyped`.
5. `src/contracts/errors.ts`: the three codes of decision 4, each with 422 in `SYNERGY_ERROR_STATUS`.
6. `packages/features/_sandbox/notes/src/contracts.ts`: `newRelationships: z.array(newRelationshipFromContentSchema).default([])` on `createNoteRequestSchema` and `saveNoteRequestSchema`. The routes ignore it until segment 5.

**Verify:**

- `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`: the new unit tests pass.
- The standard Verify above.

**Handover (segment 1):** done 2026-12-21, commit `647968d` on `feat/synergy/save-mentions`.

- **Baseline** (on `f4cb208`): integration core 41, synergy 189, sandbox-notes 11, sandbox-tasks 11. After the segment: synergy unit tests 128 (117 + 8 `extractRefs` + 3 schema); integration unchanged.
- **Built:** `src/contracts/entity-refs.ts`: `TIPTAP_MARK_TYPE_FOR_RELATIONSHIP` (`'relationship'`, attribute `relationshipId`), `entityRefsSchema`, `EntityRefs`, `extractRefs` (each id once, in first-seen order; never throws; ids unchecked). The node and mark schemas stay private: the node schema reads malformed `marks` and `content` as `[]` (`.catch`), so it must not be reused as a validator. Tests in `entity-refs.test.ts`. `createRelationshipFromContentSchema` and `CreateRelationshipFromContent` in `src/contracts/relationship.ts` (strict object, `type` defaults to `untyped`, `superseded-by` refused), below `CreateRelationshipRequest`, with 3 tests. The three 422 codes in `errors.ts`. `newRelationships: z.array(createRelationshipFromContentSchema).default([])` on both note request schemas. All exported from `src/contracts/index.ts`.
- **Departures:** the file is `entity-refs.ts`, not `refs.ts` (named after `EntityRefs`; `relationship-refs.ts` refused, because lesson 10 adds block and anchor ids). The mark constant is `TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`, not `RELATIONSHIP_MARK_TYPE` (Pratik's name: the shorter one reads as part of the staleness list `RELATIONSHIP_MARKS`). The Tiptap mark stays out of `relationship-marks.ts`, where "mark" means the staleness mark. The new-link schema is `createRelationshipFromContentSchema`, not `newRelationshipFromContentSchema` (Pratik, 2026-12-21: the brief's name was vague); later segments use this name.
- **Q&A:** (1) Set or Map for `relationshipIds`? No for the contract: zod and JSON need an array, and segment 4's SQL takes one (`unnest`, `ANY`); build a local `Set` where TypeScript looks ids up (segment 5). (2) Names refused for the new-link schema: `createMentionRelationshipRequestSchema` (reads as a fourth `role` of `POST /relationships`, and it is not a request body), `newMentionsFromTiptapSchema` ("mention" is an `entity_mentions` row; plural; nothing in the shape is Tiptap), `createRelationshipFromMentionSchema` (a mark can mention a link that already exists, such as a target's mark, and creates nothing).
- **Open:** none for segment 2. The close-out corrects [[D292]]'s "422" (decision 3) and uses the names above.

### Segment 2: Two cycle graphs

**Model:** Opus 5.5, medium. **Brief step:** 5. **Pratik writes the walk** (the brief's "good to write yourself").

**Goal:** a `superseded-by` link is checked only against `superseded-by` links, and any other reference only against other references ([[D295]]). Independent of the save, so it goes first.

**Read first:** `packages/platform/synergy/src/repository/cycle-check.ts`; in `src/repository/relationships.ts`, `requireLinkableTarget`, `createRelationship` and `requireAllowedChange` (the three callers); `src/contracts/relationship-type.ts` (`SUPERSEDED_BY_RELATIONSHIP_TYPE`); `tests/integration/supersede.test.ts`.

**Concept lesson first:** draw the two graphs for "Pricing v2 `derived-from` Pricing v1, then v1 `superseded-by` v2". One graph: the new edge v1 → v2 plus v2 → v1 is a loop, `cycle`. Two graphs: the `superseded-by` graph has only v1 → v2, no loop. Then show `A superseded-by B`, `B superseded-by A`: a loop in the `superseded-by` graph, still `cycle`.

**Decide first:**

- **The parameter.** Recommended: `wouldCloseCycle(tx, ends, type: string)`, the new edge's type key. Not a boolean `isSupersede`: the picker ([[D94]]) and restore ([[D207]]) will hold a type, and the function decides which graph it belongs to in one place.
- **The filter.** Recommended: one SQL statement with one condition that both parts of the recursive query use: `relationships.type = 'superseded-by'` when the new edge is `superseded-by`, else `relationship_types.kind = 'reference' AND relationships.type <> 'superseded-by'`. Built once as a drizzle `sql` fragment, so the anchor and the recursive part cannot differ.

**Steps:**

1. `src/repository/cycle-check.ts`: the `type` parameter, the graph filter, and an updated doc comment that names [[D295]].
2. `src/repository/relationships.ts`: every caller passes the type (a solo create, each list member, a member add, a retype to a reference).
3. Integration test `packages/platform/synergy/tests/integration/cycle-graphs.test.ts`, through the relationship handlers: B `derived-from` A, then A `superseded-by` B with `confirm: true` answers 201 (mixed loop); A `superseded-by` B, then B `superseded-by` A answers `cycle`; A `derived-from` B, then B `cites` A answers `cycle`; a retype from an association to a reference that closes a loop answers `cycle`; a `superseded-by` loop of three entities answers `cycle`. Check the existing supersede and cycle tests: a test that expected `cycle` for a mixed loop must now expect 201, and the Handover names it.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: synergy grows by the new tests; the rest unchanged.
- The standard Verify above.

**Handover (segment 2):** done 2026-12-21 on `feat/synergy/save-mentions`.

- **Counts:** integration core 41, synergy 195 (189 + 6), sandbox-notes 11, sandbox-tasks 11; unit unchanged (synergy 128).
- **Built:** `wouldCloseCycle(tx, ends, type: string)` in `src/repository/cycle-check.ts` walks one of two graphs ([[D295]]): for `superseded-by`, only live `superseded-by` links; for any other reference, only live references that are not `superseded-by`. One drizzle `sql` fragment, `isInSameGraph`, is the condition in both halves of the recursive query; the recursive half dropped its `r2`/`t`/`r1` aliases so the fragment's table names work there. The callers keep their `kind === 'reference'` guard and pass the type: `createRelationship` (solo) passes `type`, `requireLinkableTarget` (list members, member add) passes `relationshipType.sourceKey`, `requireAllowedChange` (retype) passes `newType.sourceKey`. Segment 5's declared links pass their `type`.
- **Tests:** `tests/integration/cycle-graphs.test.ts` (6): B `derived-from` A then A `superseded-by` B is 201 and A is superseded; a loop of three supersedes is `cycle`; A `superseded-by` B then B `derived-from` A is 201; A `cites` B, B `superseded-by` C, then C `cites` A is 201 (the walk does not pass through a supersede); a `cites` list and a member add back along supersedes are 201; a retype from `related-to` to `derived-from` back along a supersede is 200. Against the old walk, 5 of the 6 fail (the three-supersede loop passed before too).
- **Departures:** the brief's two-node supersede loop, reference loop and association-to-reference retype loop already had tests (`supersede.test.ts`, `lists-and-supersede.test.ts`, `create-relationship.test.ts`, `update-relationship.test.ts`); they still pass, so the new file tests only what changed. No existing test expected `cycle` for a mixed loop, so none changed. Pratik asked the coach to write the integration tests (standing choice from now on); Pratik typed the walk.
- **Q&A / learnings:** the first version filtered only the anchor; the recursive half still walked every reference, and the "path through a supersede" test caught it (a wrong 409 on the second hop). That is why one fragment serves both halves.
- **Open:** none for segment 3. The close-out records the two graphs in the cycle-check docs that say "every reference".

### Segment 3: `entity_mentions` and one tombstone rule

**Model:** Opus 5.5, medium. **Brief step:** 3 (the table and the pure rule). No behaviour change for existing routes.

**Goal:** the table exists with its RLS, and one pure rule and one helper decide and finish every tombstone, so the save in segment 4 reuses them.

**Read first:** `packages/platform/synergy/src/db/schema/relationships.ts` and `db/schema/index.ts`, `db/schema/policies.ts` (`createOwnRowsPolicy`), `src/repository/relationship-update-plan.ts` and its test, `src/repository/relationships.ts` (`updateRelationship`, `deleteRelationship`, `deleteListMembers`, `markSourceActiveIfLastSupersedeRemoved`), `packages/foundation/core/tests/integration/catalog.test.ts`, `content/docs/03-system-design/non-functional/database/delete-models.md`.

**Decide first:**

- **The rule's shape.** Recommended: a pure `isRelationshipUnheld(next: Pick<RelationshipRow, 'attached' | 'mentioned'>): boolean` (`!next.attached && !next.mentioned`) in `relationship-update-plan.ts`. The plan's `next` gains `mentioned` (always the current value: no request writes it, [[D291]]), and `becomesTombstone` becomes `!changesNothing && isRelationshipUnheld(next)`. The save in segment 4 calls the same function on each row's next state.
- **The aftermath helper's name.** Recommended: `completeRelationshipRemoval(tx, removed, actor)`, private in `repository/relationships.ts`: runs `deleteListMembers` for a list and `markSourceActiveIfLastSupersedeRemoved` for every row. Under `withUserLock`, as every write.

**Steps:**

1. Schema `packages/platform/synergy/src/db/schema/entity-mentions.ts` (decision 9), export from `db/schema/index.ts`. Doc comment: delete model hard delete; what a row means; that a row may name a tombstone (decision 6).
2. `pnpm db:generate` and read the `.sql`: the policy is in it, but drizzle-kit does not write `FORCE ROW LEVEL SECURITY`. Add that line by hand to the new, unapplied migration, as `0014` and `0016` do. Then `pnpm db:migrate`. The migration is `0020_*`.
3. Core's catalog test: `entity_mentions: 'hard delete'`. `delete-models.md`: the table in the list and a Decision History line. `content/docs/03-system-design/functional-design/04-synergy/00-overview.md`: add `entity_mentions` where it names the non-syncable, hard-delete tables (the outbox and idempotency keys).
4. `relationship-update-plan.ts`: `isRelationshipUnheld`, `next.mentioned`, the new `becomesTombstone`. Unit tests: the existing ones stay green; add `isRelationshipUnheld` for the four flag pairs, and a `PATCH { attached: false }` on a mentioned row that does not become a tombstone.
5. `relationships.ts`: `completeRelationshipRemoval`, called by `updateRelationship` and `deleteRelationship` in place of the two calls each makes now.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: core's catalog test passes with the new table; synergy unchanged.
- `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`: unit tests grow by the new plan tests.
- The standard Verify above.

**Handover (segment 3):** done 2026-12-21 on `feat/synergy/save-mentions`, as one code commit and one docs commit, pushed.

- **Counts:** integration core 43 (41 + 2: the catalog test runs two checks per table), synergy 195, sandbox-notes 11, sandbox-tasks 11; unit synergy 132 (128 + 4). Dev migrated through Synergy `0020`.
- **Built:** `src/db/schema/entity-mentions.ts`, `entityMentions` (decision 9: `user_id`, `entity_id` FK `entity_index` cascade, `relationship_id` FK `relationships` cascade, `created_at`; primary key `(entity_id, relationship_id)`; index `entity_mentions_relationship_id_idx`; own-rows policy). Migration `0020_entity_mentions.sql` from `pnpm db:generate --filter=@sidekick/synergy -- --name=entity_mentions`, with `ALTER TABLE entity_mentions FORCE ROW LEVEL SECURITY;` added by hand (without it, core's catalog test fails "has row-level security enabled and forced"; checked). Core's catalog test lists `entity_mentions: 'hard delete'`. `isRelationshipUnheld(next: Pick<RelationshipRow, 'attached' | 'mentioned'>)` in `relationship-update-plan.ts`; the plan's `next` has `mentioned` (always the current value) and `becomesTombstone` is `attachedChanges && isRelationshipUnheld(next)`. Unit tests: the four flag pairs, `next.mentioned` in the label case, a detach of a mentioned row records only `relationship.detached`. Private `completeRelationshipRemoval(tx, { removed, actor })` under `withUserLock` in `relationships.ts` runs `deleteListMembers` for a list and `markSourceActiveIfLastSupersedeRemoved`; `updateRelationship` and `deleteRelationship` call it. `updateRelationshipRequestSchema` carries a comment that `mentioned` is not a PATCH field (D291).
- **Departures:** `becomesTombstone` is `attachedChanges && isRelationshipUnheld(next)`, not the brief's `!changesNothing && …` (Pratik, 2026-12-21): a tombstone rule has two parts, (1) this write changed a holder and (2) the row ends unheld; `changedFields` says nothing about holders, and on a tombstone with `{ label }` the brief's rule would tombstone it again. Part 2 is shared; part 1 belongs to each write. The helper takes a payload object, not `(removed, actor)`, the shape `withUserLock` wraps (as `deleteListMembers`). Docs: `delete-models.md` (1.4.0) also gained the missing `idempotency_keys` row and dropped its "will be hard delete" sentence; the overview (1.16.0) names `entity_mentions` in its three non-syncable lists. Pratik's standing rule (2026-12-21): the coach writes and updates docs itself, and tests when Pratik asks; this segment's unit tests were written by the coach.
- **Q&A:** (1) No `entity_marks` table: marks live in the content; `entity_mentions` is one row per (entity, relationship), however many marks, and a dropped mention's row is hard-deleted, not soft-deleted. (2) `created_at` only: rows are inserted and deleted, never updated, so `updated_at` and provenance would repeat the insert; hard delete needs no `deleted_at`. (3) No `changesMentioned` in the PATCH plan: a PATCH never writes `mentioned`, so it would always be false; the save compares the flags. (4) A tombstone can come with other changes (`{ type, attached: false }` retypes and tombstones in one write). On a live row `!changesNothing && unheld` and `attachedChanges && unheld` always agree, because `relationships_live_check` gives every live row a holder; they differ only on a tombstone sent `{ label }`, where only the second is right, so the plan uses it (Departures). The plan does not read `deleted_at`: `requireLiveRelationship` refuses a tombstone before the plan is built (404), and the update trigger refuses any non-restore update to one, so a PATCH can't tombstone a row twice. (5) `relationships_live_check` is `deleted_at IS NOT NULL OR attached OR mentioned`: it forces a tombstone on a live row with no holder and never blocks a delete, so `DELETE` of a mentioned link is allowed and keeps both flags for restore; its mark then shows "No longer linked" (decision 6). (6) The dev `db:migrate` failed with drizzle-kit's bare "exit code 1"; the real error was Supabase's pooler "tenant/user … not found" (the dev project was paused). Pratik restored it.
- **Close-out items (Pratik, 2026-12-21):** glossary `mention`: drop the attached kind (in code `mentioned` and `entity_mentions` mean content mentions only; the attached holder is the `attached` flag) and change its last line to "a link lives while it is attached or its source mentions it"; new glossary page `mark`: the Tiptap mark (`TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`, attribute `relationshipId`), kept apart from the staleness mark (`RELATIONSHIP_MARKS`); new glossary page `holder`: one of the two reasons a relationship stays live, each its own column (`attached`: the source attaches it; `mentioned`: the source's content mentions it); a relationship with neither is unheld and becomes a tombstone (`isRelationshipUnheld`, `relationships_live_check`). "Link" is the user-facing word for a relationship (D277), not the way it is shown.
- **Open for segment 4:** `completeRelationshipRemoval` is private to `relationships.ts`; if the save lives in another file, export it (or put the save beside it). The save builds each row's `next` from the marks and tombstones with `mentionedChanges && isRelationshipUnheld(next)` (the two-part rule in Departures), then calls `completeRelationshipRemoval`; rows that change only `mentioned` record no event (decision 7).

### Segment 4: The comparison, and the note routes report their marks

**Model:** Opus 5.6, high. **Brief steps:** 3 (the comparison) and 6. **Pratik writes the comparison**: first a sketch of which rows change, then the SQL.

**Goal:** a note save sends its current marks; Synergy refuses marks it must refuse, keeps `entity_mentions` equal to the set, keeps `mentioned` true or false on the note's own links, and tombstones the ones nothing holds.

**Read first:** segment 3's Handover; `src/repository/relationships.ts` (`requireLiveRelationship`, `completeRelationshipRemoval`, `createTombstone`); `src/server.ts`; `packages/features/_sandbox/notes/src/server.ts`; `packages/features/_sandbox/notes/tests/integration/notes.test.ts`; `apps/app/src/app/api/sandbox/notes/route.ts` and `[id]/route.ts`.

**Concept lesson first:** sketch the comparison as three sets for one entity E: `reported` (from the body), `stored` (E's `entity_mentions`), and `own` (live solo and list rows with `from_id = E`). Then: insert `reported − stored`, delete `stored − reported`; for each row in `own`, `mentioned = id ∈ reported`; a row that is now unheld becomes a tombstone. Show that the same `reported` sent twice changes nothing the second time (the set difference is empty), and that a lost save is repaired by the next one.

**Decide first:**

- **SQL or TypeScript for the difference.** Recommended: SQL. One `INSERT … SELECT unnest($ids) … ON CONFLICT DO NOTHING` and one `DELETE … WHERE relationship_id <> ALL($ids)` for `entity_mentions`; one `UPDATE relationships SET mentioned = (id = ANY($ids)) … WHERE from_id = E AND role <> 'member' AND deleted_at IS NULL AND mentioned IS DISTINCT FROM (id = ANY($ids)) RETURNING *` for the flags. TypeScript then runs `isRelationshipUnheld` on the returned rows and tombstones those, with one batch id (decision 8). The `IS DISTINCT FROM` keeps a repeated save from writing rows that do not change.
- **Order of the checks.** Recommended: refusals first, writes after, so a refused save writes nothing even before the rollback: (1) every reported id names a relationship the caller can see with `from_id = E` or `to_id = E`, else `mention_not_allowed`; (2) none of them is a member with `from_id = E`, else `member_not_mentionable`; (3) the `entity_mentions` writes; (4) the flags; (5) the tombstones and `completeRelationshipRemoval` for each.
- **Where the scenario tests live.** Recommended: `packages/features/_sandbox/notes/tests/integration/note-mentions.test.ts`, through the guarded note routes, as step 7 says. Links between notes are made with Synergy's `createCreateRelationshipHandler(LINKABLE_TYPES)` and the notes package's own `LINKABLE_TYPES` (note to note is enough; the notes package may not import the features registry).

**Steps:**

1. `packages/platform/synergy/src/repository/entity-refs.ts`: `saveEntityRefs` under `withUserLock` (decision 1), the mentions part only; `newRelationships` is accepted and ignored until segment 5. Export it and `SaveEntityRefsPayload` from `src/server.ts`.
2. `packages/features/_sandbox/notes/src/server.ts`: `createNote` and `saveNote` run `extractRefs` on the body, parse the result with `entityRefsSchema` (400 on a bad id), and call `saveEntityRefs` after the entity write. A `SynergyError` goes through `createSynergyErrorResponse`, as today.
3. `note-mentions.test.ts`, the mention cases of step 7: a source mark on an attached link sets `mentioned`; dropping it clears `mentioned` and the link stays (attached); a link that is mentioned and not attached (set up with `PATCH { attached: false }` after the mark) is tombstoned when the mark goes; a mark on someone else's link, on an unknown id and on a link with no end at the note answers `mention_not_allowed`; a source mark on a member answers `member_not_mentionable`; a target mark on a member is accepted and leaves `mentioned` unchanged; a target mark keeps showing the tombstone after the source drops its last mark; a list that loses its last hold tombstones its members under the same batch id; a repeated save writes no relationship row and no relationship event; a mark on a tombstone changes nothing (decision 6).

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: sandbox-notes grows by the new tests; synergy and the rest unchanged.
- The standard Verify above.

**Handover (segment 4):** done 2026-12-21 on `feat/synergy/save-mentions`, as one code commit and one docs commit, pushed.

- **Counts:** integration core 43, synergy 195, sandbox-notes 23 (11 + 12), sandbox-tasks 11; unit synergy 137 (132 + 5). No migration.
- **Built:**
   - `src/repository/entity-mention-plan.ts`, pure: `decideEntityMentionRefusal(entityId, reportedRelationshipIds, found)` answers `mention_not_allowed`, `member_not_mentionable` or `undefined`; `decideEntityMentionFlags(sourceRelationships, reportedRelationshipIds)` answers `{ flipIds, tombstoneIds }`, with the two-part tombstone rule (the mark changed, and `isRelationshipUnheld(next)`).
   - `removeUnheldRelationships(tx, { relationshipIds, actor })`, exported from `src/repository/relationships.ts` (not from `server.ts`): one `UPDATE` writes `mentioned = false` and the tombstone under one batch id, then one `relationship.deleted` and `completeRelationshipRemoval` for each.
   - `src/repository/entity-refs.ts`: `saveEntityRefs(tx, { entityId, refs, actor })`, exported from `src/server.ts`. In order: read the rows the marks name, refuse, `INSERT … SELECT … ON CONFLICT DO NOTHING`, `DELETE … NOT IN`, read the source's live rows whose flag disagrees with the marks, decide, flip, tombstone. No marks needs no special case: Drizzle writes `IN` an empty list as `false` and `NOT IN` as `true`.
   - Notes: `noteBodySchema` has a `.refine` that every relationship mark's id is a uuid (400 `validation_failed`); `insertNote` and `saveNote` call `saveEntityRefs` with `extractRefs(body)`.
- **Tests:** `note-mentions.test.ts` (12, by the coach), through the guarded routes: the cases of this segment's step 3, one batch for everything one save lets go, and a last `superseded-by` that goes with its mark makes the source active again. Ten planted mistakes each fail at least one test. An eleventh, dropping the SQL filter on the flags that disagree, passes on purpose: `decideEntityMentionFlags` leaves unchanged rows out too, so the filter only saves reads.
- **Departures:**
   - The brief's single `UPDATE … SET mentioned … RETURNING`, with the tombstones after it, can't work: `relationships_live_check` is checked on each row inside the statement and a CHECK can't be deferred, so a mention-only row fails (planted: 3 tests fail with "violates check constraint"). The query reads the rows that disagree instead, and flips and tombstones are two `UPDATE`s.
   - The payload has no `newRelationships`, `linkableTypes` or `enabledFeatures` yet; segment 5 adds them with the handler factories.
   - The uuid check is in the body's schema, not a second parse in the route, so the 400 carries `issues` (D287).
   - The file is `entity-mention-plan.ts` and its names say `EntityMention` (Pratik).
- **Q&A:**
   1. Two Tiptap marks: the `relationship` mark is in the text where a link is written (an alias mention); the `anchor` mark (lesson 10) is in the target's text, where a link lands. A mark covers a range by sitting on each text node, with no start or end tags. The mark names R, and R's row names the anchor.
   2. A target may carry a mark for the same relationship, for display only (D291).
   3. A repeated note save has no `Idempotency-Key` replay. With the new baseline it bumps `content_seq` and records `entity.content_saved`, and the comparison writes nothing; with the old baseline it answers 409 `stale_content`.
   4. A change of `mentioned` records no `relationship.updated` (decision 7).
   5. `require*` throws and `decide*` returns a verdict: why the refusal function is not `requireValidEntityMention`.
   6. No `[...ids]` for Drizzle's `inArray`: it takes a `ReadonlyArray` for a column. A copy is only needed where a parameter is a mutable array.
- **For segment 5:** create the declared links before `saveEntityRefs` reads the rows the marks name, or their marks answer `mention_not_allowed`. A replayed `POST` doesn't reach `insertNote`, and its `matches` compares only the title and body, not `newRelationships`: decide whether that is enough.
- **Open:**
   1. Direct mentions (a Sneak Peek Link in the content) will be Tiptap nodes, not marks. The editor lesson defines the node, and `extractRefs` then reads its `relationshipId` too.
   2. The editor creates a note on New (empty body, a default title from `packages/copy`), so its marks always arrive in a `PUT`; it must also handle notes that were never edited. The API keeps the 422 for a create with an unknown mark, and segment 5's `newRelationships` covers API clients.
   3. Close-out (Pratik, 2026-12-21): "attached" is not a kind of mention. Remove the three-kind wording from `07-glossary/mention.md`, the Synergy relationships PRD (lines 81, 84, 113), `mentions-and-link-lifetime.md` (D67's text through a dated amendment, lines 24 and 48) and `anchors-survey.md` (lines 119, 128). Segment 6 fixes the comment on `relationships_live_check`.

### Segment 5: Links from content

**Model:** Opus 5.6, medium. **Brief step:** 4.

**Goal:** a save that carries a new mark also declares the link, and Synergy creates it, mentioned and not attached, before the comparison runs. A repeated declaration is a replay.

**Read first:** segment 4's Handover; `src/repository/relationships.ts` (`createRelationship`, `requireLiveEnds`, `requireActiveRelationshipType`); `src/api/relationship-replay.ts` and its test; `src/api/create-relationship.ts` (how it reads `linkableTypes` and `enabledFeatures`); `src/repository/entity-refs.ts`; `apps/app/src/app/api/synergy/relationships/route.ts` (the factory pattern).

**Decide first:**

- **How a create from content reuses the create path.** Recommended: `createRelationship` gets `held: 'attached' | 'mentioned'` (default `attached`), which sets the two flags on insert; the checks, snapshot, cycle check and event stay one code path. Not a copy of the insert in `entity-refs.ts`. `held: 'mentioned'` with `type: 'superseded-by'` throws (a bug: the schema already refuses it).
- **Where the replay rule lives.** Recommended: `matchesContentCreate(existing, request)` in `api/relationship-replay.ts`, beside the three rules there, with unit tests (decision 5).
- **How the note routes get the linkable types.** Recommended: `createCreateNoteHandler(linkableTypes)` and `createSaveNoteHandler(linkableTypes)` in the notes package; the app's two note routes pass `LINKABLE_TYPES` from `@sidekick/features-registry/server`, as Synergy's relationship routes do. `enabledFeatures` comes from the guard, as in `create-relationship.ts`.

**Steps:**

1. `src/api/relationship-replay.ts`: `matchesContentCreate`; unit tests in `relationship-replay.test.ts`.
2. `src/repository/relationships.ts`: `held` on `createRelationship`.
3. `src/repository/entity-refs.ts`: before the comparison, for each new link: refuse an id that is not in `refs.relationshipIds` (`relationship_not_mentioned`); replay or `id_in_use` for an existing id; else `createRelationship` with `fromId: entityId` and `held: 'mentioned'`. The comparison then sees the new rows already `mentioned`, and writes nothing to them.
4. Notes: the two handler factories; `apps/app/src/app/api/sandbox/notes/route.ts` and `[id]/route.ts` pass `LINKABLE_TYPES`; `notes.test.ts` builds the handlers with the notes package's `LINKABLE_TYPES`.
5. `note-mentions.test.ts`, the new-link cases of step 7: a save with a mark and a new link creates it `mentioned: true, attached: false`, with `relationship.created`; a later save without the mark tombstones it, with `relationship.deleted`; the same save again with the new baseline is a replay; a new link with an id in use by another row answers `id_in_use`; a new link with `fromId` answers 400; a new `superseded-by` link answers 400; a new link without its mark answers `relationship_not_mentioned`; a new reference that closes a loop answers `cycle`; a new link to a note the caller can't see answers `not_found`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only` and `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`.
- The standard Verify above.

**Handover (segment 5):** done 2026-12-22 on `feat/synergy/save-mentions`.

- **Counts:** integration core 43, synergy 195, sandbox-notes 34 (23 + 11), sandbox-tasks 11; unit synergy 146 (137 + 9). No migration.
- **Built:**
   - `matchesSoloCreateFromContent(existing, request: SoloCreate)` in `src/api/relationship-replay.ts`: a live solo with the same ends, type and label, attached or not. `matchesSoloCreate` is now `existing.attached && matchesSoloCreateFromContent(…)`.
   - `createRelationship` takes a required `holder: 'attached' | 'mentioned'` and writes both flags from it. The handler for `POST /relationships` passes `attached`.
   - `saveEntityRefs` takes `newRelationships`, `linkableTypes` and `enabledFeatures`, all required. The private `createRelationshipsFromContent` runs first: 422 `relationship_not_mentioned` for a link with no mark, then `createOrReplay` for each link, 409 `id_in_use` for anything else under the id. The marks check and the comparison follow, unchanged.
   - Notes: `createCreateNoteHandler(linkableTypes)` and `createSaveNoteHandler(linkableTypes)` replace `createNote` and `saveNote`; the app's routes pass `LINKABLE_TYPES` from the registry. `updateNote` now sits beside `insertNote`, and both handlers run in the same order: entity, note, refs.
- **Tests (by the coach):** 9 unit tests for the replay rule; 11 integration tests in `note-mentions.test.ts`, through the guarded routes: this segment's step 5, one declaration sent twice in one save, a link attached since, a refused save that keeps nothing, and a `POST` with a new link, repeated and with another target. Seven planted mistakes each fail at least one test.
- **Decisions and departures:**
   - A repeated note `POST` compares its new links too. A mark holds only the link's id, so two bodies can be equal while the links differ. `createNote`'s `matches` stays title and body; the handler calls `saveEntityRefs` after `createOrReplay`, for a new note and for a replay, and the rule for new links refuses the difference (409 `id_in_use`). Cost: a late retry answers 409 if the link changed or was deleted since, as it does when the body changed.
   - The brief's order "refusals first, writes after" no longer holds for the marks: the new links are written before the marks are checked, and the rollback (D268) undoes them.
   - `holder`, not `held` (the glossary word from segment 3), and required, with no default (Pratik: nothing defaulted silently).
   - No throw for `holder: 'mentioned'` with `superseded-by`: the schema refuses the type, and a first supersede without `confirm` is refused in `createRelationship`, so no route reaches the branch.
   - `matchesSoloCreateFromContent`, not `matchesContentCreate`: the old name read as if it compared the note's content.
   - The split of `updateNote` was Pratik's request.
- **Q&A:**
   1. Can a sentence in the text carry a `superseded-by` link? Yes, but the save doesn't create it (D293 stands): the editor sends `POST /relationships` with `confirm`, then saves the note with the mark. The link is attached and mentioned, so deleting the sentence never reactivates the note, and the confirmation never blocks an autosave.
   2. Is every mentioned link also attached? No. Every other type is created by the save, with `attached: false`, so it goes when its mark goes.
   3. Does a second mention of R get compared? No. A mark is only an id; the server compares only when `newRelationships` names an id that exists.
   4. How does a user repoint a link? Not by changing R (`toId` can't change): the client declares R2 to the new target and marks it, and R loses its mark.
- **For segment 6:** `save` and `putNote` in `note-mentions.test.ts` take `newRelationships` as their last argument.
- **Open:** split `saveTask` into `updateTask` and its handler, as `updateNote`. Not in the backlog: a small refactor PR does it after the code PR merges and before the close-out (Pratik, 2026-12-22). The close-out adds B32 to the agent guide's list.

### Segment 6: The scenario tests and the exit check

**Model:** Opus 5.6, medium. **Brief step:** 7.

**Goal:** every case in step 7 has a test, CI is green, and the code PR is open.

**Read first:** every Handover above; `note-mentions.test.ts`; `cycle-graphs.test.ts`.

**Steps:**

1. Map each case in step 7 to a test that exists, and list the gaps. Expected gaps: a link mentioned from both ends stays one relationship and closes no cycle (the source declares it, the target saves a mark with the same id); the outbox order for one save that creates one link and tombstones another.
2. Write the missing tests in `note-mentions.test.ts`.
3. Remove what the lesson made false in code comments (for example, `relationships.mentioned`'s comment in `db/schema/relationships.ts`, and the save route's doc comments).
4. Open the code PR from `feat/synergy/save-mentions` with the Handovers' summary. The exit check is step 7 green in CI.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`: record the final counts per package in the Handover.
- The standard Verify above, and CI green on the PR.

**Handover (segment 6):** done 2026-12-22 on `feat/synergy/save-mentions`. The code PR is open.

- **Counts (final):** integration core 43, synergy 195, sandbox-notes 36 (34 + 2), sandbox-tasks 11; unit synergy 146. No migration.
- **Step 7, case by case.** `note-mentions.test.ts` unless another file is named:

   | Case                                                             | Test                                                                                                                              |
   | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
   | A mark with a declared link creates it; losing the mark tombstones it | "creates a link held only by its mark, and tombstones it when the mark goes"                                                 |
   | An attached link survives losing its mention                     | "marks an attached link mentioned, and unmarks it when the mark goes"                                                             |
   | Someone else's link is refused                                   | "refuses a mark on a link it cannot see, an unknown id, or a link with no end at the note"                                         |
   | The same save twice changes nothing                              | "writes no relationship and no event when the same save comes twice", and the same for a declared link                            |
   | Mentioned from both ends: one relationship, no cycle             | **New:** "keeps one reference when both ends mention it, and closes no cycle"                                                     |
   | The target still shows the tombstone                             | "keeps the target's mark on a link its source no longer holds"                                                                    |
   | A source mark on a member is refused                             | "refuses a source mark on its own list's member (D290)"                                                                           |
   | A target mark on a member changes no flag                        | "accepts a target mark on a member and leaves the member's flags alone"                                                           |
   | An unattached list that loses its mark takes its members         | "tombstones everything one save lets go in one batch, a list with its members"                                                    |
   | A declared link with another source, or `superseded-by`          | "answers 400 for a new link with a `fromId` or the type `superseded-by`" (decision 3: a 400, not a 422)                           |
   | Mixed loop succeeds                                              | `cycle-graphs.test.ts`, "supersedes an entity that its replacement derives from"                                                  |
   | A two-way supersede answers `cycle`                              | `supersede.test.ts`, "is refused with cycle, before any confirmation is asked"                                                    |
   | A loop of other references answers `cycle`                       | `create-relationship.test.ts`, "refuses a reference that would close a loop, whatever the two types"; from a save, "refuses a new reference that closes a loop" |
   | The outbox events                                                | **New:** "records the save, the new link, then the removed link, when one save swaps them"                                        |

- **Built:** the two new tests (by the coach). Three planted mistakes (a target's save writes `mentioned`; the refs are saved before the entity; a removal records no event) each fail at least one of them.
- **Comments corrected:** `mentioned` and `relationships_live_check` in `db/schema/relationships.ts` name the two holders, not "kinds of mention"; a typo in `deleteRelationship`'s doc comment. The routes' doc comments were already right.
- **For the close-out:** the close-out lists in the Handovers of segments 1, 2, 3, 4 and 5 all stand; nothing new here.
