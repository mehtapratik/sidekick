---
publish: false
id: notes.phase-3.lesson-12
title: "Synergy Lesson 12 Notes: Tags"
created: 2026-12-26
updated: 2026-12-26
kind: notes
version: 1.0.0
tags:
   - phase-3
   - synergy
   - database
   - api
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-12-tags/00-brief]]"
---

These notes record what lesson 12 taught: the mental models, Pratik's questions and their answers, the corrections and the decisions. The steps to reproduce it are in [[04-phases/03-synergy/00-lessons/lesson-12-tags/01-walkthrough|the walkthrough]]. The lesson ran as one session over two evenings (2026-12-25 and 2026-12-26) and shipped as [sidekick#110](https://github.com/mehtapratik/sidekick/pull/110).

## Mental models

- **An id is for a row that nothing else identifies.** A relationship needs a client id: the editor writes it into a mark before the save, and a note can link to the same task twice. A tag already has an identity, its name, and the pair of entity and tag identifies an application. A client id would be a second identity that can disagree with the first.
- **A repeat is safe when the database checks the end state.** `ON CONFLICT DO NOTHING` asks "is this tag on this entity?". It does not ask who sent the request, so a lost answer and two tabs are the same case.
- **An ETag is not an idempotency tool.** An ETag on a write means "only if nothing changed since I read it". A retry after a lost answer has to succeed after the change, so it needs the opposite.
- **A partial unique index is found by `ON CONFLICT` only when the statement repeats its `WHERE`.**
- **"In use" is derived, never stored.** A flag on the tag would have to be kept equal to its applications on every add, remove and delete. A query (`EXISTS`) cannot go wrong that way, and a wrong tag leaves the list when its last use goes.
- **A rule used in two queries is one function.** The list asks "is each tag in use?" and the rename asks "is this tag in use?". `selectLiveTagUses` takes a tag id or the `tags.id` column and answers both, so the two cannot disagree.
- **Two tables make a rename one write.** With the name stored on each entity, renaming a tag on 200 notes writes 200 rows.
- **An ETag that hashes the response invalidates itself.** A tag added, removed or renamed gives a new ETag with no code for it ([[D271]]).
- **`updated_at` and `edited_at` mean different things.** A tag is not the author's content, so it moves `updated_at` only, and a list of recent work does not jump.
- **Removing a tag needs the entity's entitlement, removing a link does not.** A link is visible from the end that the user can open. A tag is visible only on the entity, and a locked entity does not answer ([[D324]]).

## Pratik's questions

- *Should the client send the tag id and the application id, like every other id?* No. The rule is not "the client always makes the id". The rule is "a repeated request finds the same row" ([[D272]]). Tab A adds `deep-work` with the id `111`, tab B adds it with `222`. Only one live `deep-work` can exist, so the server ignores `222`, and tab B holds an id that does not exist. `version_log` already works this way.
- *What is the payload of `tag.renamed`?* Nothing: `Record<string, never>`. The event row has the kind and the tag's id. A reader reads the tag by id and gets the current name. The outbox is read across users, and a name is user content (`area:divorce`). A name in the payload could also be old by the time it is read.
- *Why `onConflictDoNothing` in `tag_applications`? Should we rely on the ETag or the idempotency key?* The conflict clause makes a repeat safe while the row is live, and neither of the two could replace it. An ETag refuses a retry that already succeeded. An `Idempotency-Key` covers one client that repeats one request. Two tabs send two keys, both requests run, the second insert hits the unique index and the user gets a 500.
- *Why a separate `createInUseCondition`? It works only where `tags` is in the `FROM`.* Half right. The hidden dependency was real, but moving the query into the call site would give the rename a second copy of the rule. The helper was changed to take the tag, so nothing depends on the outer query. It is now `selectLiveTagUses`.
- *Proposal 1: compare names without case, but store and show what the user typed.* The first half already holds, because `tagNameSchema` makes a name lowercase. The second half cannot be true for one shared tag: `ML` on note A, then `ml` on note B, and B shows `ML`. It needs a CHECK, a unique index on `lower(name)` and a sort on it. It can be added later with no change to existing data, so it is backlog B40 ([[D321]]).
- *Proposal 2: refuse a rename to a name that only an unused tag has.* The coach advised against it, and Pratik kept the agreed rule. There is no "delete tag" action, so the user could not free the name except by removing the other tag from every note and adding the new one again. The error would also name a tag that no list shows.

## Corrections and findings

- **A circular import.** `api/remove-tag.ts` imported `LinkableTypes` from `../server`, the package's entry point, which imports the file back. The fix is to import the file that defines the name ([[D275]]). `no-barrel-imports` checks only files named `index`, so it did not see it: backlog B41. The same mistake happened in lessons 6 and 11.
- **The cursor check was inverted.** `!cursor && !after` answered 400 to the first page and gave page 1 again for a bad cursor. The test of a bad cursor found it.
- **`listEntityTags` forgot that the tag can be a tombstone.** Each query asks for live rows, and a rename can make a tag a tombstone while its application is live.
- **A regex written as a string.** ``tag.name.match(`/^${name}$/i`)`` looks for the text `/ml/i`. A repeated rename then found the tag itself as the holder of the name and answered 409. Both names are lowercase, so `===` is enough.
- **A stray edit.** A `vi.mocked` replaced part of a comment in `packages/features/_sandbox/tasks/tests/helpers.ts`. `git restore` removed it.
- **A planted bug proves the check.** Without `requireLiveEntity` in the add handler, the 403 test and the 404 test fail.
- **A deleted entity's applications stay live.** `deleteEntity` was not changed. "In use" ignores deleted entities, so a tag that is only on deleted ones leaves the list, and a rename onto its name makes it a tombstone. The lesson 11 handover asked what happens to them; this is the answer, and B36 now has a note on it.
- **Who typed what:** Pratik typed the production code of units 1 to 4 and chose `createTag` as its own function. The coach wrote the tests (the name rule's unit test, the catalog entries and `tags.test.ts`), the import and cursor corrections, and unit 5 (the break-it check and the PR).

## Decisions

No new datum. The lesson built [[D328]] (add by name, in one call), [[D329]] (only tags in use are listed; a rename refuses a name that another tag in use has) and [[D330]] (the format of a name), which were agreed when it was planned (2026-12-25). The next free datum is D331.

## Open

- **B38** (the rest of tags), **B40** (show a tag as the user typed it) and **B41** (a lint rule for a package's own entry point) in [[backlogged-unplanned]].
- **B36** (restore): a restored entity must check that each tag is still live.
- **A race test of two tabs that add the same new tag** is not in lesson 13's steps. The user lock serializes them; add the test if wanted.
- **`LINKABLE_TYPES`** is copied into one more integration test file (`tags.test.ts`).
- **A screen for tags** and search by tag are 3b.
