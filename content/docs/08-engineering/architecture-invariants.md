---
publish: true
id: harness.architecture-invariants
title: Architecture Invariants
created: 2026-09-19
updated: 2026-12-31
kind: guidance
version: 1.11.0
tags:
   - ai-coding
   - architecture
   - invariant
   - agent-guidance
   - api
   - nextjs
---

Before changing code, use the relevant system-design note as the source of truth. Always preserve the package dependency direction, public-API boundary, centralized copy policy, and server/client runtime separation.

- [[03-system-design/non-functional/monorepo/dependency-flow|Dependency flow]]
- [[03-system-design/non-functional/api/api-first|API-first]]
- [[03-system-design/non-functional/content/centralized-copy|Centralized copy]]
- [[03-system-design/non-functional/nextjs/server-actions|Server actions]]
- [[best-practices|Implementation checklist]]

## Function names

**D273** `rule` #naming #typescript: Every function name is a verb phrase (Pratik, 2026-12-02): `create*` builds a value (`createETag`, `createOwnRowCondition`), `to*` converts one shape into another (`toEntity`, `toUtcTimestamp`), and `is*`, `get*`, `list*`, `with*`, `require*` and `match*` keep their usual meaning. Use `add*` only when the function changes what you pass in. Names a framework fixes (`proxy`, `register`, `getStaticPaths`) are exempt. No lint rule enforces it: a rule cannot tell a noun from a verb without an allowlist that costs more than it saves.

## Indexed access

**D274** `rule` #typescript #database: `noUncheckedIndexedAccess` is on in `tsconfig.base.json` (Pratik, 2026-12-06), so `rows[0]`, `const [row] = …` and `array[i]` have type `T | undefined`. When a query must return a row (an `insert`, `update` or `delete` with `.returning()`, or a `select` the code just proved exists), wrap the result in `requireRow` from `@sidekick/core/db`: `const row = requireRow(await tx.insert(…).returning())`. It returns the first row or throws. When a missing row is a normal answer (`getEntity`), keep `const [row] = …` and handle `undefined`. Do not silence the type with `!` or `as`.
## Imports inside a package

**D275** `rule` #imports #typescript: Inside a package, a relative import names the file that defines the thing, never a barrel (an `index.ts` that only re-exports): write `from '../contracts/entity'`, not `from '../contracts'` (Pratik, 2026-12-05, Synergy lesson 6). A barrel exists for what leaves the package, so it may stay in `package.json` `exports`. An `index.ts` that defines code is not a barrel. The lint rule `sidekick/no-barrel-imports` enforces it in `packages/` and `apps/`. Related: never import a package's own entry point (`server.ts`, `contracts.ts` or `react.ts`) from inside it. Lint refuses that from a noun folder or `src/commons/` ([[D332]]). [[D21]] bans barrel exports in apps; this rule bans importing them. derived-from [[D21]]

## Decide, then act

**D276** `rule` #typescript #architecture: A write that has rules to apply is split in two (Pratik, 2026-12-04, Synergy lesson 6). A pure function decides (given the current row and the requested change it returns the next row, the events and the verdicts) and a thin shell reads, checks, writes and records. `createRelationshipUpdatePlan` and `createRelationshipUpdateEvents` in Synergy are the model. Write the rules as data (`filter` and `map` over a list of `{ when, event }` entries) and use native array methods; no `let`, no `push`, no Ramda and no home-made combinators. A generic helper is extracted only when a third real case needs it (rule of three): `createOrReplay` and `createPage` each waited for their second or third caller. A `require*` function only checks and throws; what the caller needs afterwards comes from a `read*` function. A guard clause is the one `if` we keep. A decision rule stays visible in the shell, not hidden in a helper. Related: [[D273]].

## One noun for a stored connection

**D277** `rule` #naming #synergy: In code the stored connection between two entities is a **relationship**, and its vocabulary is a **relationship type** (Pratik, 2026-12-05 and 2026-12-08, Synergy lesson 6). Not `relation` (it clashes with Postgres and with Drizzle's `relations`) and not `link` (it clashes with Tiptap's `Link` mark, `next/link` and `LinkableTypeServer`). Routes, tables, files, types and functions all say `relationship`; user-facing copy may still say "link". Kept: the verb "to link", `LinkableTypeServer` and `LINKABLE_TYPES` (the verb form the overview uses), and the product name "Sneak Peek Link". Words with fixed meanings: `availability` is what the caller may see of an entity (`live`, `locked`, `deleted` or `unknown`), and `live` means not deleted and allowed; `state` is kept for the link itself (`no_longer_linked`); `active` is a status (an entity or type); `get*` returns one row, `list*` returns a page; a related entity is the entity at the other side of a relationship from the one you list. derived-from [[D273]]

## Type names by layer

**D284** `rule` #naming #typescript #database: A type tied to the database ends in `Row`, or `Rows` for a composite of rows (`EntityIndexRow`, `MemberRelationshipRow`, `RelationshipDetailRows`, `ListRelationshipDetailRows`); a contract type that crosses a package or API boundary has no suffix (`Relationship`, `RelationshipsPage`) (Pratik, 2026-12-17, Synergy lesson 8). The suffix tells a reader which side of the mapper a value is on. Extends the coding standard "Name a type by its layer".

