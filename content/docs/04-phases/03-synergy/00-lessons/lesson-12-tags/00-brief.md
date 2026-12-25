---
publish: true
id: plan.phase-3.lesson-12-tags
title: "Synergy Lesson 12: Tags"
created: 2026-11-01
updated: 2026-12-24
kind: plan
version: 2.0.0
tags:
   - plan
   - phase-3
   - task
   - synergy
   - api
status: planned
---

> **Lesson 12 of 13 in Phase 3a.** Before this: [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief|lesson 11]]. Next: [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|lesson 13]]. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** tags on entities. A tag can be plain (`deep-work`) or `key:value` (`status:draft`), can be renamed, and is added to and removed from an entity through the API.

**Cut on 2026-12-24** (Pratik, [[D326]]): aliases, merge, deprecation, and tags on links. They are backlog B38. Example: with `ml` and `machine-learning`, a single user renames or removes one of them by hand.

**Implements:** the [[02-prd/03-features/01-synergy/03.prd.features.synergy.tags|tags PRD]] and [[02-prd/03-features/01-synergy/spec|spec]], the overview's Tables (`tags`, `tag_applications`) and API (`/tags`) ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]).

**Learning payoff:** a format rule as a CHECK constraint, so every writer obeys it; a many-to-many table; a partial unique index that lets a tombstoned tag be created again.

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

**Coach reads first:** the tags PRD and the spec, lesson 3's partial unique indexes, lesson 11's entitlement check.

## Steps

**Good to write yourself:** the tag-name CHECK constraint (step 1).

1. **Tables.** `tags` (name, optional description, format CHECK) and `tag_applications` (tag and entity id). Partial unique indexes on live rows.
2. **Routes.** `GET /tags` (cursor), `POST /tags` (idempotency key; `invalid_tag`), `PATCH /tags/:id` (rename, description), `PUT` and `DELETE /tags/:id/applications` with an entity id. A rename to a name that exists is refused. Each write emits its outbox events.
3. **Prove it.** Integration tests: tag and untag a note; re-tag after a tombstone; a `key:value` tag works and a malformed one is refused with `invalid_tag`; a rename shows on every tagged entity; another user's tags never show; tagging or untagging an entity of a disabled module answers 403 `locked` ([[D324]]).

**Exit check:** step 3 green in CI. Proves the exit criterion "`key:value` tags work".

**Unit-test candidates:** tag-name parsing, if it lives in TypeScript as well as in the CHECK.

**Out of scope:** everything in B38, search by tag (3b), AI tag suggestions (Phase 6).
