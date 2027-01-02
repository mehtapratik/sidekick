---
publish: true
id: harness.commands-and-environment
title: CLI Commands
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.8.0
tags:
   - guidance
   - command
   - cli
   - pnpm
---

Run these commands from the repository root to start Sidekick locally, build and test the workspace, or manage the database.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start development servers |
| `pnpm build` | Build the workspace |
| `pnpm turbo run build --filter=@sidekick/www` | Build the public site and check privacy and datums |
| `pnpm lint` | Run package lint checks |
| `pnpm lint:styles` | Check CSS modules |
| `pnpm -C apps/www exec node scripts/document-tags.mjs [tag]` | List all documentation tags or find notes with one tag |
| `pnpm check:content` | Check allowed content files and package metadata |
| `pnpm typecheck` | Check types |
| `pnpm format` | Rewrite files with Prettier |
| `pnpm prettier:check` | Check formatting without writing |
| `pnpm test` | Run unit tests |
| `pnpm test:integration` | Run integration tests on a temporary database |
| `pnpm db:generate` | Generate migrations |
| `pnpm db:migrate` | Apply migrations to the configured database |

See [[08-engineering/workflows/running-tests|Running tests]] for filtering and [[08-engineering/workflows/database-migrations|Database migrations]] for target checks. Database and ops commands require [[08-engineering/reference/environment|environment variables]].

## Grant feature access

`pnpm ops:entitlements:grant --email <email> (--all | --feature <key>…) [--apply]`

Run this privileged command at the root. Preview the plan first. Add `--apply` to write. Exit codes are 0 for success, 1 for failure and 2 for a usage error. See [[04-phases/02-gatekeeper/01-contracts#Ops|Ops conventions]].
