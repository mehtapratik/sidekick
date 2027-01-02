---
publish: true
id: system-design.functional-design.synergy.overview
title: "Synergy: System Design"
created: 2026-10-30
updated: 2027-01-01
kind: spec
version: 1.31.1
tags:
   - system-design
   - synergy
applies_to:
   - "[[02-prd/03-features/01-synergy/spec]]"
   - "[[04-phases/03-synergy/00-plan]]"
---

How Synergy is built. The PRD and [[02-prd/03-features/01-synergy/spec|spec]] say what it does; this page and the decisions it links say where each piece lives and how the pieces meet. Terms follow [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]].

**D198** `decision` #synergy #database: Synergy is a graph pattern on plain PostgreSQL, not a graph database, and its own repository is the only access path and the one place to change if scale ever needs a graph engine. derived-from [[D8]]

Synergy is a graph _pattern_, not a graph _database_. At this scale, plain PostgreSQL tables with recursive queries are enough, and everything goes through Synergy's own repository, which is the one place to change if scale ever calls for a dedicated graph engine.

## Packages

![[synergy-packages.svg|700]]

An arrow means "imports". The features registry and the type packages register their linkable types with `synergy/server`; `apps/app` renders links with `synergy/react`. Only `foundation/core` talks to Postgres.

| Package                                    | Holds                                                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/foundation/core`                 | DB client and RLS (`withRLS`), auth (`resolveApiCaller`), `withApiGuard`, entitlements, logging, and the user lock (`withUserLock`, moved here in lesson 4).                                                    |
| `packages/platform/synergy`                | Synergy's tables and migrations, its repository (the only access path), the rules, the resolver and renderer contracts, the save call, and the Sneak Peek Link component. |
| `packages/foundation/ui`                   | Design-system primitives the component builds on; later the editor and the Lexicon matcher.                                                                               |
| Providers (`_sandbox` now, features later) | Their own entity tables, plus one registration per linkable type.                                                                                                         |
| `packages/features-registry` or the app    | Assembles every provider's registrations into the maps Synergy receives as data.                                                                                          |
| `apps/app`                                 | Guarded API routes and the playground; fetches and translates links for the Sneak Peek Link.                                                                              |

**D199** `decision` #synergy #monorepo: Synergy ships three entry points, `/server`, `/react` and `/contracts`, so a browser bundle can never pull in database code. derived-from [[D57]] derived-from [[D17]]

Synergy ships three entry points, so a browser bundle can never pull in database code:

- `@sidekick/synergy/server`: the repository, the save call and the resolvers' contract. It imports `server-only`.
- `@sidekick/synergy/react`: the Sneak Peek Link component and the renderers' contract. No database code, so it runs on the server and in the browser.
- `@sidekick/synergy/contracts`: zod schemas and types shared by both, the content helpers (`extractRefs`, the quote re-matcher) and the error codes.

Built in lesson 4: `/server` exports the repository, `createReadEntityHandler` (the `GET` route's handler; a plain `readEntity` until lesson 7), `createSynergyErrorResponse`, `identifyActor` and `toEntity`; `/contracts` exports `entitySchema` and `Entity`, `ENTITY_STATUSES`, and `SYNERGY_ERROR_CODE` with `SYNERGY_ERROR_STATUS`, its code-to-status map; `/react` is empty until 3b. `withUserLock` moved to `@sidekick/core/db` so write routes can take the same lock first, and the repository imports it from there. Since [[D333]] (2026-12-30), `/server` exports one endpoint per route (`readEntityEndpoint`, `renameTagEndpoint`, ...) instead of the handlers, and `SynergyError`, an `ApiError` ([[D334]]), instead of `createSynergyErrorResponse`.

Inside the package each noun has its own folder: `entity/`, `relationship/`, `tag/` and `version-history/`. Each operation (an endpoint, or a function a provider calls) has its own file in its noun's folder, with everything it needs: contract, endpoint, queries and mappers. What two operations of a noun use sits in the noun's `commons/`, and what two nouns use sits in `src/commons/` ([[D332]]). The entry points sit at the root of `src/`.

An endpoint that works with entities, in Synergy or in a feature, is made with `defineEntityEndpoint` ([[D333]]). Its `handle` gets a `SynergyContext`: the transaction, the user, the actor, the linkable types and the caller's enabled features. The features registry makes `withSynergyContext` once, with every package's linkable types, and each route file uses it: `withApiGuard(withSynergyContext(renameTagEndpoint))`. An expected failure is a thrown `SynergyError` ([[D334]]). See [[03-system-design/non-functional/security/with-api-guard|With API Guard]].

See [[03-system-design/non-functional/monorepo/dependency-flow|Platform layer]] and [[03-system-design/non-functional/monorepo/dependency-flow|Dependency flow]].

## Type registration

**D200** `decision` #synergy #registry: Each linkable type is registered by its provider in two halves, a server half that resolves and a pure React half that renders, and the registry hands Synergy the maps as data, so Synergy never imports a provider. derived-from [[D187]] derived-from [[D182]]

Each linkable type is registered by the package that provides it, never listed in Synergy. The registration comes in two halves, a server half and a React half, one per entry point:

```ts
// server half, imported from '@sidekick/synergy/server'
interface LinkableTypeServer {
   provider: string; // the registering package, e.g. 'sandbox-notes', 'taxila'
   type: string; // e.g. 'note', 'datum', 'tweet'
   entitlement: string; // feature key whose entitlement gates it, e.g. 'sandbox-notes'
   // the words Synergy draws itself, as keys in the provider's own catalog (D250)
   messages: {
      label: MessageRef;
      count?: MessageRef;
      description?: MessageRef;
   };
   // batched: one call per provider per page; returns JSON only, so it can be cached and sent to any consumer
   resolve(
      tx: Tx,
      requests: readonly ResolveRequest[],
   ): Promise<ReadonlyMap<string, RenderData>>;
}

