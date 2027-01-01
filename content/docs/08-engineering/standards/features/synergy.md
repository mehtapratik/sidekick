---
publish: true
id: harness.standards.features.synergy
title: Synergy
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - synergy
   - api
   - database
---

Read this when editing Synergy or integrating a feature with it. See the [[03-system-design/functional-design/04-synergy/00-overview#API|Synergy API]] for the full contract.

## Entities

Use `createEntity` and `saveEntity`. Pass `refs` to both, including `'none'` for an entity without rich text. Use `getEntity` and `deleteEntity` to read and delete ([[D337]]).

Use `defineEntityEndpoint` for entity operations. Follow `tag/rename-tag.ts`. A new feature uses the registry’s `withSynergyContext` and its own `feature` key. Add no wrapper. Use `requireLiveEntity` to check the entity’s module ([[D324]]).

Pass the context first, as in `deleteEntity(context, { id, provider, type })`. Keep `actor`, `linkableTypes` and `enabledFeatures` out of payloads. Wrap every repository write in `withUserLock` from `@sidekick/core/db` (`sidekick/require-user-lock`, [[D265]]). The guard already takes the lock before row locks for writes.

Read [[03-system-design/functional-design/04-synergy/tombstone-visibility|visible tombstones]] only through the repository. State whether each query requires live rows. Hard-delete outbox rows and idempotency keys.

## One noun for a stored connection

**D277** `rule` #naming #synergy: In code the stored connection between two entities is a **relationship**, and its vocabulary is a **relationship type**. Not `relation` (it clashes with Postgres and with Drizzle's `relations`) and not `link` (it clashes with Tiptap's `Link` mark, `next/link` and `LinkableTypeServer`). Routes, tables, files, types and functions all say `relationship`; user-facing copy may still say "link". Kept: the verb "to link", `LinkableTypeServer` and `LINKABLE_TYPES` (the verb form the overview uses), and the product name "Sneak Peek Link". Words with fixed meanings: `availability` is what the caller may see of an entity (`live`, `locked`, `deleted` or `unknown`), and `live` means not deleted and allowed; `state` is kept for the link itself (`no_longer_linked`); `active` is a status (an entity or type); `get*` returns one row, `list*` returns a page; a related entity is the entity at the other side of a relationship from the one you list. derived-from [[D273]]
