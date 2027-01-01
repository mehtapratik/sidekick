---
publish: true
id: harness.commands-and-environment
title: Commands
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.7.0
tags:
   - guidance
   - command
   - cli
   - pnpm
---

Run from the repository root.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start development servers |
| `pnpm build` | Build the workspace |
| `pnpm turbo run build --filter=@sidekick/www` | Build the public site and check privacy and datums |
| `pnpm lint` | Run package lint checks |
| `pnpm lint:styles` | Check CSS modules |
| `pnpm check:content` | Check allowed content files and package metadata |
| `pnpm typecheck` | Check types |
| `pnpm format` | Rewrite files with Prettier |
| `pnpm prettier:check` | Check formatting without writing |
| `pnpm test` | Run unit tests |
| `pnpm test:integration` | Run integration tests on a temporary database |
| `pnpm db:generate` | Generate migrations |
| `pnpm db:migrate` | Apply migrations to the configured database |

See [[08-engineering/workflows/running-tests|Running Tests]] for filtering and [[08-engineering/workflows/database-migrations|Database Migrations]] for target checks. Database and ops commands require [[08-engineering/reference/environment|environment configuration]].

## Grant feature access

`pnpm ops:entitlements:grant --email <email> (--all | --feature <key>…) [--apply]`

Run this privileged command at the root. Preview the plan first. Add `--apply` to write. Exit codes are 0 for success, 1 for failure and 2 for a usage error. See [[04-phases/02-gatekeeper/01-contracts#Ops|Ops conventions]].
