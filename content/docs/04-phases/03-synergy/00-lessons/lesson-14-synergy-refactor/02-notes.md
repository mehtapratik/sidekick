---
publish: false
id: notes.phase-3.lesson-14
title: "Synergy Lesson 14 Notes: Review and Refactor"
created: 2027-01-01
updated: 2027-01-01
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - architecture
   - api
   - ai-harness
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

These notes record what lesson 14 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to repeat it are in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|the walkthrough]]. The reading ran from 2026-12-26 to 2026-12-30, and the decisions and the code took two evenings (2026-12-30 and 2026-12-31).

## Mental models

- **A folder answers "who uses this?", not "what kind of code is this?".** With layers, one operation is in five folders. With slices, a file moves up only when a second user needs it.
- **An endpoint is data plus one function.** The data says what the endpoint takes and answers. Code that is data cannot skip a step or change the order of the steps.
- **A helper depends on memory, and a wrapper does not.** If a developer can forget it, one day somebody does. Use a type, a default or a lint rule, in that order.
- **A wrapper does only what needs no knowledge of the operation.** The lock follows the method. A replay needs the rows, so it stays in the operation.
- **A signature is documentation that the compiler checks.** `context` means "this writes, or it asks what the caller may see". `tx` means "this only reads rows". A hidden store tells you nothing.
- **A union removes checks.** With optional fields, each reader checks each field. With a union on `role`, one function checks a row as it leaves the database, and the compiler knows the rest.
- **An availability belongs to the entity, and not to the link.** A live link can point at a deleted plan.
- **A transaction is not one moment.** In `READ COMMITTED`, each query sees what is committed when that query starts. So two queries of one `GET` can show two moments. `REPEATABLE READ` gives one moment, and a read-only transaction at that level never needs a retry ([[D336]]).
- **Make the forgotten case a type error.** `refs: EntityRefsToSave | 'none'` costs one word for a task, and no feature can lose its links in silence ([[D337]]).

## Questions and answers

1. **What is the order in `withRLS`?** Open the transaction, set the user, take the lock, run the work, then commit or roll back. The lock key comes from the user setting, so the user must be first.
2. **What does `PERMISSIVE` do on our policies?** Nothing: it is the default, and each table has one policy. Permissive policies are joined with OR, and restrictive ones with AND.
3. **Is `@sidekick/core` the home of Core Drive?** No. Core has the guard, the database access, auth, entitlements and logs. Core Drive is a feature of Phase 6, and it gets a clear package name there.
4. **ETag, `Idempotency-Key`, `createOrReplay`: why three?**

   | Tool | Question that it answers | Who makes the value |
   | --- | --- | --- |
   | ETag | Did the data change since I read it? | The server, from the answer |
   | `Idempotency-Key` | Did you already do this exact request? | The client, for each attempt |
   | `createOrReplay` | Is there a row with this id, and is it what I would create? | The client, as the `id` in the body |

   Today each create has a client id or a natural key, so nothing needs the `Idempotency-Key` yet. It stays for ids that the server makes. An ETag saves no database work. It saves the bytes and the drawing of the screen, and it tells a page that something changed. Pratik keeps both as built.

5. **Why not a store for `tx`, `actor` and the rest?** A signature would not show what a function needs, each test must fill the store first, and a missing store fails at run time and not in the compiler.
6. **Why not one wrapper for each type (`withCreateHandler`, `withReadHandler`)?** The type decides almost nothing. Of 20 endpoints, 4 answer 201, 2 have an ETag, 3 replay and 1 reads an `Idempotency-Key`.
7. **Does each feature need its own wrapper?** No. `defineEntityEndpoint` is for endpoints that work with entities, in any feature, and `defineEndpoint` is for the others.
8. **Why is a contract not in the file of its operation?** The browser imports contracts. We tried it, and the build of the login page failed with 16 errors, because the browser then loads the database code.
9. **A link was made in the links panel. Does a save remove it?** No. The panel sets `attached`, and the text sets `mentioned`. A save changes only `mentioned`.
10. **I make a new note and open the links panel at once. How can the link exist before the note?** It does not. **New** creates the note at once with a default title, then the panel creates the link: `POST` the note, then `POST` the relationship.
11. **Does `contentSeq` not catch an old app?** No. It catches old content. An old app is the old JavaScript in an open tab. It loads the newest text and the newest `contentSeq`, but its editor does not know the new mark and shows an empty page. Its save has the right `contentSeq`, so the server accepts it. The editor must stop that save ([[D338]]).
12. **Should we cut types with `Pick`?** No, take the whole type. One exception: the whole value does not exist yet at that point. The exception is Claude's addition.

## Corrections

- The first answer on slices was to slice only `relationship` and keep the layers for the rest. Pratik refused two systems in one package, and that was right: a reader would need to know which system a file follows.
- The first answer on handlers was a set of helpers. Pratik showed that a developer can skip one or change the order. The wrapper replaced it.
- The review said that Taxila must accept an empty title. Lesson 9 had decided the opposite: each note gets a default title when it is created.
- Pratik proposed the name `ListedRelationshipRows`. It became `ListRelationshipDetailRows`, because "listed" means "it is in a list", and the type is the list.

## Working with agents

- Ask for a verdict on each row, with an example of what goes wrong. A row without an example was usually a row to close.
- A brief needs the reason for each rule. The worker found mistakes in the briefs because the reason was there.
- For a large move, write a script that proves that nothing changed, and read only the differences.
- Ask the worker for a list of the assertions that it changed, each with its reason. An assertion that is not on the list is a finding.
- The permission to merge named the pull requests. The docs pull request was not in it, so it waited for Pratik.

## Open

- Pratik's final look at Synergy, and the pull request that can come from it.
- Is a separate phase for relationships still necessary after this work? Decide when the final look ends.
- B42: a backup before the first real note.
