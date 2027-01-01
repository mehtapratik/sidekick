---
publish: true
id: harness.workflows.running-tests
title: Running Tests
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - testing
   - postgresql
   - vitest
---

Run commands from the repository root. See [[08-engineering/standards/testing|Testing]] to choose a layer.

## Unit tests

Run `pnpm test` for the workspace or `pnpm --filter @sidekick/synergy test` for Synergy.

## Integration tests

Install PostgreSQL 17 tools locally (`brew install postgresql@17` on macOS). Choose one command.

```bash
pnpm test:integration
pnpm test:integration --filter=@sidekick/synergy
```

The root script `scripts/test-db/with-test-db.sh` creates one temporary PostgreSQL 17 database, runs all packages’ migrations through `turbo run db:migrate` and runs the selected suites against it. Integration tests are never cached. Check that Turbo lists the intended packages and that each suite passes.

## Troubleshooting

- `TEST_AUTH_DATABASE_URL` is not set. Running `pnpm --filter <package> test:integration` bypasses the wrapper. Use the root command above.
- All suites ran. Remove the extra `--` before `--filter`. Turbo forwards arguments after `--` to the tasks.
