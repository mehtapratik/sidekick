---
publish: true
id: harness.architecture-invariants
title: Architecture Invariants
created: 2026-09-19
updated: 2026-12-30
kind: guidance
version: 1.8.0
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

**D275** `rule` #imports #typescript: Inside a package, a relative import names the file that defines the thing, never a barrel (an `index.ts` that only re-exports): write `from '../contracts/entity'`, not `from '../contracts'` (Pratik, 2026-12-05, Synergy lesson 6). A barrel exists for what leaves the package, so it may stay in `package.json` `exports`. An `index.ts` that defines code is not a barrel. The lint rule `sidekick/no-barrel-imports` enforces it in `packages/` and `apps/`. Related: never import a package's own entry point (`server.ts`, `contracts.ts` or `react.ts`) from inside it. In a package with noun folders ([[D332]]) lint refuses that too. [[D21]] bans barrel exports in apps; this rule bans importing them. derived-from [[D21]]

## Decide, then act

**D276** `rule` #typescript #architecture: A write that has rules to apply is split in two (Pratik, 2026-12-04, Synergy lesson 6). A pure function decides (given the current row and the requested change it returns the next row, the events and the verdicts) and a thin shell reads, checks, writes and records. `createRelationshipUpdatePlan` and `createRelationshipUpdateEvents` in Synergy are the model. Write the rules as data (`filter` and `map` over a list of `{ when, event }` entries) and use native array methods; no `let`, no `push`, no Ramda and no home-made combinators. A generic helper is extracted only when a third real case needs it (rule of three): `createOrReplay` and `createPage` each waited for their second or third caller. A `require*` function only checks and throws; what the caller needs afterwards comes from a `read*` function. A guard clause is the one `if` we keep. A decision rule stays visible in the shell, not hidden in a helper. Related: [[D273]].

## One noun for a stored connection

**D277** `rule` #naming #synergy: In code the stored connection between two entities is a **relationship**, and its vocabulary is a **relationship type** (Pratik, 2026-12-05 and 2026-12-08, Synergy lesson 6). Not `relation` (it clashes with Postgres and with Drizzle's `relations`) and not `link` (it clashes with Tiptap's `Link` mark, `next/link` and `LinkableTypeServer`). Routes, tables, files, types and functions all say `relationship`; user-facing copy may still say "link". Kept: the verb "to link", `LinkableTypeServer` and `LINKABLE_TYPES` (the verb form the overview uses), and the product name "Sneak Peek Link". Words with fixed meanings: `availability` is what the caller may see of an entity (`live`, `locked`, `deleted` or `unknown`), and `live` means not deleted and allowed; `state` is kept for the link itself (`no_longer_linked`); `active` is a status (an entity or type); `get*` returns one row, `list*` returns a page; a related entity is the entity at the other side of a relationship from the one you list. derived-from [[D273]]

## Type names by layer

**D284** `rule` #naming #typescript #database: A type tied to the database ends in `Row`, or `Rows` for a composite of rows (`EntityIndexRow`, `MemberRelationshipRow`, `RelationshipDetailRows`, `ListRelationshipDetailRows`); a contract type that crosses a package or API boundary has no suffix (`Relationship`, `RelationshipsPage`) (Pratik, 2026-12-17, Synergy lesson 8). The suffix tells a reader which side of the mapper a value is on. Extends the coding standard "Name a type by its layer".

## Rows with different shapes

**D331** `rule` #typescript #database #api: When the rows of one table have different shapes, one column names the shape and the type is a union on that column, never one type with optional fields (Pratik, 2026-12-30). Four places have the same shapes: the table's CHECK constraints, the row type, the contract (`z.discriminatedUnion`) and the mapper (one function for each shape). `Relationship` is the model: `role` is `solo`, `member` or `list`, a solo and a member have a target, and a list has its members. Code that has checked `role` then has the exact fields, and a response that lacks a field of its role fails the contract instead of reaching a screen. One value of the column means one shape in every response: a create, a read and an update answer a list the same way, so one contract is enough. One function narrows a row as it leaves the database (`toRelationshipRow` in `relationships/repository/relationship-row.ts`); it throws for a row that does not fit its role, because the CHECK constraints already refuse one. A field that any shape may lack, such as `label`, stays optional. Related: [[D278]], [[D284]].

## Reading jsonb

**D278** `rule` #typescript #database: Every `jsonb` column is read through one mapper function that parses the value with the schema from `contracts` (`toNote` in the notes provider) (Pratik, 2026-12-09, Synergy lesson 6). Drizzle types a `jsonb` column as `unknown`; the check happens at runtime, in that one place. Never write `as` on a database value, and never use `$type<>()` in place of a check: it only claims a shape. Drizzle's `customType` would hide the parse inside the schema and run it on every read; look at it again only when many places read the same column and the rule gets forgotten (rule of three).

## Folders inside a package

**D332** `rule` #architecture #monorepo #lint: A package that owns several nouns has one folder for each noun, and the layers `api/`, `contracts/`, `db/` and `repository/` sit inside it. Imports go from `api` to `repository` to `db`, and every layer may import `contracts` (Pratik, 2026-12-30). Lint (`import-x/no-restricted-paths`) fails an import in the other direction in every feature and platform package, and an import of the package's own entry point from inside a noun folder. Synergy is the model:

```text
packages/platform/synergy/src/
   entities/        api/ contracts/ db/ repository/
   relationships/   api/ contracts/ db/ repository/
   entity-refs/     contracts/ repository/              the links that a save finds in the text
   tags/            api/ contracts/ db/ repository/
   outbox/          db/ repository/
   idempotency/     api/ db/ repository/
   shared/          api/ contracts/ db/ repository/     what two or more nouns use
   db/              migrations/, schema/index.ts        what drizzle-kit reads
   server.ts, contracts.ts, react.ts                    the entry points
```

- **The noun comes first, because code that changes together sits together.** The 9 feature PRs of Synergy touched 4.2 of the 5 layer folders on average, but only 1.9 nouns.
- **A file that two layers use sits in the lower layer.** `decideEntityAvailability` sits in `entities/repository/`, because the queries and the handlers both call it.
- **An endpoint gets a file, not a folder.** The 7 relationship endpoints share about half of their files, so each noun would still need a common folder.
- **A noun may import another noun.** An entity's delete reads its relationships. The folders give the reader an order; they are not a wall.
- **Split a repository file by flow when it holds more than one.** `relationships.ts` keeps the reads, and each write has its own file, such as `update-relationship.ts`.
- **A package with one noun stays flat**, with no noun folder.

## File names inside a package

A file is named for what it holds (Pratik, 2026-11-24, Synergy lesson 5):

- **Plural for operations over many rows:** one table's queries, such as `entities/repository/entities.ts` and `entities/repository/versions.ts`.
- **Singular for one concept or shape:** `shared/repository/actor.ts` (the `Actor` type), `entities/contracts/entity.ts` (the `Entity` schema), `entities/api/entity.ts` (how an entity is answered).
- **The table's name for a schema file:** `entities/db/entity-index.ts`, `entities/db/version-log.ts`, `outbox/db/outbox.ts`.
- **The action for a route handler:** `entities/api/read-entity.ts`, `entities/api/change-entity-status.ts`, one handler per file. Pieces two handlers share go in the concept's file (`entities/api/entity.ts`), never in another handler's file.
- **A test file mirrors the file it tests:** `entity.ts` and `entity.test.ts`.
