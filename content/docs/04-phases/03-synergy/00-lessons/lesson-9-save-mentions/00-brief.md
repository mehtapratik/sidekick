---
publish: true
id: plan.phase-3.lesson-9-save-mentions
title: "Synergy Lesson 9: Save Call, Mentions"
created: 2026-11-01
updated: 2026-12-20
kind: plan
version: 1.4.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
status: planned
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
7. **Prove it.** Integration tests through the note routes: a save that adds a mark and declares the link creates it, mentioned and unattached; a later save without the mark tombstones it; a link that is also attached survives losing its mention; a save that mentions someone else's link is refused; re-sending the same save twice changes nothing the second time; a link mentioned from both ends stays one relationship and creates no cycle; removing the source's last mention leaves the target's mentions showing the tombstone ("No longer linked"); a source mark with a member's id is refused; a target mark on a member is accepted and leaves `mentioned` unchanged; a save that drops the last mark of an unattached list tombstones its members in the same batch; a declared link whose source is another entity is refused; a declared `superseded-by` link is refused (400); B `derived-from` A, then A `superseded-by` B succeeds (mixed loop); A `superseded-by` B, then B `superseded-by` A answers `cycle`; a loop of other references still answers `cycle`; the outbox shows created, cited and deleted events as expected.

**Exit check:** step 7 green in CI.

**Unit-test candidates:** `extractRefs` on hand-written Tiptap JSON.

**Out of scope:** anchors and block ids (lesson 10), the editor and its marks UI (Phase 4 or 5, decided at Checkpoint 3a).
