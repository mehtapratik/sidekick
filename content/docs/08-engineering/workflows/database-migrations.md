---
publish: true
id: harness.workflows.database-migrations
title: Database Migrations
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - database
   - drizzle
---

Run from the repository root. Check that `DATABASE_DIRECT_URL` in `.env.local` points to your development project. See [[09-guides/01-local-development-setup#Apply Sidekick’s migrations|first-time setup]].

1. Check [[08-engineering/standards/database|Database]] and [[08-engineering/standards/security|Security]]. For schema changes run `pnpm db:generate --filter=<package>`. For custom SQL use `pnpm db:generate --filter=<package> -- --custom --name=<name>`.
2. Read the generated SQL. Check that each referenced UNIQUE constraint precedes its foreign key. Correct ordering only in the new, unapplied migration. Never regenerate or squash migration history.
3. Run `pnpm test:integration` to apply the migration chain to a temporary database. Check the catalog and permissions tests.
4. Confirm the development target again. Run `pnpm db:migrate`. Turbo migrates packages in dependency order (`^db:migrate`). Check the result for each package.

## SQL functions

A SQL function another package binds (core's soft-delete trigger functions) is public API. Change it only in a way every caller survives: a `CREATE OR REPLACE` that changes behaviour changes it for every package at once, with no error. A first definition uses plain `CREATE FUNCTION`, so a name clash fails loudly; prefix a package's own functions with its name (`synergy_…`). See [[03-system-design/non-functional/database/migration|Migration]].

## Generation fails with “Bud1”

Drizzle reads every file in `migrations/meta/` as JSON. Remove the stray Finder `.DS_Store` from that directory and retry.
