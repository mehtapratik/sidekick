---
publish: false
id: notes.phase-3.lesson-8
title: "Synergy Lesson 8 Notes: Lists and Supersede"
created: 2026-12-19
updated: 2026-12-19
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - api
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/00-brief]]"
---

These notes record what lesson 8 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/01-walkthrough|the walkthrough]]. The lesson ran as six segments, each in a fresh session, and shipped as [sidekick#90](https://github.com/mehtapratik/sidekick/pull/90).

## Mental models

- **Make the bad row impossible, not checked.** A composite foreign key `(parent_id, from_id, type, parent_role) → (id, from_id, type, role)` means a member's source and type always equal its list's, and its parent is always a list. No code path can forget the check, and a test that inserts raw SQL proves it ([[D285]]).
- **A foreign key needs a unique target.** Postgres lets an FK point only at columns that are unique together. `UNIQUE (id, from_id, type, role)` is wider than the primary key, so it can never refuse a row the primary key accepts.
- **MATCH SIMPLE skips a null.** A composite FK is not checked when any of its columns is null. A solo row (`parent_id` null) is never checked by the FK, and a member with a null `type` would skip it. That is why `type` is NOT NULL.
- **A generated column is a constant you cannot write.** `parent_role` is `CASE WHEN parent_id IS NULL THEN NULL ELSE 'list' END`, stored. With a real column, a client could write `member` into it, and the FK would then accept a member as parent; only an extra CHECK would stop it. A generated column cannot be written at all.
- **Copies on purpose.** Each member stores the list's `from_id` and `type`. Every reader of edges (cycle check, roll-up, staleness, backlinks) then reads a member as a plain edge, with no join and no `role` filter. The FK keeps the copies equal.
- **Fractional keys write one row.** An integer position renumbers every row after an insert. A key between two keys (`a0V` between `a0` and `a1`) touches only the new or moved row ([[D286]]).
- **Collation is part of the order.** The default collation sorts like a dictionary (`a` < `B`); the keys need byte order (`B` < `a`, `Zz` < `a0`). Without `COLLATE "C"`, `ORDER BY position` returns a wrong order and no error.
- **The server makes the key.** The client says where (`after: id | null`, or nothing for last). A client never sends a key, so two clients cannot invent conflicting ones.
- **Decide in a pure function, again.** `findRelationshipNeighbourPositions`, `createMovedRelationshipPosition`, the replay rules and the update plan are pure and unit-tested. The repository reads, calls them, writes and records ([[D276]]).
- **"Nothing changed" falls out of the key.** A member already in the asked place keeps its key, the plan sees no change, and a repeated move writes nothing ([[D272]]).
- **Refused, nothing written, is a 4xx.** A confirmation is a 409 `confirmation_required` with the facts the client must show (`referencedBy`). The error response rolls back the transaction ([[D268]]), and the same request with `confirm: true` does the work ([[D288]]).
- **One owner per status.** While an entity is superseded, only its `superseded-by` links move its status. The status `PATCH` answers `entity_superseded`, and a retype to or from `superseded-by` answers `type_fixed` ([[D289]]).
- **400, 422, 409.** 400: the request alone is wrong (a zod schema could refuse it). 422: a well-formed request that a rule over stored data or the row's role refuses. 409: a conflict with a row's state, where a new read can change the answer. One code has one body ([[D287]]).

## Pratik's questions

**Planning**

- *Does a member store its list's id in `from_id`?* No. `from_id` is the source entity, as on the list row. The list's id goes in `parent_id`.
- *Why not store the list's id in `to_id` and drop `parent_id`?* The member would lose its target, `to_id`'s FK to `entity_index` would have to go, and every query that reads `to_id` as "the target" would need a `role` filter.
- *Must every member of a `cites` list be `cites`?* Yes, and the composite FK enforces it with no code.
- *Why move members?* [[D91]]: the order is the list's meaning.
- *Why not numbers like 0.5, 0.25?* A float keeps about 52 binary digits, so about 50 inserts at one place make a midpoint equal a neighbour. String keys grow by one character instead. Postgres `numeric` works but moves the midpoint math into SQL.

**Segment 1**

- *Why the UNIQUE on four columns?* The composite FK points at the same table, and Postgres allows an FK only to columns that are unique together.
- *What stops a member as a parent, with `parent_role = 'member'`?* With a real column, only a CHECK. With a generated column, the value cannot be written. That is why the generated column was chosen.
- *A separate table for members?* Rejected. It does not remove the "parent must be a list" problem, and every reader of edges would need a `UNION`.
- *Lists as a `relationship_groups` table* (a list is a grouping, not a relationship; `relationships` would hold only solos and members with a `group_id`)? A valid design, rejected for now; see "The named alternative" below.
- *Why is `type` NOT NULL?* MATCH SIMPLE: shown with temp tables in the concept lesson.

**Segment 2**

- *Should the position helper be a generic utility?* No, not yet. A generic helper waits for the third case ([[D276]]). The collation rule belongs to the `relationships.position` column, and `@sidekick/core` is server code that `apps/www` may not import ([[D258]]). Move it when a second feature orders rows (a project's tasks, a drag-to-reorder UI in Phase 4), and then drop the `Relationship` prefix.
- *Why `id` and `toId` in a list's members, and not `fromId`?* `id` is made by the client, so a retry is safe ([[D272]]). `toId` is the target. `fromId` is on the list once; the server copies it and the `type` into every member.
- *Names:* Pratik proposed `positionRelationshipBetween`; the code uses `createRelationshipPositionBetween` ([[D273]]: these build a value).

**Segment 3**

- *Router in the repository or in the handler?* The handler. It already switches on `role`, because find, match and body differ per role. The repository keeps three verbs with exact return types.
- *Can members mix types?* No. One list has one `type`, and the list's kind decides the cycle check for every member.
- *A repeated list create with other members or another order?* 409 `id_in_use`. The server keeps no copy of the earlier request; it compares the request with the rows now.
- *400 or 422, and should core change?* See "400, 422, 409". Core keeps `validation_failed` as a 400 with `issues`.
- *Why can a missing insert only mean "id taken"?* `onConflictDoNothing({ target: relationships.id })` skips only a primary-key conflict; every other constraint and RLS still throw. It holds while no `BEFORE INSERT` trigger returns NULL (there is none).
- *Why read the members back after the insert?* `RETURNING` does not promise the order of a multi-row insert, and `listMembers` is the one definition of list order.
- *Why `undefined` and `null` for `after`, not the id of the first or last member?* "First" has no id. "Last" as an id is wrong in a race (two tabs) and does not exist for an empty list.
- *Optional `members` on a read?* A client that checks `role === 'list'` must still check `members`, the same problem as the optional target fields. A partial fix would add a third pattern: backlog B29.
- *Name of the read:* `getLiveRelationshipDetail` and `RelationshipDetailRows`, not `getRelationshipWithMembers` (members do not always come).

**Segment 4**

- *Is `<` on strings the Unicode order?* Nearly. JavaScript compares UTF-16 code units; Postgres `"C"` compares bytes. They agree for ASCII, and the keys use only `0-9A-Za-z`.
- *Move the updated-fields type to `contracts/`?* No. It is the shape of a stored event, owned by `outbox.ts`.
- *What is `retypesFixedType`?* A member's type is its list's type, and the FK refuses a retype. The flag gives a clear 422 before the FK throws.
- *Why does `onlyMoves` skip the entitlement check?* A move changes no end. A user who lost a feature can still reorder members that point at its entities. The write and the event still happen.

**Segment 5**

- *Supersede from the target side, with `supersedes`?* No. `supersedes` is the inverse label only, and `type: 'supersedes'` is 404. From B's page, "B supersedes A" sends `{ fromId: A, toId: B, type: 'superseded-by' }`.
- *A second successor?* No confirmation: the entity is already superseded. Removing one of two keeps `superseded`; removing both sets `active`, also when it was `deprecated` before (B28).
- *Is an error the right way to ask for confirmation?* Yes. A `200 { requiresConfirmation }` lies to `res.ok`, to retries and to logs. A preview endpoint cannot replace `confirm`, because the server must not trust that the client showed the warning. `428 Precondition Required` is for conditional headers.
- *A list of the referencing entities instead of a count?* Later, as its own paged read with the entitlement check (B30). Not in the 409 body.
- *`readonly code` in a constructor?* A parameter property: a modifier (`public`, `private`, `protected`, `readonly`) declares and assigns the field. A bare parameter does not.
- *A user's note on a status change?* Not in `reason`, which is provenance of the last write. It would need a log like `version_log`'s `changeNote`. Pratik: not important, no backlog item.
- *Why is `status` a separate parameter of `markEntityStatus`?* The public `markEntitySuperseded` and `markEntityActive` fix the status by their names; a field in the payload would let a caller pass the wrong one.
- *Count the successors instead of a `limit(1)` lookup?* No. The question is "is any left".

**Segment 6:** none.

## The named alternative: lists as groups

Pratik proposed a `relationship_groups` table in segment 1: a list is a grouping, not a relationship, so `relationships` would hold only solos and members, each member with a `group_id`. It is a valid design. It was rejected for now because:

- A mention points at the list ([[D65]]), so the group would need `attached`, `mentioned` and the anchor columns, and lesson 9's mention reconciliation would branch on two tables.
- It reverses [[D65]], [[D277]] and the brief's decisions 1, 4, 5 and 6.

**Revisit when** more than one or two queries need a list-specific branch, or when a group must exist with no mention. The brainstorm on how users link lists (before lesson 9) is the first chance.

## Corrections and findings

- **drizzle-kit orders the FK before its UNIQUE.** The migration failed with `there is no unique constraint matching given keys`. One line was moved in the unapplied `0019`. The same trap waits for any migration that adds an FK to a new unique key in one go.
- **The brief said Drizzle cannot generate an FK on a generated column.** It can, and Postgres accepts it.
- **`fractional-indexing` does not refuse swapped neighbours.** It returns a key for `('a1', 'a0')` and throws only for equal keys, with an empty message. Our guard throws for both.
- **The solo replay rule matched a member.** Before segment 3, a member with the same ends and type would replay as a solo create. The rule now also requires `role === 'solo'`.
- **A `PATCH` on a list threw a plain `Error` (500)** from segment 1 until segment 4, because `requireAllowedChange` needed a target.
- **Two paths remove a link.** `DELETE` and `PATCH { attached: false }`. Both must cascade to the members and both must mark the source active after the last `superseded-by`. Segment 4 and segment 5 each found the `PATCH` path missing in the brief.
- **A planted bug proves each test** (every segment): listed in each segment's Verify in the walkthrough.
- **Naming rule (Pratik, 2026-12-17):** a type tied to the database ends in `Row` or `Rows`, composites included ([[D284]]).
- **Who typed what:** Pratik typed segments 1 to 5. The coach wrote the segment 6 scenario file and the backlog items B27 and B28 at Pratik's request.

## Decisions

| ID | Page | Decision |
| -- | ---- | -------- |
| [[D284]] | [[08-ai-coding-harness/architecture-invariants\|Architecture Invariants]] | A database-tied type ends in `Row` or `Rows`; a contract type has no suffix |
| [[D285]] | [[03-system-design/functional-design/04-synergy/00-overview\|Synergy Overview]] | A list member is a complete edge, kept equal to its list by a composite FK |
| [[D286]] | [[03-system-design/functional-design/04-synergy/00-overview\|Synergy Overview]] | Positions are server-made fractional keys in a `COLLATE "C"` column |
| [[D287]] | [[03-system-design/functional-design/04-synergy/00-overview\|Synergy Overview]] | 400 for shape, 422 for a rule, 409 for state; a dedicated code per 422 refusal |
| [[D288]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | A confirm-then-act request answers 409 with details until it carries `confirm: true` |
| [[D289]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | While superseded, only `superseded-by` links move an entity's status |

## Open

- **Brainstorm 1, before lesson 9:** how users link lists. Can a reference or a mention target only the list, or its members too? If members can be referenced alone, their `attached` and `mentioned` may differ from the list's, so a list detach need not cascade. Downstream: lesson 9's mention reconciliation ([[D65]]). Option: delete a list but keep its members as solo links (B31).
- **Brainstorm 2, before lesson 9:** workflow-only relationship types. `superseded-by` comes from a supersede action, never from the link picker. `relationship_types.is_system` is true for `untyped` and `superseded-by`, and `GET /relationship-types` returns `isSystem`, so a picker can hide them. But today any client can `POST` a `superseded-by` (only `confirm` guards it). Decide before the 3b link picker whether the plain create refuses workflow types, and whether more such types will come.
- **B27** retype a list; **B28** the status a removed supersede returns to; **B29** `Relationship` as a discriminated union on `role` (decide at Checkpoint 3a); **B30** a read that lists the referencers; **B31** delete a list but keep its members.
- **`parseRouteId`:** the `z.uuid()` path-id check is in eight handlers.
- **`LINKABLE_TYPES`** is copied into eleven integration test files.
- **`listOutgoingReferences` sorts by `created_at, id`**: the members of one create share `created_at`, so their roll-up order is by id, not by position. The roll-up lists ids only, so this is stable and harmless.
