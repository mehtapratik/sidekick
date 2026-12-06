---
publish: true
id: harness.architecture-invariants
title: Architecture Invariants
created: 2026-09-19
updated: 2026-12-06
kind: guidance
version: 1.3.0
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

**D273** `rule` #naming #typescript: Every function name is a verb phrase (Pratik, 2026-12-02): `create*` builds a value (`createErrorResponse`, `createOwnRowCondition`), `to*` converts one shape into another (`toEntity`, `toUtcTimestamp`), and `is*`, `get*`, `list*`, `with*`, `require*` and `match*` keep their usual meaning. Use `add*` only when the function changes what you pass in. Names a framework fixes (`proxy`, `register`, `getStaticPaths`) are exempt. No lint rule enforces it: a rule cannot tell a noun from a verb without an allowlist that costs more than it saves.

## Indexed access

**D274** `rule` #typescript #database: `noUncheckedIndexedAccess` is on in `tsconfig.base.json` (Pratik, 2026-12-06), so `rows[0]`, `const [row] = …` and `array[i]` have type `T | undefined`. When a query must return a row (an `insert`, `update` or `delete` with `.returning()`, or a `select` the code just proved exists), wrap the result in `requireRow` from `@sidekick/core/db`: `const row = requireRow(await tx.insert(…).returning())`. It returns the first row or throws. When a missing row is a normal answer (`getEntity`), keep `const [row] = …` and handle `undefined`. Do not silence the type with `!` or `as`.
## Imports inside a package

**D275** `rule` #imports #typescript: Inside a package, a relative import names the file that defines the thing, never a barrel (an `index.ts` that only re-exports): write `from '../contracts/entity'`, not `from '../contracts'` (Pratik, 2026-12-05, Synergy lesson 6). A barrel exists for what leaves the package, so it may stay in `package.json` `exports`. An `index.ts` that defines code is not a barrel. The lint rule `sidekick/no-barrel-imports` enforces it in `packages/` and `apps/`. Related: never import a package's own public entry (`server.ts`) from inside it; no lint rule enforces that yet. [[D21]] bans barrel exports in apps; this rule bans importing them. derived-from [[D21]]

## File names inside a package

A file is named for what it holds (Pratik, 2026-11-24, Synergy lesson 5):

- **Plural for operations over many rows:** one table's queries, such as `repository/entities.ts` and `repository/versions.ts`.
- **Singular for one concept or shape:** `repository/actor.ts` (the `Actor` type), `contracts/entity.ts` (the `Entity` schema), `api/entity.ts` (how an entity is answered).
- **The table's name for a schema file:** `db/schema/entity-index.ts`, `version-log.ts`, `outbox.ts`.
- **The action for a route handler:** `api/read-entity.ts`, `api/change-entity-status.ts`, one handler per file. Pieces two handlers share go in the concept's file (`api/entity.ts`), never in another handler's file.
- **A test file mirrors the file it tests:** `entity.ts` and `entity.test.ts`.
