---
publish: true
id: harness.architecture-invariants
title: Package Structure
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.13.0
tags:
   - guidance
   - monorepo
   - architecture
   - imports
---

**D7** `rule` #monorepo: [[03-system-design/non-functional/monorepo/dependency-flow|Follow dependency flow]]. derived-from [[D57]]

**D21** `rule` #packaging: Apps must not re-export through barrels (`sidekick/no-barrel-exports`). Packages expose explicit paths with `exports` in `package.json`. A public entry point may re-export symbols. Do not expose a barrel through `main`. See [[D275]].

## Imports inside a package

**D275** `rule` #imports #typescript: Inside a package, a relative import names the file that defines the thing, never a barrel (an `index.ts` that only re-exports): write `from '../contracts/entity'`, not `from '../contracts'`. A barrel exists for what leaves the package, so it may stay in `package.json` `exports`. An `index.ts` that defines code is not a barrel. The lint rule `sidekick/no-barrel-imports` enforces it in `packages/` and `apps/`. Related: never import a package's own entry point (`server.ts`, `contracts.ts` or `react.ts`) from inside it. Lint refuses that from a noun folder or `src/commons/` ([[D332]]). [[D21]] bans barrel exports in apps; this rule bans importing them. derived-from [[D21]]

## Where code lives in a package

**D332** `rule` #architecture #monorepo #lint: Code lives in the smallest folder that holds all its users. It starts in the file of the operation that needs it, and it moves only when a second user needs it: to `commons/` of its noun, then to `src/commons/`, then to another package: `@sidekick/synergy` if it knows entities, else `@sidekick/core`. A package has one folder for each noun and one file for each operation, and no layer folders such as `api/` or `repository/`. An operation that combines two nouns is a top-level file of `src/`. Lint (`sidekick/no-cross-slice-imports`) checks it in every feature and platform package.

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

See [[08-engineering/standards/naming#File names inside a package|File names]] and [[08-engineering/workflows/adding-a-package|Adding a package]].

## Decision history

- 2027-01-01 · revised · [[D21]] prohibits barrel exports in apps. Packages may re-export symbols through explicit public entry points. Internal imports still follow [[D275]].