// React half, imported from '@sidekick/synergy/react'
interface LinkableTypeReact {
   type: string;
   // pure: no fetching, no hooks, no browser APIs; `word` looks a MessageRef up in the host's `words` (D251)
   render(
      data: RenderData,
      display: "card" | "preview",
      word: (ref: MessageRef) => string,
   ): ReactNode;
}
```

`resolve` fetches and always runs on the server; `render` only turns the fetched data into React, so it runs wherever the component runs. Sidekick renders in both places: in a server component for a page's first paint, and in the browser when the editor inserts or changes a link, where the App's client wrapper fetches the new link's data through `POST /relationships/resolve` and the component renders it on the spot ([[D251]]). A third party (Notion, Slack, a bot) uses the same JSON and renders it its own way. The registry or the app builds both maps and passes them to Synergy, so neither `core` nor Synergy imports a provider ([[02-prd/03-features/01-synergy/research/05-resolver-contract-home|research 05]], option A). Feature flags are separate and come later.

## Keys, never copy

**D201** `decision` #synergy #copy: Synergy stores and returns keys only (types, statuses, availabilities, states, error codes, message references); every word comes from a catalog, the provider's for its words and Synergy's for its own, and only user content is stored as written. derived-from [[D243]]

Synergy holds no user-visible text (Pratik, 2026-10-31; catalogs since [[03-system-design/non-functional/content/internationalization|Internationalization]], 2026-11-06). Everything it stores or returns is a stable key, so a term can be renamed or translated without a migration or an API change:

- `provider` and `type` on registrations and index rows (`sandbox-notes`, `note`). The type's label ("Note") lives in the **provider's** catalog, and the registration names its key ([[D250]]); deleting a provider deletes its words.
- Relationship types store a `source_key` and a `target_key`, named by the end that reads them (`explained-by` at the source, `explains` at the target); "explained by" on screen comes from Synergy's own catalog, as do availabilities, link states and marks. Synergy may build keys only in its own `synergy` namespace. User-defined types (post-MVP) are the exception, because their names are the user's own content.
- Statuses, availabilities, states, marks and display types are enums (`deprecated`, `locked`, `no_longer_linked`, `anchor_removed`), and error codes carry no message; the client looks up the message by code.
- The resolved link and every API response carry keys only. The host turns them into words ([[D251]]); a third party maps them its own way, with Synergy's exported catalog and the providers'.

**D250** `decision` #synergy #i18n: Every word a provider hands to Synergy is a message reference, `{ key, values? }`, with a fully qualified key the provider names: in its registration for the words Synergy draws itself, and anywhere in its render data for the rest; Synergy never builds, parses or stores a provider's key. derived-from [[D201]] derived-from [[D243]]

```ts
// /contracts
type MessageRef = { key: string; values?: Record<string, string | number> };
```

A naming convention (`<provider>.type.<type>`) only covers words Synergy can predict (Pratik, 2026-11-06). With references:

- **Synergy keeps no provider words** and **assumes no provider keys**: the provider names each key.
- **Any word can travel**: a status, a field label, a plural count. `values` fills the ICU message's blanks (`{count}`, `{folder}`), never translations; a reference holds no words in any language.
- **The registration's `messages` slots** cover what Synergy draws without calling the resolver (inline and minimal mentions, search rows): `label`, `count`, `description`. More slots are added when Synergy needs them; nothing else changes.
- **TypeScript checks the keys**: a provider types its refs against its own `en.json` with use-intl's `MessageKeys`, and a registry test checks every registration ref against the merged catalogs, as Atlassian Forge and Shopify check manifest keys at deploy time.
- Precedent: hosts that draw a plugin's words have the manifest name the key (VS Code's `%key%`, Chrome's `__MSG_key__`, Forge, Shopify). Research: the project's `i18n-ui/provider-copy-options.md`.
- Keep a provider's word as a standalone label: dropping a noun into one of Synergy's sentences breaks [[D244]] in languages where nouns change form.
- The same shape carries validation errors ([[D252]]).

User content (titles, display names, labels, change notes, tag names) is stored as written.

## Tables (Synergy's migrations)

![[synergy-tables.svg|700]]

An arrow points from a table to the tables that hang off it. `relationships.from_id` and `to_id` are `entity_index` ids (left out of the drawing to keep it readable). The outbox and the idempotency keys are not synced and are hard-deleted.

**Every table:** client-generated UUIDs (except the two tag tables, [[D328]]), `user_id`, `created_at`, `updated_at`, provenance (actor kind: `human`, `system`, `agent` or `api_key`; actor id, empty only for `system`; reason), recording the row's last write, and RLS comparing `user_id = nullif(current_setting('app.current_user_id', true), '')::uuid`. Syncable tables soft-delete; every unique index on them is partial (`WHERE deleted_at IS NULL`), so a tombstone never blocks re-adding the same tag or saving the same item again. How tombstones stay visible to Synergy is in [Tombstones](#tombstones).

- **`entity_index`**: id, provider, type, display name, optional title, status (`active`, `deprecated`, `superseded`), version, revision, `content_seq`, `edited_at`, `deleted_at`. "Deleted" is shown from `deleted_at`, not stored as a status, so a restore brings back whatever status the entity had. No external-reference columns ([[03-system-design/functional-design/04-synergy/capture-external-content|Capture external content]]).
- **`content_seq`** goes up on every write to an entity's content: revision saves and version saves. It is the token for the stale-write check and the render cache key. It is not the ETag: that is a hash of the whole response ([[D271]]). `version` and `revision` keep their meaning and only drive the dots ([[03-system-design/functional-design/04-synergy/content-sequence|Content sequence]]).
- **`version_log`**: entity, version, optional change note, actor, time. `registerEntity` logs version 1, so the log is the entity's whole history and the only place that keeps its creator (`entity_index` keeps only the last writer); entities created before Synergy lesson 5 got a version 1 written by `system`, with a reason, by migration `0012`. Append-only: a row is never updated, and only erasure deletes one ([[03-system-design/non-functional/database/delete-models|Delete models]]).
- **`relationships`**: from, to, `role` (`solo`, `list` or `member`), parent and position (members), optional label, type (never empty), version and revision snapshot, `anchored_text` and `anchor_removed_in_version` (both empty for a whole-entity target, [[D300]]), `attached`, `mentioned`, tombstone (actor, reason, `deletion_batch_id`).
   - Members copy their list row's `from`, `type` and role into a composite FK `relationships_parent_fk` `(parent_id, from_id, type, parent_role) → (id, from_id, type, role)` (NO ACTION), which points at `relationships_list_key` UNIQUE `(id, from_id, type, role)`. `parent_role` is a stored generated column, always `list` when `parent_id` is set, so a member can't point at another member and every member is a complete edge with its own type. A list row has no `to`, `to_version` or `to_revision`; solos and members have all three (`relationships_target_check`). A member has `parent_id`, `parent_role` and `position`; a solo or a list has none (`relationships_member_check`) ([[D285]]).

     **D285** `decision` #synergy #database: A list member is a complete edge: it stores its own target and snapshot and copies its list's `from_id` and `type`, and a composite foreign key with a generated `parent_role` keeps the copies equal and the parent a list, so the database alone refuses a bad member (Pratik, 2026-12-13 and 2026-12-14, Synergy lesson 8). Readers of edges (cycle check, roll-up, staleness, backlinks) read a member as a plain edge. A separate `relationship_groups` table was considered and kept as the named alternative: revisit when more than one or two queries need a list-specific branch. derived-from [[D65]]
   - `type` is NOT NULL so the FK can't be skipped (Postgres ignores a composite FK when any column is null). An untyped link uses the seeded system type `untyped`, an association ([[D325]]), which displays no type name.
   - Positions are fractional text keys (`fractional-indexing`, wrapped in `createRelationshipPositionBetween`) in a `text COLLATE "C"` column, with a unique index on `(parent_id, position)` over live rows, so creating, moving or removing one member writes one row ([[D286]]).

     **D286** `decision` #synergy #database: A member's position is a fractional text key that the server makes from the request's `after` (a member id, `null` for first, left out for last); the client never sends a key. The column is `COLLATE "C"`, because the keys sort in byte order and the default collation sorts like a dictionary (Pratik, 2026-12-13, Synergy lesson 8). derived-from [[D91]]
   - `deletion_batch_id` groups the tombstones written by one delete, so a later restore can find exactly that batch (B36). Only links have it. A deleted entity has no batch id: its links are the ones with its id in `from_id` and the reason `entity_deleted`, and a column on `entity_index` belongs to restore ([[D315]], B36).
- **`relationship_types`**: `source_key` (the type's identity, which `relationships.type` references), `target_key`, kind (reference or association; `untyped`, an association ([[D325]]), and `superseded-by`, a reference, are system rows, not extra kinds), status, system flag (`is_system`: kept out of the link picker, and nothing more, [[D294]]); seeded with the starter vocabulary plus `untyped`, including `violates` (association) and `exception-to` (reference) ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]). Labels live in Synergy's own catalog.
- **`tags`** and **`tag_applications`**: a tag's name with the format check constraint ([[D330]]), and the entities it is on. Unique over live rows: `(user_id, name)` and `(entity_id, tag_id)`. The server makes both ids, because the name, and the pair of entity and tag, already identify the row ([[D328]]). No description, alias, status or tags on links in the MVP ([[D326]], B38). Adding or removing a tag moves the entity's `updated_at`, never `edited_at` or a counter.

   **D328** `decision` #synergy #tags #api: A tag is added to an entity by its name in one call, which creates the tag when the user does not have it, and removed by its id; there is no separate create (Pratik, 2026-12-25, planning of Synergy lesson 12). The name is the natural key, so a repeat finds the same row and needs neither a client id nor an `Idempotency-Key`. Sending the full set of names (`PUT` or `PATCH`) was rejected: a second tab with an old set would remove a tag that the first one added. derived-from [[D272]] derived-from [[D102]]

   **D329** `decision` #synergy #tags: Only tags on at least one live entity are listed, so a misspelled tag disappears when its last use is removed, and no route deletes a tag. A rename works on a tag in any number of entities; a name that another tag in use has is refused (409 `tag_name_in_use`), because that is a merge (B38), and a name that only an unused tag has is free: that tag becomes a tombstone (Pratik, 2026-12-25, planning of Synergy lesson 12). derived-from [[D105]] derived-from [[D321]]
- **`outbox`**: event kind, subject, actor, payload, time, and `xact_id` (`pg_current_xact_id()`). The kind is a key with a CHECK (`OUTBOX_EVENT_KINDS`), and each kind has its own typed payload (`recordEvent` in Synergy's repository). A transaction gets its id at its first write, not when it commits, so neither `xact_id` nor a `bigserial` id is commit order on its own: transaction 100 can commit after 101. A reader therefore processes events in `(xact_id, id)` order and reads only below `pg_snapshot_xmin(pg_current_snapshot())`, the oldest transaction still running, so no event can commit behind it. The transaction id can't be rebuilt later, so it is stored from the first row, with an index on `(xact_id, id)`. Event kinds: entity created, content saved, version bumped, status changed (these four since Synergy lesson 5), entity deleted (since lesson 11); relationship created, updated (label or type), attached, detached or deleted; snapshot moved (the referencer confirmed the link still holds); passage removed, passage restored; entity tagged, entity untagged (the payload names the tag's id), tag renamed (from lesson 12; no kind says "tag created", because the first `entity.tagged` does). The kinds for a restore, an erasure, and a merged or deprecated tag arrive when each is built (backlog B36, B1 and B38). `entity.content_saved` also promises something about links: a save can change `mentioned` on a relationship that stays live, and no event of its own says so. A reader that keeps a copy of the links therefore reads the entity's relationships again after each `entity.content_saved` (review before 3b, 2026-12-31). `app_runtime` may insert its own user's events and read none: an insert-only policy decides which rows, and a `REVOKE` of `SELECT`, `UPDATE` and `DELETE` makes any other use fail loudly. Readers connect as the read-only role `outbox_reader`, whose `SELECT` policy shows it every row, since readers work across users; it can read no other table. Each reader will keep a bookmark of the last event it processed; pruning deletes an event that is behind every reader's bookmark and older than 90 days. Bookmarks and pruning arrive with the first reader.
- **`idempotency_keys`** for creates.

**D294** `decision` #synergy #links: `relationship_types.is_system` means "not vocabulary": the link picker hides the type, and the flag says nothing about which writes accept it (Pratik, 2026-12-20, design session before Synergy lesson 9). `untyped` and `superseded-by` are both system rows with different write rules: `untyped` is the default of every create, a save included; `superseded-by` is refused everywhere but a solo create ([[D293]]). Those rules stay in code, checked by type key. A generic flag (`workflow_only`) and a policy interface per system type were rejected: only one type has write rules, and its rules are behaviour (confirm, status change), which no flag can hold. Revisit when a second type with write rules arrives: move the yes/no rules into one data map in code; design an interface only at a third such type, or when two of them need behaviour on create or remove. A type needs write rules only when creating or removing it changes something outside the link (a status, a count, another link); a type that only names the relation is vocabulary, whoever creates it. derived-from [[D69]]

Types checked against that test on 2026-12-20, none of them planned as a new workflow type:

| Candidate                            | Where it could come from        | Needs write rules?                                                     |
| ------------------------------------ | ------------------------------- | ---------------------------------------------------------------------- |
| An AI answer `cites` a note          | Alter Ego, source attribution   | No: vocabulary `cites`, with an agent as the actor                     |
| A passage saved as a new version     | [[D125]]                        | No new type: it reuses `superseded-by`                                 |
| `merged-into` (merge two duplicates) | No PRD yet                      | Yes, if built: it retires the source. Most likely a supersede, or the second type |
| `copied-from`, `generated-from`      | No PRD yet                      | No: vocabulary, no state change                                        |
| A web page Taxila captures           | Taxila capture                  | No link: a refetch is a revision                                       |

The outbox and the idempotency keys are **non-syncable**: hard delete, no soft-delete triggers, so pruning works. Mentions and anchors have no table: the marks in the content are the source of truth ([[D314]]).

Each provider table has a deferrable foreign key to `entity_index(id)`, so a provider row can't exist without its index row.

### Tombstones

Synergy must see its own tombstones: a deleted target still shows its name, "No longer linked" must differ from "never existed", and undo and restore update deleted rows. Two of the database templates prevent that, so Synergy departs from them ([[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]]):

- **RLS compares only `user_id`** ([[D340]]). The repository filters `deleted_at IS NULL` in each query that needs live rows. This is the same policy as every table has since lesson 11 ([[03-system-design/non-functional/security/row-level-security|Row-level security]]).
- **Restore may update a deleted row.** The update trigger allows an update to a deleted row only when it restores it (`NEW.deleted_at IS NULL`) and changes nothing but `deleted_at` and the provenance columns ([[D263]]). Every other update to a tombstone is still refused.
- **Hard delete only on the non-syncable tables** (outbox, idempotency keys), which carry no soft-delete triggers.

### Indexes

`to_id` (backlinks and the passage check), `from_id`, the unique `(parent_id, position)`, tag applications by tag, `relationships (user_id, type)` (links by type across the graph), index rows by owner and status, an index on outbox `xact_id`, and the search indexes. Trigram and full-text GIN indexes lead with `user_id` (`btree_gin`: `(user_id, display_name gin_trgm_ops)` and the same for the `simple` tsvector), so a search reads one user's rows instead of every user's.

## Write path

A provider saves inside one transaction that `withApiGuard` opens with the user lock first, because a save is not a `GET`: its endpoint calls Synergy and writes its own row in the same transaction, in either order, because a throw rolls back both ([[D268]], lesson 4).

![[synergy-save.svg|360]]

**D202** `decision` #synergy #concurrency: Every Synergy write takes the per-user advisory lock before it reads anything, so the delete block and the cycle check can't race and there is one lock order. derived-from [[D117]] derived-from [[D95]]

**Every Synergy write takes the per-user lock first**: `pg_advisory_xact_lock(hashtextextended(current_setting('app.current_user_id'), 0))`, keyed on the user `withRLS` set, before it reads or writes anything. That covers the delete block and the cycle check against each other (a delete and a new reference into the same target can't both commit), and one fixed lock order means no deadlocks between a save and a link create. For one user the contention is negligible.

**D265** `rule` #synergy #concurrency #lint: Every write in Synergy runs inside `withUserLock(...)`, which takes the user lock before the write function runs; the lint rule `sidekick/require-user-lock` fails any insert, update or delete in Synergy's `src/` (tests excluded) outside it. derived-from [[D202]]

`withUserLock` lives in `@sidekick/core/db` since lesson 4, and the lock statement itself is only reachable through it or through `withRLS`'s `lockUser`, which `withApiGuard` sets for every method except `GET` and `HEAD`. The rule checks every write call, so a helper that writes must be wrapped too; taking the lock twice in one transaction is free. It can't see raw SQL through `tx.execute`. Every write route takes the lock at the start of its transaction (lesson 4; since [[D333]] the method decides it), so no transaction holds a provider row lock before the user lock, and two tabs can't deadlock.

A provider calls Synergy with the context its endpoint gets ([[D335]]): the transaction, the user, the actor, the linkable types and the caller's enabled features, in one argument. A payload holds only the facts of the call, so a provider cannot pass the wrong actor or forget the caller's features:

```ts
export const deleteNoteEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<void> {
      await deleteEntity(context, {
         id,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.NOTE,
      });
      // ...then the provider's own row, in the same transaction (context.tx)
   },
});
```

- **Create:** register the entity's index row (id, provider, type, display name).
- **Save content:** the provider sends the base `content_seq`, revision or version, the optional change note, and the **current sets** it extracts from the new content with `extractRefs`: every relationship id the content mentions, and every anchor with its quote. It also declares the links this save creates (below). Synergy then:
   1. checks `content_seq` (409 `stale_content` on a stale one);
   2. compares the sets with the live links into its passages and with `mentioned` on its own links;
   3. refuses `anchor_referenced` if a reference points at a passage whose anchor is gone and this isn't a new version; on a new version, sets `anchor_removed_in_version` on those links, and clears it when an anchor comes back ([[D302]]);
   4. tombstones associations into gone passages, moving only their sources' `updated_at` (actor system, with the reason);
   5. refuses a mention whose relationship has neither end at this entity;
   6. updates `mentioned`, and tombstones links with neither `attached` nor `mentioned`;
   7. bumps `content_seq`, the revision or version, and `edited_at`, and writes the outbox events.

   **Built so far (lessons 9 to 11; one call since [[D337]]):** the provider makes the save in one call, `saveEntity`, in the endpoint's transaction. It runs `saveEntityContent` (steps 1 and 7) then `saveEntityRefs` (steps 2 to 6), with `isNewVersion` from `bump`. Its `refs` are `EntityRefsToSave`: `mentions` and `anchors` from `extractRefs` (each anchor with its `anchoredText`), and the declared links (`newMentionedRelationships`, `newAnchoredRelationships`), as four fields side by side. `refs` never holds a link the user made in the links panel: the panel sends its own `POST /relationships`. In this order `saveEntityRefs`: refuses the save with `save_conflict` when a declared link's other end is locked or deleted (`requireCreatableRelationships`, [[D320]]; a link that exists already is a replay and is not checked); brings the live links into the entity's words in line with its anchors, or refuses the save with `anchor_referenced` (`updateAnchoredRelationships`, [[D302]], [[D304]]); creates the declared links (`createMentionedRelationships`, `createAnchoredRelationships`), so their marks name rows that exist; refuses what it must (`anchor_not_allowed`, `mention_not_allowed`, `member_not_mentionable`, [[D296]]); sets `mentioned` on the entity's own live links, and tombstones those left unheld. Everything one save tombstones, anchored associations included, shares one deletion batch ([[D297]]). Known gap: a save that adds a member to a list that was itself unlinked answers `not_found`, not `save_conflict`; no screen makes lists in the MVP ([[D326]]).

   Sending the current set instead of the changes makes the call self-healing (a missed or buggy save is corrected by the next one) and safe to retry, and the comparison is written once, in Synergy ([[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]]).

- **Link from content:** the editor generates the relationship id, writes it into the mark, and the save that carries the mark declares the new link (target, type, label, and a client-made id that is also in a mark; never `superseded-by`, [[D293]]; no `fromId`, the source is always the saved entity). Synergy creates it in that transaction with `mentioned = true` and `attached = false`, so removing the text later removes the link. A repeated declaration is a replay ([[D298]]).
- **Link into a passage:** the author selects words on the target's page. The target's save carries an `anchor` mark with the new link's id and declares the link (source, or list for one more member; type, label; no `toId`). Synergy creates it in that transaction with `attached = true` and the text under the anchor (`anchored_text`). A stale save writes neither ([[D301]]).
- **Link from a field, the links panel or the API** (`POST /relationships`): creates an attached link (`attached = true`).
- **Every link create** snapshots the target's version and revision and runs the cycle check for a reference, in the graph of its own type ([[D295]]). No entity links to itself ([[D303]]).
- **Change a link's type** (`PATCH /relationships/:id`): runs the cycle check when the new type is a reference. A change from an association to a reference also moves the snapshot to the target's current version and revision, so a waived violation (`violates` retyped to `exception-to`) starts without a dot. An open violation is a live `violates` link; resolving it is `DELETE /relationships/:id`. There is no violation status ([[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]).
- **Supersede:** a solo `superseded-by` link (`POST /relationships` with `type: 'superseded-by'`), stored from the old entity to each replacement, kind reference. An entity may have any number of successors. Creating the first one, while the source is not superseded, answers 409 `confirmation_required` with `referencedBy` (the number of distinct entities with a live reference to the source) until the request sends `confirm: true` ([[D288]]); then it marks the source superseded in the same transaction. The checks (ends, type, cycle) run first, so a loop of `superseded-by` links answers `cycle`; a loop that mixes it with other references is allowed ([[D295]]). Every client supersedes with this one call; a list, a retype and a save's declared links refuse the type ([[D293]]). Removing the last one (`DELETE`, or `PATCH { attached: false }`) sets the source back to active. While superseded, only these links move the source's status ([[D289]]). A `superseded-by` list is refused (400).
- **Lists:** `POST /relationships` with `role: 'list'` creates the list row and its members in one transaction (source, type, then each member's target and cycle check, in request order); `role: 'member'` adds one member after `after`. `PATCH /relationships/:id { after }` moves a member with one write; a member already in place writes nothing. Deleting or detaching a list tombstones its live members under its `deletion_batch_id`. A type change on a list or a member answers `type_fixed`.
- **Status, tags, cite and uncite:** metadata writes that bump no counter.
- **Delete:** refused with `delete_blocked` while a live typed reference points at the entity; otherwise soft-delete, which tombstones the entity and its live outgoing links. The links share one `deletion_batch_id` and the reason `entity_deleted`; the entity gets no batch id, and its status does not change ([[D308]]). An association (`untyped` included) into the entity does not block: it stays live and shows the entity's name with the availability `deleted` ([[D325]]). Erasure overrides, and is built later ([[D311]]). Built in lesson 11: the provider's `DELETE` handler calls `deleteEntity(tx, { id, provider, type, actor })` and soft-deletes its own live row in the same transaction. An id of another provider or type is `not_found`, so a notes route can't delete a task. A repeat answers 200 and writes nothing ([[D309]]).
- **Restore and undo** (not in the MVP, [[D323]]; the design is kept for backlog B36): bring back the same rows, but only after re-running the delete block and the cycle check under the lock, because the graph may have changed since. What can come back does, and the answer lists the rest ([[D306]]). Which links one restore covers is [[D315]]; which columns it works out again is [[D312]].
- **Relink** ([[D98]], not in the MVP, [[D326]], backlog B39): not a restore. When a source makes a new link to the same target after the old one became a tombstone, the target's marks still carry the old id and show "No longer linked". The target's author is offered the live links between the same two entities; picking one rewrites the mark to the new id in the target's own save, under the save's rules (lesson 9: a mark must name a link with one end at this entity). Synergy never rewrites the mark itself and never guesses: the same pair can have more than one link. The old link stays a tombstone; to bring it back with its id and snapshot, use undo or restore.

**D203** `decision` #synergy #save: A save reports the current sets of anchors and mentioned relationship ids, and Synergy works out what changed, so the call heals itself after a missed save and is safe to retry. derived-from [[D61]] derived-from [[D67]]

**D204** `decision` #synergy #staleness: Every link create snapshots the target's version and revision, and a reference create runs the cycle check. derived-from [[D109]] derived-from [[D94]]

**D205** `decision` #synergy #anchors: A link into a passage returns an anchor receipt, so an editor that has the target open adds the mark itself; the 409 merge on the next save is the guarantee. Retired 2026-12-22 by [[D301]], before it was built: the target's own save makes the link, so no editor holds an old copy to repair. derived-from [[D63]] derived-from [[D61]]

**D206** `decision` #synergy #supersede: `superseded-by` is a reference stored from the old entity to each of any number of replacements; the first one marks the source superseded after a confirmation, and removing the last sets it back to active. derived-from [[D80]] derived-from [[D81]]

**D281** `rule` #synergy #security: A write that adds or changes a relationship needs both ends live and unlocked (`locked` is 403); a write that only removes (`DELETE`, or `PATCH` with only `attached: false`) needs no entitlement and reads no end (Pratik, 2026-12-04, revised; Synergy lesson 6). The reason for the free removal: a user who turns off a module can still unlink its entities from their notes, and can still delete the notes. A mention added by a save is an add and checks. A read of the side the user can open stays open and reports the other end as `locked`; a route that names a locked entity itself does not answer ([[D324]]). The check lives only in Synergy (`requireLiveEntity`); a feature package only registers its `LINKABLE_TYPES`. A malformed path id answers `not_found`. derived-from [[D209]]

**D324** `rule` #synergy #security #entitlements: A module that the caller does not have never answers. Every route that names an entity checks that entity's entitlement and refuses with 403: `locked` from Synergy's routes, `feature_disabled` from a provider's own (Pratik, 2026-12-24, scope review). Example: Tasks is off, so `GET /entities/<task id>` answers 403. A link seen from a side the user can open still shows the locked target's name, type and status ([[D113]]), but never its words, so `anchoredText` is left out. Every new module (Taxila, Zinsser, Alter Ego and later) follows this rule and has a test that turns the module off. The interface may offer all modules or none, but the API never relies on that. derived-from [[D113]] derived-from [[D279]]

Lesson 11 built it for the four `/entities/:id` routes and for `anchoredText`. One helper, `requireLiveEntity`, serves those routes and every write that names an end. It reads tombstones and asks "locked?" before "deleted?", so an entity that is locked and deleted answers `locked`, and the answer does not tell that it was deleted.

**D327** `rule` #synergy #api #security: An entity that Synergy can't identify for the caller (no index row, another user's, or a type that no provider registers) is refused by a write with 404 `not_found` and shown by a read with the availability `unknown`, which shows no more than `locked` does: no words, no mark and no attention (Pratik's question, 2026-12-24, Synergy lesson 11). A write can refuse its caller. A read must not throw, because a row that was valid when it was written can become unknown, for example when a release removes a provider. One such row would then break a list with 19 good links, and the user could not remove it. derived-from [[D209]] derived-from [[D324]]

**D207** `decision` #synergy #restore: Restore and undo re-run the delete block and the cycle check under the lock, and are refused with `restore_conflict` naming each edge. Replaced 2026-12-23 by [[D306]], before it was built: the checks stay, but one dead link no longer refuses a whole entity. derived-from [[D119]] derived-from [[D98]]

**D306** `decision` #synergy #restore: Deferred 2026-12-24 by [[D323]] to backlog B36, before it was built. A restore brings back what can still be true and reports the rest (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). The rules run again under the user lock. Restoring an entity is never refused because of its links: a link that can't come back stays a tombstone, and the answer lists it in `notRestored: [{ relationshipId, toId, reason }]`. A list row has no target, so it always comes back with its source, also when it is empty; its members follow the rule one by one. Undoing a list answers the same way: 200 with `notRestored`, empty when every member came back. Undoing one link answers 409 `restore_conflict` with `conflicts: [{ relationshipId, reason }]`, because then nothing was written. Example: A cites T; delete A, delete T, restore A. A comes back, and the answer says that its link to T did not. supersedes [[D207]] derived-from [[D119]] derived-from [[D98]]

The reasons, in the order in which they are checked. The first that applies is reported, because the user must fix it first:

1. `source_deleted`: the link's source is deleted.
2. `list_deleted`: a member's list is deleted.
3. `locked`: the caller has no entitlement for an end. When one link is undone, this refuses it. When an entity is restored, a locked target alone never holds a link back ([[D307]]); `locked` then replaces every reason that would say something about that target, because a read of the link says only `locked`.
4. `target_deleted`: typed references only. An association or an `untyped` link may point at a deleted entity ([[D319]]).
5. `anchor_removed`: associations only ([[D318]]).
6. `cycle`: references only, and checked last, for links that can otherwise come back.
7. `confirmation_required`: only when an entity is restored, for a `superseded-by` link that would supersede an entity that is not superseded now ([[D317]]).

A restore does not check whether the relationship's type was deprecated since: a live link of a deprecated type stays live too.

**D307** `rule` #synergy #restore #security: Deferred 2026-12-24 by [[D323]] to backlog B36, before it was built. Undoing one link needs both ends unlocked, as every write that adds a link does. Restoring an entity does not check the entitlement of its targets: the links were there before the delete, and a link into a disabled module comes back, shown as locked (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). exception-to [[D281]] derived-from [[D121]]

**D308** `decision` #synergy #api #restore: A refused delete answers 409 `delete_blocked` with `referencedBy`, the number of distinct entities with a live typed reference to this one (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). Associations, `untyped` included, don't block and are not counted ([[D325]]). The links themselves are read with `GET /entities/:id/relationships?direction=in`, which stays as it is; its length is not the count, because it is paged, includes the links that don't block, and lists two links from one entity as two. The count in `confirmation_required` ([[D288]]) is the same count. derived-from [[D117]]

**D319** `rule` #synergy #links #staleness: Replaced 2026-12-24 by [[D325]], before it was built: `untyped` is an association, so it needs no rule of its own. The old text: an `untyped` link is a reference for staleness, anchors and cycles, but it acts as an association when its target is deleted: it does not block the delete, it stays live, and it shows the target's name with the state `deleted` and no attention level (Pratik, 2026-12-24, review of the lesson 11 plan). An `untyped` link, such as every plain "@" mention, says "this note mentions X", not "this note depends on X". Example: three daily notes mention the task "Fix sink". The task can be deleted, the three notes still show its name, and the mentions are live again when the task is restored. Without the last part, the three notes would show an urgent dot that nothing but an unlink can clear. exception-to [[D86]] derived-from [[D117]]

**D320** `rule` #synergy #api #save: A save that declares a link it can't create answers 409 `save_conflict` with `conflicts: [{ relationshipId, reason }]`, one for each such link, and writes nothing; the reasons are `locked`, `target_deleted` and `source_deleted`, checked in that order (Pratik, 2026-12-24, review of the lesson 11 plan). Example: the author types "@Fix sink" in one tab and deletes that task in another, and then the first tab saves. A 404 would look like "this note does not exist", and every later autosave would fail the same way. With the names, the editor turns those marks into plain text and saves again, so no typing is lost. An id that never existed or belongs to another user still answers 404 `not_found` ([[D209]]). derived-from [[D287]] derived-from [[D301]]

**D309** `rule` #synergy #api #restore: A repeated delete answers 200, writes nothing and records no event. The rest of this rule is deferred with restore ([[D323]]): a repeated restore of an entity answers 200 and runs the restore decision again for the links of its delete that are not back: it brings back those whose cause is gone, and lists the rest with the reasons of now (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). A retry is safe: it records `relationship.restored` only for a link that comes back, and no second `entity.restored`. A delete and a restore never move `version`, `revision` or `content_seq`. derived-from [[D272]] derived-from [[D119]]

**D310** `decision` #synergy #outbox #restore: Restore's two kinds are deferred with it ([[D323]]); the MVP adds `entity.deleted` only. Deletes and restores have three event kinds of their own, `entity.deleted`, `entity.restored` and `relationship.restored`, and each link that goes with its entity also records its `relationship.deleted` (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). `entity.restored` carries `notRestored`, with the reasons at that time. An event that is not written when it happens can't be made later. derived-from [[D119]]

## Read path

1. The guarded route reads the caller's relationships joined to the target index rows: one query per page, cursor-paged.
2. For each link it decides the **availability** of the related entity on the server, before any resolver runs: unknown (the type's provider isn't registered; shown like locked), locked (the type's `entitlement` isn't enabled for the caller), deleted, redacted (later), or live. It belongs to the entity and not to the link: a live link can point at a deleted entity. Then, for a reference, the marks (`edited`, `changed`) and the attention level (`urgent`, `standard`) from the snapshot (`to_version`, `to_revision`) and the target's index row ([[D283]]), and "passage removed" from `anchor_removed_in_version`, the strongest mark ([[D302]]).
3. Inline and minimal mentions need nothing more. Card and preview mentions are grouped by provider and resolved with one batched `resolve` call each, through the render cache keyed by (entity, `content_seq`, display type). The MVP has neither ([[D326]]).
4. The cache holds render data only. Status, availability and marks are read fresh from the index on every request, including those of links shown inside a live preview: a preview's render data carries relationship ids and nothing else about them.
5. The response is the resolved link (frozen as a zod schema in `/contracts`): relationship, target index fields with their availability, marks, and render data when asked for. An entity's read response also carries the roll-up of its outgoing references (`rollUp`: the strongest attention level among them, and the ids of the references at that level) and an ETag: a hash of the response's JSON, so it changes when any field does ([[D271]]). One query reads the references (`listOutgoingReferences`, sorted by `created_at, id` so the ETag stays stable), and the same pure function that decides a list item's marks decides each one.

**D208** `decision` #synergy #cache: The render cache holds render data only; status, availability and marks are read fresh on every request, including for links inside a live preview. derived-from [[D177]] derived-from [[D175]]

## API

For implementation rules, see the [[08-engineering/standards/features/synergy|Synergy engineering standard]].

**D337** `rule` #synergy #api: A feature creates an entity with `createEntity` and saves it with `saveEntity`, and each call requires `refs`: what the content refers to, with the relationships that this save creates, or `'none'` for an entity without rich text (Pratik, 2026-12-31). So a feature cannot store a text and forget its links. `createEntity` also decides between a create and a replay ([[D272]]).

A feature learns four calls, all in `@sidekick/synergy/server`, each with its endpoint's context first ([[D335]]):

- `createEntity`: registers the entity, lets the feature insert its own row, and saves the refs of its content; a repeated id is a replay or `id_in_use` ([[D272]]).
- `saveEntity`: checks `contentSeq`, bumps the revision or version, and saves the refs of the new content.
- `deleteEntity`: refuses `delete_blocked` or tombstones the entity and its outgoing links ([[D308]]).
- `getEntity`: reads the entity's index row; it takes `tx`, because it only reads.

The create of a note, in `createNoteEndpoint` (`packages/features/_sandbox/notes/src/server.ts`); `toRefsToSave` there joins `extractRefs(body)` with the request's new relationships, and a task passes `refs: 'none'`:

```ts
const { id, title, body } = request;

