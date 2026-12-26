---
publish: true
id: plan.phase-3.lesson-12-tags
title: "Synergy Lesson 12: Tags"
created: 2026-11-01
updated: 2026-12-26
kind: plan
version: 3.2.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
   - database
status: completed
---

> **Lesson 12 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief|lesson 11]]. Next: [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|lesson 13]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** tags on entities. A user adds a tag by its name, plain (`deep-work`) or `key:value` (`area:health`), and removes it. An entity's read shows its tags. The user can list the tags in use, and rename a tag once for every entity.

**Cut on 2026-12-24** (Pratik, [[D326]]): aliases, merge, deprecation, and tags on links. They are backlog B38. Example: with `ml` and `machine-learning`, a single user renames or removes one of them by hand.

**Implements:** the [[02-prd/03-features/01-synergy/03.prd.features.synergy.tags|tags PRD]] and [[02-prd/03-features/01-synergy/spec|spec]], and the overview's Tables (`tags`, `tag_applications`) and API ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]).

**Learning payoff:** a many-to-many table; one format rule that zod and a CHECK constraint share; a partial unique index as the target of `ON CONFLICT`; a create that is safe to repeat because of a natural key, with no client id and no `Idempotency-Key`.

## Handover from lesson 11

Lesson 11 ([[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/01-walkthrough|walkthrough]], [sidekick#107](https://github.com/mehtapratik/sidekick/pull/107)) left the repo like this:

- **An entity can be deleted.** `deleteEntity(tx, { id, provider, type, actor })` in `repository/entity-deletion.ts`: 409 `delete_blocked` with `referencedBy` while a live reference points at it, 200 with no write for a repeat. It tombstones the entity and its outgoing links (`removeOutgoingRelationships`). It knows nothing about tags, so decide what happens to the tag applications of a deleted entity.
- **One entitlement check for an entity that a route names:** `requireLiveEntity(tx, id, linkableTypes, enabledFeatures)` in `repository/entities.ts`. It throws `locked` (403) or `not_found` (404), and reads tombstones, so a locked and deleted entity answers `locked`. A handler that uses it is a `create…Handler(linkableTypes)`, and its route file passes `LINKABLE_TYPES`.
- **Removing without an entitlement.** An unlink needs none ([[D281]]), while [[D324]] says that a route which names a locked entity answers 403. Removing a tag names the entity.
- **A policy never has a `deleted_at` term.** It would refuse the soft delete itself ([[03-system-design/non-functional/security/row-level-security#Tombstones hidden|Row-level security]]). Each query asks for live rows. `createOwnRowsPolicy` already writes the right policy.
- **A data migration on a table with RLS can update zero rows with no error.** Read the row after you migrate.
- **An unknown entity** is refused by a write and shown as `unknown` by a read ([[D327]]).
- **No `entity_mentions` table** ([[D314]]), and `untyped` is an association ([[D325]]): 6 references and 7 associations are seeded.
- **Outbox:** `entity.deleted` is new. A new kind needs `OUTBOX_EVENT_KINDS`, `OutboxPayloads` and a migration for the CHECK.
- **Names.** Handlers end in `Handler`. `listRelationships` is now `getEntityRelationships`, `RelationshipListItem` is `EntityRelationship`, `RelationshipTarget` is `LinkableEntity`, and `requireLiveEnd` is `requireLiveEntity`.
- **Codes:** `delete_blocked` and `save_conflict` (409), each with a body schema in `contracts/errors.ts`.
- **Dev:** migrated through Synergy `0024`, sandbox-notes `0002`, sandbox-tasks `0003`. Tests: integration core 41, synergy 217, sandbox-notes 81, sandbox-tasks 14; unit synergy 197. A new table adds two tests to core's catalog.
- **Open:** B36 (restore), B1 (erasure), B30 and B32 (which entities block a delete); a save that adds a member to an unlinked list answers 404; `LINKABLE_TYPES` is copied into the integration test files.

## What the plan found in the first brief

1. **No route showed an entity's tags.** The first brief could add a tag, but no answer contained it.
2. **A wrong tag stayed forever.** Example: the user adds `dep-work`, sees the error and removes it from the note. The tag itself stays in `GET /tags`, and so in every suggestion list, because no route deletes a tag.
3. **One action needed three calls.** To add `deep-work` to a note, the client had to look for the tag, create it with an `Idempotency-Key`, and then apply it by its id. Two tabs that do this at the same time both try to create the tag.

## Decisions

Agreed with Pratik on 2026-12-25.

1. **A tag is added by its name, in one call** ([[D328]]): `POST /entities/:id/tags` with `{ name }`. The server creates the tag if the user does not have it yet. `POST /tags` goes away, and the `Idempotency-Key` with it. Example: the user types `deep-work` on a note and presses Enter. The client sends one request and does not need to know if the tag exists. A second identical request finds the tag on the note, writes nothing and gives the same 201. _Rejected:_ `PUT /entities/:id/tags` with the full set of names. Tab A adds `urgent`, tab B still has the old set and adds `home`, and `urgent` is lost.
2. **A tag is removed by its id:** `DELETE /entities/:id/tags/:tagId`. Example: a tab shows `ml`, and another tab renames it to `machine-learning`. The first tab can still remove it, because the id did not change. A tag of the user that is not on the entity answers 200 and records nothing; an id that is not a tag of the user answers 404.
3. **`GET /entities/:id` contains `tags`,** `[{ id, name }]` sorted by name. The ETag is a hash of the response ([[D271]]), so a new tag or a rename gives a new ETag with no extra code. Example: a note is open on two devices, and one adds a tag. The next "Page updated" check of the other one gets 200 with the new tag, not 304. A link that shows the entity as its other end gets no tags ([[D113]]).
4. **`GET /tags` lists only the tags in use** ([[D329]]): on at least one entity that is not deleted. Example: a note has the wrong tag `dep-work`. The user removes it and adds `deep-work`, and `dep-work` leaves the list by itself. A `DELETE /tags/:id` route is not necessary, and `deleteEntity` does not change. Pages hold 100 tags, sorted by name, with a cursor ([[D178]]).
5. **A rename works for a tag on any number of entities; only the new name can be a problem.** `PATCH /tags/:id` with `{ name }` changes one row, and every entity shows the new name. If another tag in use already has the new name, the answer is 409 `tag_name_in_use`. Example: 10 notes have `ml` and 5 have `machine-learning`. A rename of `ml` to `machine-learning` would make two tags with one name; to make them one tag is a merge (B38). By hand, the user removes `ml` from the 10 notes and adds `machine-learning`. If only an unused tag has the name, that unused tag becomes a tombstone and the rename continues. Example: the user removed `ml` from every note last month, and now renames `machine-learning` to `ml`. A refusal would name a tag that no list shows. The same name again answers 200 and writes nothing.
6. **A malformed name is 400 `validation_failed`, and `invalid_tag` goes away.** [[D287]] says that 400 is for a request that a zod schema can refuse, and a format is exactly that. The answer already names the field (`issues`), and the client shows the hint. Example: `deep work` is refused with an issue on `name`.
7. **The format** ([[D330]]): words of lowercase letters and digits, single dashes between them, one optional `:` between key and value, and at most 64 characters. Example: `-draft`, `draft-` and `deep--work` are refused, because tags that look alike are hard to tell apart. Capital letters become lowercase; nothing else is converted, spaces included. The format is not a protection against SQL injection or scripts; query parameters and React's escaping are.
8. **An entity can have two values of one key.** Example: a note on the price of a gym has `area:health` and `area:money`. A rule "one value for each key" would refuse a useful case.
9. **Adding or removing a tag moves the entity's `updated_at`, with the actor, and never `edited_at`,** as the PRD says. `edited_at` is for the author's content, so a list of recent work sorts by `edited_at`, and 30 old notes that get a tag today do not go to its top (Pratik, 2026-12-25). A repeat moves nothing. A rename writes the tag only, not its entities.
10. **The optional description waits** (B38). Nobody writes one in the first month, and a nullable column needs no data migration later. The keys that Sidekick ships (`domain`, `situation`) arrive with the first module that reads them.
11. **Three outbox kinds:** `entity.tagged` and `entity.untagged` (subject: the entity; payload: `tagId`), and `tag.renamed` (subject: the tag). No payload holds a name, because a name is user content. No event says "tag created": the first `entity.tagged` with a new `tagId` says it.
12. **A module that is off does not answer** ([[D324]]). To add or remove a tag on its entity is 403 `locked`. `GET /tags` and a rename name no entity, so they need no entitlement. Example: Tasks is off, and `area:health` is only on a task. The list still shows `area:health`: the tag belongs to the user, and the answer does not mention the task. Removing a link needs no entitlement ([[D281]]), but removing a tag does: a link is also visible from the end that the user can open, and a tag is visible only on the locked entity itself, which the user cannot open.

**Two tables, not one** (considered while planning). One table `entity_tags (entity_id, name)` is smaller, and "in use" would need no check. It was rejected: a rename would write one row for each tagged entity, and B38 and tag approval by the user (Phase 6) both need a record for the tag, which would then cost a data migration.

**One departure from a standing rule:** the server makes the ids of both tables. The name, and the pair of entity and tag, identify the row, so a repeated or late request finds it without a client id.

## The tables

- **`tags`:** `id`, `user_id`, `name`, timestamps, provenance, tombstone. A CHECK for the format and the length. A unique index on `(user_id, name)` over live rows.
- **`tag_applications`:** `id`, `user_id`, `entity_id` → `entity_index`, `tag_id` → `tags`, timestamps, provenance, tombstone. A unique index on `(entity_id, tag_id)` over live rows, and an index on `tag_id` over live rows (the tags in use, and search by tag in 3b).

Both use the delete model "tombstones visible", with the same policy and the same two triggers as `relationships`.

The name pattern: `^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)?$`

## The session

**One session, one branch, one code PR:** `feat/synergy/tags`. A fresh session on Pratik's Mac (Remote Control, folder `~/Projects/sidekick`), Opus 5.6, medium effort, with this prompt: "Run Synergy lesson 12. Follow lessons mode. Read the lesson 12 brief and only the files it lists." Open with the briefing, then coach one unit at a time. The close-out is its own session after the merge.

All commands run from the repo root, `~/Projects/sidekick`. **Integration counts at the start** ([sidekick#107](https://github.com/mehtapratik/sidekick/pull/107)): core 41, synergy 217, sandbox-notes 81, sandbox-tasks 14; unit synergy 197.

**Read first** (under `packages/platform/synergy/src/` unless another path is given): `db/schema/relationships.ts`, `db/schema/columns.ts`, `db/schema/outbox.ts`, `db/migrations/0014_relationships.sql` (its hand-written end), `repository/entities.ts` (`requireLiveEntity`), `repository/outbox.ts`, `repository/versions.ts`, `api/read-entity.ts`, `api/list-versions.ts`, `api/paging.ts`, `api/change-entity-status.ts`, `contracts/entity.ts`, `contracts/errors.ts`; `packages/platform/synergy/tests/integration/locked-entities.test.ts`; `packages/foundation/core/tests/integration/catalog.test.ts`; the route files in `apps/app/src/app/api/synergy/entities/[id]/`.

**Good to write yourself:** the two tables (unit 1), `applyTag` (unit 2) and `renameTag` (unit 4).

**Units:**

1. **The name rule and the tables** (decisions 7, 11). Branch first: `git switch main && git pull && git switch -c feat/synergy/tags`.
   - New `contracts/tag.ts`: `TAG_NAME_PATTERN` (a string), `TAG_NAME_MAX_LENGTH`, `tagNameSchema` (`z.string().toLowerCase()`, then the length and the pattern), `tagSchema` (`id`, `name`), `tagNameRequestSchema` (`{ name }`, for the add and the rename). Export them from `contracts/index.ts`. A unit test for the names, beside it.
   - New `db/schema/tags.ts` and `db/schema/tag-applications.ts`, exported in `db/schema/index.ts`. The CHECK uses the same two constants, through `sql.raw`, so the rule is written once.
   - The three kinds in `db/schema/outbox.ts` and their payloads in `repository/outbox.ts`.
   - `pnpm db:generate --filter=@sidekick/synergy -- --name=tags`. Then add `FORCE ROW LEVEL SECURITY` and the two triggers for each table by hand at the end, as `0014` does. `pnpm db:migrate`.
   - Both tables in `catalog.test.ts`, as "tombstones visible".
2. **Add and remove a tag** (decisions 1, 2, 9, 12). New `repository/tags.ts`: `applyTag(tx, { entityId, name, actor })` and `removeTag(tx, { entityId, tagId, actor })`, both inside `withUserLock`. `applyTag` finds or creates the tag, then inserts the application with `onConflictDoNothing({ target: [entityId, tagId], where: isNull(deletedAt) })`; no row back means that the tag was there, so no event and no change of the entity's `updated_at`. PostgreSQL finds a partial unique index only when `ON CONFLICT` repeats the index's `WHERE`. New `api/apply-tag.ts` and `api/remove-tag.ts`: a malformed id is 404, then the body, then `requireLiveEntity`. Routes `entities/[id]/tags/route.ts` and `entities/[id]/tags/[tagId]/route.ts`, both with `LINKABLE_TYPES` and `lockUser: true`.
3. **Read the tags** (decisions 3, 4). `listEntityTags(tx, entityId)`, sorted by name. `entityReadSchema` gets `tags`, and `readEntityWithRollUp` fills it, so the answer to a status change has it too; rename that function to `readEntityWithDetails`. `listTagsInUse(tx, { after, limit })`, `api/list-tags.ts` and the route `synergy/tags/route.ts`.
4. **Rename a tag** (decision 5). `tag_name_in_use` in `contracts/errors.ts` (409). `renameTag(tx, { id, name, actor })` in `repository/tags.ts`, with one helper `isTagInUse` that has the same condition as `listTagsInUse`. The tombstone of the unused tag comes before the rename, or the unique index refuses the rename. `api/rename-tag.ts` and the route `synergy/tags/[id]/route.ts` with `lockUser: true`.
5. **Scenario tests, the PR.** Write the missing tests below and open the code PR.

**Integration tests,** in a new `packages/platform/synergy/tests/integration/tags.test.ts`, through the guarded routes:

- **Add:** a new name creates the tag and puts it on the note; the same name on a task uses the same tag; `Deep-Work` is stored as `deep-work`; `area:health` works, next to `area:money` on one note; `deep work`, `a:b:c`, `area:`, `-draft`, `deep--work` and 65 characters answer 400 `validation_failed` and write nothing; a direct `INSERT` of `Deep-Work` fails on the CHECK.
- **Repeat:** the same add twice gives the same answer, one row and one event; the same remove twice gives 200 and one event; add, remove, add again leaves one tombstone and one live row.
- **Read:** the entity's read has its tags sorted by name; an add, a remove and a rename each give a new ETag, and the old ETag then gets 200, not 304; an add and a remove move `updatedAt`, and a repeat does not; `version`, `revision`, `contentSeq` and `editedAt` never move.
- **List:** a tag that is on no entity is not in the list, and one whose only entity is deleted is not either; the second page starts after the first one ends; a wrong cursor is 400.
- **Rename:** the new name shows on every tagged entity; the same name writes nothing; a name in use is 409 and changes nothing; a name that only an unused tag has is accepted.
- **Entitlements and owners:** with Tasks off, add and remove on a task are 403 `locked` and write nothing, and work again when Tasks is on; another user's tag is in no list, and its id is 404 for a rename and a remove; two users can both have `deep-work`.

**Verify:**

- `pnpm test:integration --output-logs=errors-only`, then `pnpm turbo typecheck lint test build --force --output-logs=errors-only` and `pnpm prettier:check`, and CI green on the PR. Core's count goes up by 4: two catalog tests for each new table.
- Break it once: remove `requireLiveEntity` from the add handler, and see its 403 test fail. Put it back.

**Exit check:** the tests above green in CI. Proves the exit criterion "`key:value` tags work".

**Out of scope:** everything in B38 (the description included), search by tag and any screen (3b), suggestions of the keys that Sidekick ships, AI tag suggestions (Phase 6), and a limit on the number of tags on one entity.

**Handover:** the lesson shipped as [sidekick#110](https://github.com/mehtapratik/sidekick/pull/110); [[04-phases/03-synergy/00-lessons/lesson-12-tags/01-walkthrough|the walkthrough]] and [[04-phases/03-synergy/00-lessons/lesson-12-tags/02-notes|the notes]] hold the final code and the questions. [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|Lesson 13's brief]] has the handover for the next lesson. The walkthrough lists where the build differs from this brief.

## For the close-out

Done on 2026-12-26. The pages that this lesson changed are corrected: the overview's API table, the delete models table, the tables drawing (a tag has no description in the MVP), the plan, the agent guide and the README. Tell-forward notes went to B36 (restore) and to the plan's 3b search candidate. Two backlog items came out of the build: B40 (show a tag as the user typed it) and B41 (a lint rule for a package's own entry point).