## Rows with different shapes

**D331** `rule` #typescript #database #api: When the rows of one table have different shapes, one column names the shape and the type is a union on that column, never one type with optional fields (Pratik, 2026-12-30). Four places have the same shapes: the table's CHECK constraints, the row type, the contract (`z.discriminatedUnion`) and the mapper (one function for each shape). `Relationship` is the model: `role` is `solo`, `member` or `list`, a solo and a member have a target, and a list has its members. Code that has checked `role` then has the exact fields, and a response that lacks a field of its role fails the contract instead of reaching a screen. One value of the column means one shape in every response: a create, a read and an update answer a list the same way, so one contract is enough. One function narrows a row as it leaves the database (`toRelationshipRow` in `commons/relationship-row.ts`); it throws for a row that does not fit its role, because the CHECK constraints already refuse one. A field that any shape may lack, such as `label`, stays optional. Related: [[D278]], [[D284]].

## Reading jsonb

**D278** `rule` #typescript #database: Every `jsonb` column is read through one mapper function that parses the value with the schema from `contracts` (`toNote` in the notes provider) (Pratik, 2026-12-09, Synergy lesson 6). Drizzle types a `jsonb` column as `unknown`; the check happens at runtime, in that one place. Never write `as` on a database value, and never use `$type<>()` in place of a check: it only claims a shape. Drizzle's `customType` would hide the parse inside the schema and run it on every read; look at it again only when many places read the same column and the rule gets forgotten (rule of three).

## Where code lives in a package

**D332** `rule` #architecture #monorepo #lint: Code lives in the smallest folder that holds all its users. It starts in the file of the operation that needs it, and it moves only when a second user needs it: to `commons/` of its noun, then to `src/commons/`, then to another package: `@sidekick/synergy` if it knows entities, else `@sidekick/core` (Pratik, 2026-12-30). A package has one folder for each noun and one file for each operation, and no layer folders such as `api/` or `repository/`. An operation that combines two nouns is a top-level file of `src/`. Lint (`sidekick/no-cross-slice-imports`) checks it in every feature and platform package.

Synergy is the model:

```text
packages/platform/synergy/src/
   server.ts  contracts.ts  react.ts   what other packages import
   commons/                            what two or more nouns use
      contracts/  db-schema/
   db/            migrations/, schema.ts (for drizzle-kit only)
   entity/        register-entity.ts, read-entity.ts, delete-entity.ts, ...
      commons/    entity-response.ts, roll-up.ts, contracts/
      db-schema/  entity-index.ts
   relationship/  create-relationship/, update-relationship.ts, ...
      commons/    relationships.ts, relationship-checks.ts, ..., contracts/
      db-schema/  relationships.ts, relationship-types.ts, idempotency-keys.ts
   tag/           apply-tag.ts, remove-tag.ts, rename-tag.ts, list-tags.ts
      commons/    tags.ts, contracts/
      db-schema/  tags.ts, tag-applications.ts
   version-history/  list-versions.ts, commons/contracts/, db-schema/
```

| Who uses the code                  | Where it lives                                                  |
| ---------------------------------- | --------------------------------------------------------------- |
| one operation                      | `<noun>/<operation>.ts`                                         |
| two or more operations of one noun | `<noun>/commons/`                                               |
| two or more nouns                  | `src/commons/`                                                  |
| two or more packages               | `@sidekick/synergy` if it knows entities, else `@sidekick/core` |

- **An operation is an endpoint, or a function that a feature calls.** In Synergy, `applyTagEndpoint` is one, and so is `createEntity`, which a provider calls. Its file holds everything it needs: the contract, the endpoint, the queries and the mappers. It reads from the top: its contract if it has one, then its constants and schemas, then the endpoint or the exported function, then what it calls, in the order of the calls. `tag/list-tags.ts` holds `PAGE_SIZE` and `tagCursorSchema`, then `listTagsEndpoint`, then `listTagsInUse`.
- **Only an entry point imports an operation:** `server.ts`, and `react.ts` for components, and a top-level file of `src/` that combines two nouns, such as `src/create-entity.ts` (`registerEntity` of `entity/` and `saveEntityRefs` of `relationship/`). No other operation imports another one, and no `commons/` file imports one. `contracts.ts` imports contracts only. When `list-tags.ts` and `rename-tag.ts` both needed `selectLiveTagUses`, it moved to `tag/commons/tags.ts`.
- **A noun does not import the code of another noun.** An entity's delete tombstones its outgoing links, so `createTombstone` sits in `src/commons/relationships.ts`, not in `relationship/commons/`. So the folder shows who uses the code: a change in `tag/commons/` can affect only tags, and `src/commons/` never imports the code of a noun.
- **Tables and contracts are shapes, and stay with their noun.** They sit in `<noun>/db-schema/` (one file for each table) and `<noun>/commons/contracts/`, and any noun may import them. `relationship/db-schema/relationships.ts` imports `entityIndex` from `entity/db-schema/` for its foreign keys. `src/db/schema.ts` re-exports every table for drizzle-kit only, so code imports a table from its `db-schema/` file.
- **The browser is a user.** A schema that `contracts.ts` exports lives in a `commons/contracts/` folder, and a contract imports only other contracts. A schema in an operation file would bring `server-only`, the session and the database code into the browser: in a test, a login page that imported one failed `next build` with 16 errors. A schema that only the server reads stays in its operation, such as `moveRelationshipSnapshotRequestSchema`.
- **An operation of more than about 500 lines becomes a folder with the same name.** Its main file keeps the name: `relationship/create-relationship/create-relationship.ts`, with `create-relationship-list.ts` and `idempotency.ts` beside it.
- **A file is named for its job.** No `types.ts`, `utils.ts`, `facade.ts` or `index.ts`: `commons/paging.ts`, `relationship/commons/relationship-positions.ts`.
- **Before you write a helper, search the package.** If another operation has it, move it up to the `commons/` that holds both users. Do not copy it.
- **A unit test sits beside the file it tests**, as `<file>.test.ts`. Integration tests stay in `tests/integration/`.
- **Synergy is the model.** The two sandbox packages have one noun each, and keep one `server.ts`.