return createEntity(context, {
   id,
   provider: FEATURE_KEY,
   type: ENTITY_TYPE.NOTE,
   displayName: title,
   title,
   refs: toRefsToSave(request),
   find: () => findNote(context.tx, id),
   matches: (stored) =>
      stored.title === title && isDeepStrictEqual(stored.body, body),
   insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
});
```

Entity content (create, save, delete) goes through each provider's own routes, which call Synergy in the same transaction. A provider's save answers 409 `save_conflict` with `conflicts: [{ relationshipId, reason }]` ([[D320]]), and its `DELETE` answers 200 with an empty body, or 409 `delete_blocked` with `referencedBy` ([[D308]]). Synergy's routes, all through `withApiGuard`, under `/api/synergy`:

| Method and path                         | Request                                                   | Response                                          | Errors                                                                           |
| --------------------------------------- | --------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /entities/:id`                     | `If-None-Match` (optional)                                | index fields, `rollUp`, `tags` (sorted by name), `ETag`; 304 when unchanged | `locked`, `not_found`                                                            |
| `PATCH /entities/:id/status`            | `{ status: 'active' \| 'deprecated' }`                    | the same body as `GET /entities/:id` (roll-up included), new `ETag` | `validation_failed` (`superseded` too), `entity_superseded` (409, while superseded), `locked`, `not_found` |
| `GET /entities/:id/versions`            | `cursor` (optional, opaque)                               | 20 versions, newest first, from 1; `nextCursor`   | `invalid_cursor` (400), `locked`, `not_found`                                    |
| `GET /entities/:id/relationships` | `direction` (`out` default, or `in`), `type` (optional), `cursor` | 20 relationships, newest first, each with `relatedEntity` (name, type, status and `availability`) and, for a reference, `mark` and `attention` when there is something to show; `nextCursor` | `validation_failed`, `invalid_cursor` (400), `locked`, `not_found` |
| `POST /relationships`                           | `role`: `solo` (default; id, from, to, type, label, `confirm`), `list` (id, from, type, label, `members: [{ id, toId }]`) or `member` (id, `parentId`, to, `after`); `Idempotency-Key` (optional) | the relationship; a list with its `members`                 | `cycle`, `locked`, `deprecated_vocabulary`, `confirmation_required` (with `referencedBy`), `id_in_use`, `idempotency_key_reused`, `invalid_idempotency_key`, `not_a_list`, `not_a_member`, `not_found` |
| `GET /relationships/:id`                        | none                                                      | the live relationship; a list with its live `members` in position order; no `anchoredText` for a locked target ([[D324]]) | `not_found` (also deleted)                                                       |
| `PATCH /relationships/:id`                      | label (`null` clears), type, `attached`, `after` (a member's place: a member id or `null` for first) | the relationship; a list with its live `members`  | `cycle`, `locked` (not for a removal or a move), `deprecated_vocabulary`, `not_a_member`, `type_fixed`, `not_found` |
| `DELETE /relationships/:id`                     | none                                                      | 200, empty body; a repeat is 200 too, with no new event | `not_found` (a missing or foreign id only)                                                                      |
| `PATCH /relationships/:id/snapshot`             | `{ toVersion, toRevision }`: the target's counters the author saw ("still holds") | the relationship; a repeat is 200 and writes nothing | `not_found`, `locked`, `not_a_reference` (422), `snapshot_outdated` (409)                                                  |
| `POST /relationships/resolve`                   | `[{ relationshipId, display }]`                           | resolved links, in request order                  | none per item: a missing one resolves as not found                               |
| `GET /relationships` (after the MVP, [[D326]])  | `type`, cursor                                            | resolved links page, across every provider        | none                                                                             |
| `GET /search`                           | `q`, type, provider, status, tag, cursor                  | index rows page                                   | none                                                                             |
| `GET /tags`                             | `cursor` (optional)                                       | 100 tags in use, sorted by name; `nextCursor`     | `invalid_cursor` (400)                                                           |
| `POST /entities/:id/tags`               | `{ name }`                                                | the tag, `{ id, name }`; a repeat gives the same 201 | `validation_failed`, `locked`, `not_found`                                    |
| `DELETE /entities/:id/tags/:tagId`      | none                                                      | 200, empty body, also when the tag is not on the entity | `locked`, `not_found`                                                      |
| `PATCH /tags/:id`                       | `{ name }`                                                | the tag                                           | `validation_failed`, `tag_name_in_use` (409), `not_found`                        |
| `GET /relationship-types`                   | none                                                      | vocabulary                                        | none                                                                             |

`role` decides which fields a relationship has in these responses ([[D331]]):

- A `solo` has a target: `toId`, the snapshot (`toVersion` and `toRevision`) and, for a link to words of the target, `anchoredText`.
- A `member` has the same fields, plus `parentId` (its list) and `position`.
- A `list` has none of them. It has `members`: its live members in position order.

Each role has one shape. A list has its `members` in the answer of a `GET`, a `POST` and a `PATCH`, so a client can put any of these answers in its cache.

`POST /relationships/resolve` is how a client asks for card and preview data: the server never parses content, so only the client knows each mention's display type.

### "Page updated"

**D210** `decision` #synergy #concurrency: A page learns that its entity changed elsewhere by asking `GET /entities/:id` with `If-None-Match`, which answers 304 while nothing changed; pushing changes waits for post-MVP. derived-from [[D63]]

A page someone is viewing or editing can learn that the entity changed elsewhere (another device, an agent, a bot) and offer "Page updated, reload". The foundation is already in the API: `GET /entities/:id` with `If-None-Match` and the ETag it last received answers 304 with no body while nothing changed, so a check is one indexed read. Any module's page can use it, because the check is per entity in Synergy, not per module.

- **MVP client strategy** (built with the shared editor, not in Phase 3): check when the tab regains focus or becomes visible, and every 30 seconds while it is visible; tabs of one browser tell each other through `BroadcastChannel`. While editing, the banner warns early; the 409 merge still protects the save.
- **Post-MVP: push** instead of polling, fed by the outbox (server-sent events or Supabase Realtime broadcast from the server). It changes how the client hears about a change, not the API.

### An app that is older than the content

**D338** `rule` #synergy #content: An editor never saves a note that it could not read. The shared editor sets `enableContentCheck` in Tiptap, and after a `contentError` it stops each save and asks the user to reload the app (Pratik, 2026-12-31, review before 3b).

`contentSeq` finds old content. It does not find an old app:

1. The laptop has the new app. It saves a note with a new kind of mark, and `contentSeq` is 7.
2. The phone has an old app: its tab stayed open since last week, and an open tab keeps its JavaScript until it reloads. It opens the note and gets the newest body and the baseline 7.
3. The old editor does not know the mark. Tiptap then shows an empty page and writes only a warning to the console.
4. The user types one word. The phone saves that word with baseline 7, the server is also at 7, and the old text is gone.

For the server, this save looks like an author who deletes all text. Only the editor knows that it could not read the note. A tab that is already open cannot get this check later, so the first version of the shared editor has it.

The check finds a mark or a block that the editor does not know. It does not find a new attribute on a mark that the editor knows: Tiptap drops the attribute with no error (tested with Tiptap 3.35.3). So the first change of the content format adds a check on the server: each save sends the version of the format, and the server refuses a save with an older version or with none. No work is necessary before that change.

### Errors

**D209** `decision` #synergy #api #security: Another user's ids answer `not_found`, the same as ids that never existed, so a response never reveals whether an id exists. derived-from [[D172]]

**D282** `rule` #synergy #api #security: A malformed path id (not a UUID) answers `not_found` with status 404, the same as a missing, deleted or foreign id, in every endpoint (Pratik, 2026-12-12 and 2026-12-13, Synergy lesson 7). The endpoint's `params` schema checks the id with `z.uuid()` (`idParamsSchema`), and the wrapper runs it before any query ([[D333]]), so Postgres never throws on the cast, and the three cases give one answer. 400 was considered and rejected: it would tell a caller which ids are well-formed. derived-from [[D209]]

| Error code                                                                                                    | HTTP |
| ------------------------------------------------------------------------------------------------------------- | ---- |
| validation failure, `invalid_cursor`, `invalid_idempotency_key`                                               | 400  |
| not signed in (from the guard)                                                                                | 401  |
| `locked` (an entity, or a link into a provider, the account doesn't have, [[D324]])                                                      | 403  |
| `not_found`: also for another user's ids, so a response never reveals whether an id exists                    | 404  |
| `stale_content`, `save_conflict`, `delete_blocked`, `anchor_referenced`, `cycle`, `confirmation_required`, `entity_superseded`, `id_in_use`, `snapshot_outdated`, `tag_name_in_use` | 409  |
| `deprecated_vocabulary`, `idempotency_key_reused`, `not_a_reference`, `not_a_list`, `not_a_member`, `type_fixed`, `mention_not_allowed`, `member_not_mentionable`, `relationship_not_mentioned`, `anchor_not_allowed`, `relationship_not_anchored`, `self_relationship` | 422  |

An error body is `{ code }`, with any details beside it (`{ code: 'confirmation_required', referencedBy: 3 }`); details are values, never words.

**D287** `rule` #synergy #api: 400 is for a request whose shape is wrong (a zod schema could refuse it), 422 for a well-formed request that a rule over stored data or the row's role refuses, and 409 for a conflict with a row's state that a new read can change; each 422 refusal gets its own code, never `validation_failed`, which stays a 400 with `issues` (Pratik, 2026-12-17 and 2026-12-18, Synergy lesson 8). One code has one body. derived-from [[D209]]

## Sneak Peek Link

**D251** `decision` #synergy #react: The Sneak Peek Link takes plain data only, the resolved link and a `words` dictionary; the host fetches the link and translates its references, so no function and no i18n provider crosses into the component. derived-from [[D186]] derived-from [[D249]] derived-from [[D250]]

Lives in Synergy (`/react`) and builds on `ui` primitives. It renders on the server and in the browser, owns the frame and every state, and calls the registered renderers with the resolved render data. The display type belongs to each mention.

```tsx
// a server component in apps/app
const t = await getTranslations();
const link = await synergy.resolve(request); // MessageRefs, keys only
<SneakPeekLink link={link} words={translateRefs(link, t)} />;
// words: { "sandbox-notes.type.note": "Note", "synergy.state.no_longer_linked": "No longer linked", … }
```

- **`translateRefs(link, t)`** (Synergy, `/react`) walks the link, collects every `MessageRef` (the provider's and Synergy's own state and relation words) and returns plain key-to-text pairs. When one key appears with different `values`, the dictionary key includes the values.
- **Plain data only.** A server component can't pass a function to a client component, so the earlier transport prop (`resolveLinks(requests) => Promise<ResolvedLink[]>`) is gone (Pratik, 2026-11-06). The host makes the request: Sidekick's server component calls the resolve handler directly for first paint; when the editor inserts a link, a client wrapper in the App, whose fetch code lives in a client module, calls `POST /relationships/resolve` with the session cookie and translates with next-intl's client `useTranslations`; a third party calls the API with its own credentials and translates with Synergy's exported catalog and the providers'.
- **Overrides the PRD and spec** ([[D186]]): the component stays host-agnostic with no app-wide context; only the transport moves out of it, into the host.
- **No i18n library inside the component**, the same rule as `ui` ([[D249]]). It works in any host, and it is "data in, HTML out", the easiest thing to test.

## Content helpers

**D211** `decision` #synergy #save: Every provider builds the save call's sets with the shared `extractRefs`, and the quote re-matcher asks the user when a match is weak instead of guessing. derived-from [[D203]] derived-from [[D1]]

- **`extractRefs(content)`** walks Tiptap JSON and returns the mentioned relationship ids, each once, in document order (lesson 9), and each `anchor` mark's relationship id with the text it covers (lesson 10). It never throws and does not check the ids; the provider parses the result with `entityRefsSchema`. A `relationship` or `anchor` mark with no id reads as an empty id, never as no mark, so the save is refused with 400 `validation_failed`. Read as no mark, it would let a broken editor remove every link of a note in one save, and the MVP has no restore. Every provider uses it to build the sets for the save call.
- **The quote re-matcher** finds a quote in new content: Markdown import and Refresh of captured external content use it to re-attach anchors. When the best match is weak, the user is asked instead of the match being guessed.
- **Post-MVP candidate:** a block-level patch endpoint for bots and agents, which handle whole Tiptap documents with marks they don't understand poorly.

## Testing

Integration tests through the guarded API are the main seam; the component is tested in Vitest browser mode with MSW ([[03-system-design/non-functional/testing/testing-layers|Testing layers]]). Synergy adds:

- **Race tests with two database connections:** a save of the target while it is open elsewhere (the stale save gets 409, and the passage link it declares is not made), a delete and a new reference into the same target (one fails), and two references that would close a loop (one fails).
- A test pinning spec story 71 ("dep wor" finds "deep work"), tuning trigram `word_similarity` until it passes.

## Design decisions

Each decision lives in its own page here; the [[06-decisions/log|decisions log]] lists them with dates.

- [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]]
- [[03-system-design/functional-design/04-synergy/capture-external-content|Capture external content]]
- [[03-system-design/functional-design/04-synergy/content-sequence|Content sequence]]
- [[03-system-design/functional-design/04-synergy/lexicon-highlighting|Lexicon highlighting]]
- [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]]
- [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]]
- [[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]]
- [[03-system-design/functional-design/04-synergy/violations-and-exceptions|Violations and exceptions]]

