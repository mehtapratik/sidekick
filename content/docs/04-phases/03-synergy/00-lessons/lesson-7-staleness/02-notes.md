---
publish: false
id: notes.phase-3.lesson-7
title: "Synergy Lesson 7 Notes: Staleness Dots and the Roll-Up"
created: 2026-12-13
updated: 2026-12-13
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - api
   - etag
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-7-staleness/00-brief]]"
---

These notes record what lesson 7 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-7-staleness/01-walkthrough|the walkthrough]]. The lesson ran as five segments, each in a fresh session, and shipped as [sidekick#84](https://github.com/mehtapratik/sidekick/pull/84).

## Mental models

- **A snapshot beats a live join.** A reference stores the target's `version` and `revision` from the time the author last looked. "Did the target move?" is then one comparison, with no history to scan.
- **Derive the mark on read; never store it.** A stored mark must change every time a target saves, and every referencer's row would need a write. A derived mark is correct by construction. It costs one comparison per reference.
- **Two counters, two meanings.** `version` moves when the author flags a change (`changed`, urgent). `revision` moves on any other save (`edited`, standard). The counters are independent: a version save keeps `revision`. So the code checks the version first, and `changed` wins.
- **The mark belongs to the relationship, not to an entity.** It always says "the target moved past the snapshot". On the target's own `in` list, it tells the target's author that a note relies on it and has not seen the change.
- **Mark and attention are two fields.** The mark says what moved. Attention says how loudly to show it. A deprecated target gets attention `urgent` with no mark, because the counters did not move.
- **The API says "how much", the interface says "what colour".** The API returns `urgent` and `standard` ([[D283]]). A client in dark mode, an AI agent and a screen reader each map the level their own way.
- **No mark on what the caller cannot see.** A `locked` or `unknown` target gets no mark and no attention. An urgent dot would tell the reader that the target changed or was deleted.
- **One rule, one home.** The roll-up reads the references with one query. TypeScript decides each one. A second copy of the rule in SQL could drift, so it waits as backlog item B26.
- **A roll-up is a summary the list cannot give.** The list is paged (20) and loads when the links panel opens. The title dot needs one answer on every read. A client copy of the rule would drift, and every client (AI agent, MCP) would need its own.
- **An ETag names one representation.** The `GET` and the status `PATCH` both answer the same body, roll-up included, so the ETag from the `PATCH` is the one the next `GET` gives. The ETag is a hash of the whole response ([[D271]]), so a change that moves only the roll-up gives a new ETag.
- **A stable order is part of the contract.** The ids of the roll-up go into the ETag. An `UPDATE` writes a new row version elsewhere on disk, and an unordered query could then return the same rows in another order. That gives a 200 where a 304 was right. `ORDER BY created_at, id` fixes it, because `created_at` does not change on an edit.
- **Confirm what you saw.** The snapshot route takes the counters the author saw. The server moves the snapshot only while the target still has them (else 409 `snapshot_outdated`). Without the body, a confirm could clear a version the author never read.
- **PATCH or POST.** `PATCH` when the client sends the end state. `POST` for an action whose values the server decides. Once the request carries the counters, the snapshot route is a `PATCH`.
- **Decide, then act, again.** `decideSnapshotMove` is a pure function with three answers (`outdated`, `unchanged`, `move`). The repository function reads, checks, writes and records ([[D276]]).

## Pratik's questions

**Segment 1**

- *Rename `decide*` to `identify*`?* No. `decide*` is the named pattern of D276. A rename is its own change.
- *Should the staleness function compute `state` itself?* No. The list needs `state` on its own, and it hides `relatedEntity` content. Passing it in keeps the function free of the registry and the entitlements.
- *Rename `contracts/relationship-marks.ts` to `relationship-staleness.ts`?* No. The file defines the vocabulary, not the verdict.
- *Is ordering by a tuple fragile?* Yes, when the order lives in the shared contract. Now it is a local constant named for its order, and a test pins "urgent beats standard".

**Segment 2**

- *Which "state" does a list item carry?* The related entity's availability for this caller (`live`, `deleted`, `locked`, `unknown`), not the state of the relationship row. The name confuses. See the backlog note below.
- *Does `out` on a note list both its reference to a task and its association to a plan?* Yes, with each target as `relatedEntity`. Only the reference can carry marks.
- *Why do backlinks get marks when the task does not depend on the note?* See "The mark belongs to the relationship".
- *Does `decideRollUp` hold the task's id?* No. The roll-up holds relationship ids, from the entity's outgoing references only.

**Segment 3**

- *Why `POST` and not `PATCH`?* See "PATCH or POST". The request carries the counters, so `PATCH` fits ([[D272]]).
- *Do `from` and `to` in the event payload prevent the race?* No. The request does (409). The payload is history.
- *Does the relationship row have a race of its own?* Two tabs: `withUserLock` runs them one after the other, and the second finds the snapshot equal and writes nothing.
- *Should `OUTBOX_EVENT_KINDS` move to `contracts/`?* No. `contracts/` holds the vocabulary clients see. Only the schema and the payload types use the event kinds.
- *Why 404 for a malformed id, not 400?* Convention ([[D282]]). Postgres would throw on the cast. One answer for malformed, missing and foreign ids tells a caller nothing about which ids exist.

**Segment 4**

- *Does the roll-up hide edited references while an urgent one exists?* Yes in the roll-up. The list still shows each reference's own marks. Once the urgent one is confirmed, the next read rolls up to standard with the others.
- *How does a user resolve stale links?* One at a time with `PATCH .../snapshot`. "Still holds" is a judgement per link, and a confirm-all would clear an urgent dot unread. A batch route is possible later. Nothing asks for it.
- *Show dots on each link too?* Already the design: the list carries marks. Inline mentions get theirs from 3b's render data, after lesson 9's `mentioned` flag.
- *Reuse `createListRelationshipsHandler` for the query?* No. It is an HTTP handler, and `listRelationships` is paged and returns associations.
- *Why no `listIncomingReferences`?* Being cited does not make a target stale, and only the source's author acts. Counting incoming references is lesson 11's delete block, a different question.

**Segment 5:** none.

## Corrections and findings

- **Pratik wrote a single-pass `reduce` for the roll-up, then dropped it.** The `reduce` mutated an accumulator and leaked a `strength` field into the contract. Pratik asked for readability over the earlier `flatMap` and `sort` chain. The result is the local constant `ATTENTION_STRONGEST_FIRST` with `find`, `some`, `filter` and `map`. Readability beat D276's purity for one function. Pratik said the rules may be revisited when a chain is hard to read.
- **An existing test failed in segment 4 and found the status-route gap.** D271's test ("the `PATCH` answer carries the same new ETag a `GET` gives") failed once the `GET` carried a roll-up. Two ways to fix it were wrong: dropping the ETag from the `PATCH`, or giving it another ETag. The right fix: both routes answer the same body.
- **The ETag order bug was found by reasoning, not by a failing test.** A planted reorder is hard to make reliably in a test. The sort is the guard.
- **A planted bug proves each test.** Segment 2: always passing `row.relatedEntity` fails only the backlink test. Segment 3: removing the `unchanged` branch fails the first test. Segment 4: dropping deleted targets fails only the deleted test. Segment 5: a `readMovedSnapshot` that never returns a snapshot fails the retype scenario and the older retype test.
- **Roll-up ids: strongest level only.** The brief said "which links are the reason". A standard reference is not the reason for an urgent roll-up.
- **Steps became one functional unit each** (a function with its types and tests, across files), not one file each (Pratik, segment 1).
- **The coach wrote the segment 5 test file and handover** at Pratik's request.

## Decisions

| ID | Page | Decision |
| -- | ---- | -------- |
| [[D282]] | [[03-system-design/functional-design/04-synergy/00-overview\|Synergy Overview]] | A malformed path id answers `not_found`, like a missing or foreign id |
| [[D283]] | [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime\|Mentions and Link Lifetime]] | The API returns an attention level (`urgent`, `standard`), never a colour |

Not a datum: the rule "`PATCH` when the client sends the end state, `POST` for an action whose values the server decides". It refines [[D272]] and is written there in plain words.

## Open

- **Roll-up shape for 3b.** If a screen needs to highlight the standard references while an urgent one exists, the shape becomes ids per level (`{ attention, urgent: [...], standard: [...] }`).
- **B26:** the attention rule in SQL, when profiling asks for it. The roll-up now runs on every entity read and every status change.
- **`parseRouteId`:** the UUID check sits in seven handlers (rule of three is long passed). Candidate for its own small change.
- **`LINKABLE_TYPES` is copied into six integration test files.** Move it to `tests/helpers.ts`.
- **Rename `RelationshipState` to `RelationshipAvailability`** (field `availability`). Pratik to confirm the word. Its own PR and decision entry.
- **A self relationship** is allowed for association types (from lesson 6). Revisit in lesson 10.