## Endpoints and errors

**D333** `rule` #api #architecture: Every endpoint is a definition, not a function: `defineEndpoint` from `@sidekick/core/api` makes it, or `defineEntityEndpoint` from `@sidekick/synergy/server` when it works with entities, in any package (Pratik, 2026-12-30). The definition names the schemas of the route's segments, the query and the body, the status of a success, and whether the answer has an ETag. `handle` does the work: it gets the parsed input and the context, never the request, and returns the JSON of the answer, or nothing. So no endpoint can parse its input in its own way or in another order, and `withApiGuard` takes nothing else. The wrapper runs a check only when the check needs no knowledge of the operation: a replay ([[D272]]) and a confirmation stay in `handle`.

**D334** `rule` #api #typescript: An expected failure is thrown, from any depth, as an `ApiError`: a code, its status, and facts that a client can act on (Pratik, 2026-12-30). `SynergyError` is Synergy's `ApiError`, and its code gives the status. The guard rolls the transaction back ([[D268]]) and answers with it. Anything else that is thrown is a bug: the guard logs it and answers 500. So an endpoint has no `try`/`catch` for a failure, and no function returns a result with an `ok` field.

**D335** `rule` #typescript #architecture: A function that writes, or whose answer depends on the caller, takes the context as its first argument; a function that only reads rows takes `tx` (Pratik, 2026-12-30). `SynergyContext` holds the transaction, the user, the actor, the linkable types and the caller's enabled features. A pure decision takes only the part it reads (`EntityAccess`). The context is an argument and not an `AsyncLocalStorage`, so a signature shows what a function needs, and a test or a job passes its own.

- **Copy `tag/rename-tag.ts`** for an endpoint with entities, and `apps/app/src/app/api/health/route.ts` for one without. [[03-system-design/non-functional/security/with-api-guard|With API Guard]] teaches both, with the route file and a test.
- **The lock follows the method.** Every method except `GET` and `HEAD` takes the user's lock first. There is no option to turn it off, and none to turn it on for a read.
- **`handle` never returns a `Response`.** It returns data, and the definition's `status` and `etag` decide the answer.
- **Below the endpoint, pass the context, not its parts** ([[D335]]). `deleteEntity(context, { id, provider, type })`, not `deleteEntity(tx, { ..., actor })`. No payload type of Synergy holds `actor`, `linkableTypes` or `enabledFeatures`. `withUserLock` wraps work whose first argument is the context.
- **A new feature adds no wrapper.** Its endpoints use `defineEntityEndpoint`, and its route files use the registry's `withSynergyContext` and its own `feature` key.
- **Not yet decided:** a stream or a file upload. The first one needs a decision, because a stream must not hold the transaction open.

## File names inside a package

A file is named for what it holds (Pratik, 2026-11-24, Synergy lesson 5):

- **Plural for operations over many rows:** queries that several operations share, such as `commons/entities.ts` and `relationship/commons/relationships.ts`.
- **Singular for one concept or shape:** `commons/actor.ts` (the `Actor` type), `entity/commons/contracts/entity.ts` (the `Entity` schema), `entity/commons/entity-response.ts` (how an entity is answered).
- **The table's name for a table file:** `entity/db-schema/entity-index.ts`, `version-history/db-schema/version-log.ts`, `commons/db-schema/outbox.ts`.
- **The action for an operation:** `entity/read-entity.ts`, `entity/change-entity-status.ts`, one operation per file ([[D332]]). Pieces two operations share go in `commons/` of the noun (`entity/commons/entity-response.ts`), never in another operation's file.
- **A test file mirrors the file it tests:** `entity-response.ts` and `entity-response.test.ts`.
