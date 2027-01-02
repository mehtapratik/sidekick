---
publish: true
id: harness.feature-package-work
title: Adding a Package
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.3.0
tags:
   - guidance
   - feature
   - monorepo
---

New product work begins with its PRD and plan phase. Create an isolated feature package only after confirming its module contract in the feature-system specifications.

- [[04-phases/living-plan|Living plan]]
- [[03-system-design/functional-design/00-feature-system/registry|Feature registry]]
- [[03-system-design/functional-design/00-feature-system/isolation|Feature isolation]]

**D13** `rule` #features: Feature manifests remain the canonical feature contract.

Check [[03-system-design/non-functional/monorepo/dependency-flow|Dependency flow]], [[08-engineering/standards/package-structure|Package structure]] and [[08-engineering/standards/dependencies|Dependencies]]. If the package manages entities, follow [[08-engineering/standards/features/synergy|Synergy]].

## Add a package

1. Choose a layer under `packages/` and create the package folder there. For a feature, use `packages/features/<name>/`.
2. Add a `package.json` with the name `@sidekick/<name>`. Copy the scripts you need from a package in the same layer.
3. Add a `tsconfig.json` that extends the root `tsconfig.base.json`. Use `../../../tsconfig.base.json` from a feature folder directly under `packages/features/`.
4. Add the source files under `src/` and declare the package entry points in `package.json`.
5. Run `pnpm install` from the repository root. Run `pnpm lint` and `pnpm typecheck` to check the package.