## Decision history

- 2026-12-31 · accepted · An editor never saves a note that it could not read ([[D338]]); a reader of the outbox reads the links again after `entity.content_saved` (review before 3b)
- 2026-12-25 · accepted · Tags are added by name and removed by id ([[D328]]), only tags in use are listed ([[D329]]), the format ([[D330]]); `POST /tags`, `/tags/:id/applications` and `invalid_tag` are gone (planning of Synergy lesson 12)
- 2026-12-30 · accepted · One folder for each noun and one file for each operation, code in the smallest folder that holds all its users ([[D332]]); the entry points and the API are the same (review before 3b)
- 2026-12-30 · revised · What the caller may see of an entity is its `availability`, a field of `relatedEntity`; it was `state`, a field of the link (review before 3b)
- 2026-12-30 · accepted · The relationship that the API returns is a union on `role` ([[D331]]); the JSON is the same, except that `PATCH /relationships/:id` answers a list with its `members` (review before 3b)
- 2026-12-25 · accepted · Delete, `save_conflict` and the entitlement check on every named entity built; a write refuses an unknown entity and a read shows it ([[D327]]); corrected: only links get a deletion batch id, not the entity (Synergy lesson 11)
- 2026-12-24 · accepted · Scope review: no restore in the MVP ([[D323]]), a locked module never answers ([[D324]]), `untyped` is an association ([[D325]], replaces [[D319]]), and what else the MVP leaves out ([[D326]])
- 2026-12-24 · revised · After the review of the lesson 11 plan: the reasons and their order ([[D306]]), one rule set for restores ([[D281]]), a repeated restore tries again ([[D309]]); `untyped` links don't block a delete ([[D319]]); a save names the links it can't create ([[D320]])
- 2026-12-23 · accepted · A restore brings back what it can and reports the rest ([[D306]], replaces [[D207]]); entitlements ([[D307]]), the count on a refused delete ([[D308]]), repeats ([[D309]]) and outbox kinds ([[D310]]) (planning of Synergy lesson 11)
- 2026-12-22 · accepted · Anchors work like mentions: no `addAnchor`, `entity_anchors` or anchor receipt; the target's save declares a link into its passage ([[D299]] to [[D302]]); no link from an entity to itself ([[D303]]) (planning of Synergy lesson 10)
- 2026-12-22 · accepted · The save call's mention part built (Synergy lesson 9): a mark on a tombstone changes nothing ([[D296]]), one tombstone rule ([[D297]]), repeat-safe declared links ([[D298]]), three new 422 codes
- 2026-12-20 · accepted · `is_system` only keeps a type out of the picker; write rules stay in code by key, with a revisit trigger ([[D294]]); supersede is one create call ([[D293]]) and the cycle check walks two graphs ([[D295]]) (design session before Synergy lesson 9)
- 2026-12-19 · accepted · Relink is a target save that points old marks at a live link, not a restore (clarifies [[D98]]); sources mention only lists and solos ([[D290]]) (design session before Synergy lesson 9)
- 2026-12-19 · accepted · Lists and supersede built: the composite FK and generated `parent_role` ([[D285]]), server-made fractional positions ([[D286]]), status codes ([[D287]]), confirm-then-act ([[D288]]), superseded status owned by its links ([[D289]]); `GET /relationships/:id` (Synergy lesson 8)
- 2026-11-24 · accepted · The outbox built: event kinds with typed payloads, insert-only for `app_runtime`, read by `outbox_reader`, processed below the snapshot's xmin; version 1 logged at creation; the ETag is a hash of the response ([[D271]]) (Synergy lesson 5)
- 2026-11-14 · accepted · `version_log` is append-only (Synergy lesson 3 follow-up)
- 2026-11-14 · accepted · Every repository write inside `withUserLock`, enforced by lint ([[D265]]); actor kind `human`; the lock keyed on the session's user (Synergy lesson 3)
- 2026-11-06 · accepted · Words from catalogs ([[D201]] revised), message references ([[D250]]), the Sneak Peek Link takes plain data ([[D251]]); `apps/web` is now `apps/app`
