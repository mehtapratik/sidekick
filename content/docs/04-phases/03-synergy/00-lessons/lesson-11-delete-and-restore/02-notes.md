---
publish: false
id: notes.phase-3.lesson-11
title: "Synergy Lesson 11 Notes: Delete"
created: 2026-12-25
updated: 2026-12-25
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - database
   - entitlements
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief]]"
---

These notes record what lesson 11 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/01-walkthrough|the walkthrough]]. The lesson ran as one session over two evenings (2026-12-23 and 2026-12-24) and shipped as [sidekick#107](https://github.com/mehtapratik/sidekick/pull/107).

## Mental models

- **A delete is a guarded state change.** The row stays. The work is in the questions around it: whose entity is it, is it deleted already, who depends on it, and what goes with it.
- **Two directions.** Links **into** the entity can block the delete ("who depends on me?"). Links **out of** it go with it ("on whom do I depend?"). A delete never touches a link that another entity owns.
- **`USING` applies to the new version of a row too,** when the `UPDATE` has to read the table. A policy that hides deleted rows therefore refuses the act of deleting. RLS now answers "whose row is this?", and the query answers "is it live?".
- **An `UPDATE` that RLS hides is not an error.** It updates zero rows. A data migration on a table with RLS must be checked by reading the row.
- **The guard can't check what it doesn't know.** `withApiGuard` checks the feature of a route. A Synergy route serves every module, so the entity's own module is checked after its row is read ([[D324]]).
- **A different answer is a leak.** If a locked and deleted task answered 404 while a locked and live one answered 403, the answer would tell that the task was deleted. So the check reads tombstones and asks "locked?" first.
- **Refuse bad input on a write, degrade one item on a read ([[D327]]).** A write can say no to its caller. A read that says no takes 19 good links down with one old row.
- **An error that names each problem lets a client repair its request.** `404` stops autosave for good. `save_conflict` with the link's id lets the editor turn one mark into plain text and save again ([[D320]]).
- **A replay is not a conflict.** A link that exists needs no creating, so its deleted target does not matter to the save.
- **A table with no reader is only a cost.** `entity_mentions` was a third copy of a fact, written on every save.

## Pratik's questions

- *What is `unknown`, and should we throw?* On a write we do: `requireLiveEntity` answers 404. On a read, `unknown` is for a row that was valid when it was written, for example after a later release removes a provider. Pratik's worry was right in one point: `unknown` must show no more than `locked` does. The missing test was added, and the rule is now [[D327]].
- *`anchor_removed` exists, but `mention_removed` doesn't. Is that a gap?* No. A mark tells the source's author that the **target** changed without them. The author of B removes the words A cites: A's author must be told. A's author removes "@B" from A: they did it themselves. An entity that goes is already the state `deleted`.
- *`decideRelationshipState` gets `relatedEntity` as `target`, which is wrong for `direction=in`.* The call was right and the parameter name was wrong. It is now `entity`, of the type `LinkableEntity`.
- *`listRelationships` made me think of list relationships.* Right. "List" was a verb in one name and a role in another. It is now `getEntityRelationships`, renamed in a commit of its own.
- *Why a closure (`createRelationshipMapper`) at the callers that have one row?* It was not justified there. The closure exists so that a list reads all targets in one query. Callers with one row now use `readRelationshipBody`.
- *Doesn't the entity need a deletion batch id too?* Not now. The id groups many rows that one delete removed, and the entity is one row. The links with `from_id` = the entity and the reason `entity_deleted` are exactly the links that this delete took. Restore (B36) can add the column and fill it from that query. The overview said that the entity gets the id; it is corrected.
- *Should `removeOutgoingRelationships` call `countReferencers` itself, for safety?* No, because the two look in opposite directions. The real misuse would be a call for an entity that stays live, and a referencer check would not catch that. The protection is that `deleteEntity` is the only caller and `server.ts` does not export the function.
- *`deleteNoteHandler`?* Pratik's name, to match the other two handlers in notes. The tasks handlers then got the same ending.
- *After the repeated save, does tab A learn that the target is deleted?* Not from the save, which answers 200. It sees the state `deleted` when it next reads the note's links. There is no dot, because an `untyped` link is an association.

## Corrections and findings

- **A copied policy name.** The tasks policy was named `sandbox_notes_own_rows`. All tests passed, because a name protects nothing. `0002` was applied to the dev database already, so `0003` renames it ([[D280]]).
- **Two editor auto-imports were wrong.** `contracts/index.ts` got an import at the top that broke the typecheck, and `entity-refs.ts` imported from `../server`, the package's own entry point, which made a circular import.
- **2b gave a list row the state `unknown`,** because a list has no target. That was the coach's error. The state is now left out for a list.
- **A planted bug proves the check.** Without `requireLiveEntity` in the versions route, 4 of the 217 Synergy integration tests fail.
- **Two old test files had no linkable types.** They passed only because the routes did not check the entity's module.
- **The deploy order is the new code first.** `0022` drops a table that the old code writes.
- **Known gap:** a save that adds a member to a list that was itself unlinked answers 404 and not `save_conflict`. No screen makes lists in the MVP ([[D326]]).
- **Who typed what:** Pratik typed the production code of units 1 to 5. The coach wrote the tests, the two import corrections and unit 6 (the renames, the last tests, the comments and the PR).

## Decisions

| ID | Page | Decision |
| -- | ---- | -------- |
| [[D327]] | [[03-system-design/functional-design/04-synergy/00-overview\|Synergy Overview]] | An unknown entity is refused by a write and shown as `unknown` by a read |

The lesson built [[D308]], [[D309]] (the repeated delete), [[D310]] (`entity.deleted`), [[D314]], [[D320]], [[D324]] and [[D325]], which were agreed when it was planned (2026-12-23 and 2026-12-24). The next free datum is D328.

## Open

- **B36** (restore), **B1** (erasure, a prerequisite for the commercial launch), **B30** and **B32** (which entities block a delete) in [[backlogged-unplanned]].
- **The race between a delete and a new reference** is tested with two connections in lesson 13.
- **A delete dialog must not say "permanently"** while B1 is open. This is for the 3b and editor lessons.
- **`LINKABLE_TYPES`** is copied into more integration test files.
