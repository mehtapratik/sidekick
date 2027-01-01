---
publish: true
id: plan.phase-3.lesson-14-synergy-refactor
title: "Synergy Lesson 14: Review and Refactor"
created: 2027-01-01
updated: 2027-01-01
kind: plan
version: 1.0.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - architecture
   - api
status: completed
---

> **Lesson 14 of 14 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|lesson 13]]. Next: [[04-phases/03-synergy/01-checkpoint-3a/00-brief|Checkpoint 3a]].

**Why this lesson exists:** after lesson 13 Pratik stopped to read all of the code before 3b. The reading gave a list of 27 ideas. Pratik decided each one, and agents made the changes on 2026-12-30 and 2026-12-31. Almost every file of Synergy moved. So the walkthroughs of lessons 3 to 12 name paths that do not exist any more, and a reader who follows them has different code from this repo. This lesson closes that gap: it brings the code of lesson 13 to the code of today.

**What changes:** the shape of the code, and a small part of its behaviour. The tables do not change, except for two policies of core. The API changes in six points, which the table below names.

**Learning payoff:** how to review your own code before others copy it; how to decide a list of ideas one by one; vertical slices; an endpoint as data in place of a function; one context in place of four loose parameters; how to give an agent a brief that it can follow, and how to check its work.

## How to use this lesson

| You want to | Read |
| --- | --- |
| See what we did and why, with each prompt | [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough\|The walkthrough]] |
| Give the same work to your own agent | The walkthrough, with the [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs\|agent briefs]] |
| Find a function that an old lesson names | [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved\|Where the code moved]] |
| Write the final code yourself | Parts 1 to 6: [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved\|moves]], [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/05-code-core\|core]], [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/06-code-synergy-entities-and-tags\|entities and tags]], [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/07-code-synergy-relationships\|relationships]], [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/08-code-features-routes-and-lint\|features, routes and lint]], [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/09-code-integration-tests\|integration tests]] |

## The rules that came out of it

| Rule | In one sentence |
| --- | --- |
| [[D331]] | When the rows of one table have different shapes, the type is a union on the column that names the shape |
| [[D332]] | Code lives in the smallest folder that holds all its users: one folder for each noun, one file for each operation |
| [[D333]] | Every endpoint is a definition, not a function |
| [[D334]] | An expected failure is thrown, from any depth |
| [[D335]] | A function that writes takes the context first; a function that only reads rows takes `tx` |
| [[D336]] | A request that only reads sees one moment of the database and cannot write |
| [[D337]] | A feature creates with `createEntity` and saves with `saveEntity`, and each call requires `refs` |
| [[D338]] | An editor never saves a note that it could not read |

## The list: 27 rows and their results

| Row | Idea | Result | Where |
| --- | --- | --- | --- |
| 1 | `Relationship` as a union on `role` | Done | [#115](https://github.com/mehtapratik/sidekick/pull/115) |
| 2 | Rename "state" to "availability" | Done, and the field moved into `relatedEntity` | [#116](https://github.com/mehtapratik/sidekick/pull/116) |
| 3 | One test helper for the linkable types | Settled by 14 and 16 | [#118](https://github.com/mehtapratik/sidekick/pull/118) |
| 4 | Share the check of a route id | Settled by 16 | #118 |
| 5 | The route policy repeats on each route | The lock follows the HTTP method; lint finds a route without its `feature` | #118, [#121](https://github.com/mehtapratik/sidekick/pull/121) |
| 6 | `requireScope` has no user | Keep it for API keys; its comment says so | #121 |
| 7 | Twelve route files pass the linkable types | Settled by 14 and 16: the registry binds them once | #118 |
| 8 | The log stops at the guard | `api.request` names the error code | #121 |
| 9 | `withRLS` beside `withApiGuard` | No rename; the coding standards get a rule for acronyms | #121 |
| 10 | The RLS policy is written by hand | One helper in core, and two policies corrected | #121 |
| 11 | `@sidekick/core` sounds like Core Drive | No rename; Core Drive gets a clear name in Phase 6 | no change |
| 12 | Vertical slices | Done | [#117](https://github.com/mehtapratik/sidekick/pull/117) |
| 13 | `repository/` imports from `api/` | Settled by 12 | #117 |
| 14 | Four values go through every function | One `SynergyContext` | [#120](https://github.com/mehtapratik/sidekick/pull/120) |
| 15 | Code in the wrong folder | Settled by 12 | #117 |
| 16 | The same steps in each handler | One endpoint definition | #118 |
| 17 | A link mark without an id removes the link | Such a save answers 400; the editor has a rule too | #121, [#119](https://github.com/mehtapratik/sidekick/pull/119) |
| 18 | One read can show two moments | Each `GET` runs in one read-only snapshot | #121 |
| 19 | A replay gives the old answer | Keep it, and say it in the docs | #119 |
| 20 | Two replay checks differ | Close: no retry reaches that case | no change |
| 21 | Migration `0023` has no count | Close: only dev data can have the case | no change |
| 22 | No event for a changed mention | One sentence in the docs | #119 |
| 23 | A feature can forget a call | `createEntity` and `saveEntity` | [#122](https://github.com/mehtapratik/sidekick/pull/122) |
| 24 | What did the old version say? | Taxila stores the text of each version | #119 (plan) |
| 25 | No backup | Backlog B42, before the first real note | #119 (plan) |
| 26 | Costs inside a request are not visible | With row 8; the rest waits for a slow request | #121 |
| 27 | The MVP page is too wide | One sentence and a link to [[D321]] | #119 |

## What a client of the API sees

Nothing else changed in a response.

1. A `PATCH` of a list answers the list with its `members`, as `GET` and `POST` do (#115).
2. The field `state` of a listed relationship is now `relatedEntity.availability` (#116).
3. The guard answers `{ "code": "feature_disabled" }`, with no `error` text and with lowercase codes (#121).
4. A save whose text has a link mark without an id answers 400 (#121).
5. A query key that a client sends two times keeps its last value, not its first (#118).
6. A `GET` that writes by mistake fails with 500 (#121).

## Out of scope

The final look of Pratik at Synergy, and the pull request that can come from it. Screens, the editor and lists in the UI are 3b.
