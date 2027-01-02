---
publish: true
id: harness.database-and-security
title: Database
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.11.0
tags:
   - guidance
   - database
   - drizzle
   - soft-delete
---

**D8** `rule` #database: [[03-system-design/non-functional/database/repository-client|Use the repository client]].

**D10** `rule` #database #soft-delete: [[03-system-design/non-functional/database/soft-delete-support|Never hard-delete syncable entities]]. A [[03-system-design/non-functional/database/syncable-tables|syncable table]] is one a client may sync offline; [[03-system-design/non-functional/database/non-syncable-tables|non-syncable tables]] (such as Synergy's outbox and idempotency keys) hard-delete on purpose.

**D11** `rule` #database #soft-delete: Filter soft-deleted rows out of reads. For tables with visible tombstones, use the repository and make each query explicit about whether it needs live rows. See [[08-engineering/standards/features/synergy|Synergy]].

## Add a table

1. Name the delete model in the schema file ([[D264]]). Choose hard delete, hidden tombstones, visible tombstones or append-only.
2. Register the table and its model in [[03-system-design/non-functional/database/delete-models#Every table|Delete models]] and `packages/foundation/core/tests/integration/catalog.test.ts`.

## Filter soft-deleted rows

Keep `deleted_at` out of RLS policies ([[D340]]). Apply `isNull(table.deletedAt)` in every query for hidden tombstones. For visible tombstones, apply the filter when the caller needs only live rows ([[D66]]).

Check [[08-engineering/standards/security|Security]] before changing policies, privileges or SQL functions.

## Constraints

Prefer a constraint that makes a bad row impossible over a check in code: lesson 8's composite foreign key keeps a list member's source and type equal to its list's ([[D285]]). A composite FK is skipped when any of its columns is null (MATCH SIMPLE), so its columns are NOT NULL or the skip is on purpose. Check the SQL order before applying a [[08-engineering/workflows/database-migrations|migration]].

## Indexed access

**D274** `rule` #typescript #database: `noUncheckedIndexedAccess` is on in `tsconfig.base.json`, so `rows[0]`, `const [row] = …` and `array[i]` have type `T | undefined`. When a query must return a row (an `insert`, `update` or `delete` with `.returning()`, or a `select` the code just proved exists), wrap the result in `requireRow` from `@sidekick/core/db`: `const row = requireRow(await tx.insert(…).returning())`. It returns the first row or throws. When a missing row is a normal answer (`getEntity`), keep `const [row] = …` and handle `undefined`. Do not silence the type with `!` or `as`.

## Rows with different shapes

**D331** `rule` #typescript #database #api: When the rows of one table have different shapes, one column names the shape and the type is a union on that column, never one type with optional fields. Four places have the same shapes: the table's CHECK constraints, the row type, the contract (`z.discriminatedUnion`) and the mapper (one function for each shape). `Relationship` is the model: `role` is `solo`, `member` or `list`, a solo and a member have a target, and a list has its members. Code that has checked `role` then has the exact fields, and a response that lacks a field of its role fails the contract instead of reaching a screen. One value of the column means one shape in every response: a create, a read and an update answer a list the same way, so one contract is enough. One function narrows a row as it leaves the database (`toRelationshipRow` in `commons/relationship-row.ts`); it throws for a row that does not fit its role, because the CHECK constraints already refuse one. A field that any shape may lack, such as `label`, stays optional. Related: [[D278]], [[D284]].

## Reading jsonb

**D278** `rule` #typescript #database: Every `jsonb` column is read through one mapper function that parses the value with the schema from `contracts` (`toNote` in the notes provider). Drizzle types a `jsonb` column as `unknown`; the check happens at runtime, in that one place. Never write `as` on a database value, and never use `$type<>()` in place of a check: it only claims a shape. Drizzle's `customType` would hide the parse inside the schema and run it on every read; look at it again only when many places read the same column and the rule gets forgotten (rule of three).

## Embeddings

**D12** `rule` #ai #database: Every content table participating in embedding must include `embedding_status` field, never fail silently, and must support retries.

**D14** `rule` #ai: Background embedding generation must never block user writes.
