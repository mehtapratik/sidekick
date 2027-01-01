---
publish: true
id: harness.standards-and-guidance.pin-versions
title: Dependencies
created: 2026-10-15
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - monorepo
   - dependencies
   - pnpm
---

**D18** `rule` #monorepo #dependencies: Install dependencies at package-level when they are specific to that package’s runtime only (e.g. `drizzle-orm` for `packages/foundation/core`). [[03-system-design/non-functional/monorepo/dependency-flow|Why?]]

**D19** `rule` #monorepo #dependencies: Install shared tooling at the workspace root. Declare dependencies in each package that consumes them ([[D20]]).

**D20** `rule` #monorepo #dependencies: Declare every dependency in the consuming package’s `package.json`. Hoisting can hide a missing declaration until the package runs in isolation.

**D30** `rule` #react #dependencies: Packages that use React list `react` (and `react-dom`) as peer dependencies; each app that renders React owns the installed version, from one pnpm catalog once Phase 3b introduces it. Until then, `apps/app` pins React directly. [[03-system-design/non-functional/monorepo/dependency-flow|Why?]] derived-from [[D58]]

**D22** `rule` #packaging: Include `"sideEffects": false` in new package manifests from day one. Keep imports free of side effects so bundlers can safely remove unused code. Existing manifests do not yet declare this field.

**D24** `rule` #config: [[03-system-design/non-functional/monorepo/prefer-json-config|Prefer JSON configuration]].

## Install scripts

`pnpm-workspace.yaml` allows `esbuild` for bundling, `sharp` for images, `unrs-resolver` for linting and `workerd` for the public site. Use the workspace `allowBuilds` map. Do not run `pnpm approve-builds` per app. pnpm 11 and later ignore `pnpm.onlyBuiltDependencies` in `package.json`. See [[03-system-design/non-functional/monorepo/approve-builds|Build approvals]].

## Pin every version

Everything that builds, tests, or runs Sidekick has a pinned version. Nothing resolves to "latest" at install or run time. A version changes only through a commit, so a behavior change always has a diff to explain it.

How strictly to pin depends on whether something already records the exact version:

| What                                                            | Pin                                                                                                                                            | Where                                                                                             |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| npm dependencies                                                | Full caret range in `package.json` (`^5.0.5`, not `^5`), raised by Renovate (`rangeStrategy: bump`); the exact version comes from the lockfile | `pnpm-lock.yaml`, installed with `--frozen-lockfile` in CI                                        |
| Package manager                                                 | Exact version and hash                                                                                                                         | `packageManager` in `package.json` (Corepack)                                                     |
| Runtimes and system tools without a lockfile (Node, PostgreSQL) | Major version; minor and patch float                                                                                                           | `.nvmrc` + `engines` (Node 24), CI workflow, scripts (e.g. `PG_MAJOR` in `scripts/test-db/with-test-db.sh`) |
| CI machine image                                                | Exact image, never `-latest`                                                                                                                   | `runs-on: ubuntu-26.04`                                                                           |
| GitHub Actions                                                  | First-party `actions/*`: major tag (`@v7`). Third-party: full commit SHA                                                                       | Workflow files                                                                                    |

**Why runtimes pin only the major version:** minor and patch releases of Node and PostgreSQL are bug and security fixes. Production platforms apply them automatically — Supabase updates PostgreSQL 17.x without asking — so pinning an exact patch locally would make development and CI drift away from production and delay security fixes. Major versions change behavior and need a deliberate upgrade.

**Why third-party actions pin a commit SHA:** a tag can be moved to different code after you adopt it. A SHA cannot, so a compromised third-party action cannot change what CI runs.

See [[08-engineering/workflows/updating-dependencies|Updating Dependencies]].
