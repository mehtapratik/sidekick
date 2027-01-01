---
publish: true
id: harness.standards.naming
title: Naming
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - typescript
   - naming
---

- Name variables and exports by their full qualifier, so the name says what a thing is wherever it's read: `MOCK_SESSION_CALLER` (even inside `mocks.ts`), `createMockHttpRequest`, `mockHandler`, `consoleErrorSpy`, `testAdminDb`.
- Variables and functions use camelCase, as CSS class names do. SCREAMING_SNAKE_CASE is only for configuration constants read from the environment or fixed at module level, such as `DATABASE_URL` or `MOCK_SESSION_CALLER`.
- An acronym in a name counts as one word: `RlsTx`, `ApiCaller`, `parseJsonBody`. `withRLS` is older than this rule and keeps its name.

## Function names

**D273** `rule` #naming #typescript: Every function name is a verb phrase: `create*` builds a value (`createETag`, `createOwnRowCondition`), `to*` converts one shape into another (`toEntity`, `toUtcTimestamp`), and `is*`, `get*`, `list*`, `with*`, `require*` and `match*` keep their usual meaning. Use `add*` only when the function changes what you pass in. Names a framework fixes (`proxy`, `register`, `getStaticPaths`) are exempt. No lint rule enforces it: a rule cannot tell a noun from a verb without an allowlist that costs more than it saves.

## Type names by layer

**D284** `rule` #naming #typescript #database: A type tied to the database ends in `Row`, or `Rows` for a composite of rows (`EntityIndexRow`, `MemberRelationshipRow`, `RelationshipDetailRows`, `ListRelationshipDetailRows`); a contract type that crosses a package or API boundary has no suffix (`Relationship`, `RelationshipsPage`). The suffix tells a reader which side of the mapper a value is on. Name component props `<Component>Props`. Map rows to contracts so a column rename stays inside the package.

## File names inside a package

- **Plural for operations over many rows:** queries that several operations share, such as `commons/entities.ts` and `relationship/commons/relationships.ts`.
- **Singular for one concept or shape:** `commons/actor.ts` (the `Actor` type), `entity/commons/contracts/entity.ts` (the `Entity` schema), `entity/commons/entity-response.ts` (how an entity is answered).
- **The table's name for a table file:** `entity/db-schema/entity-index.ts`, `version-history/db-schema/version-log.ts`, `commons/db-schema/outbox.ts`.
- **The action for an operation:** `entity/read-entity.ts`, `entity/change-entity-status.ts`, one operation per file ([[D332]]). Pieces two operations share go in `commons/` of the noun (`entity/commons/entity-response.ts`), never in another operation's file.
- **A test file mirrors the file it tests:** `entity-response.ts` and `entity-response.test.ts`.
