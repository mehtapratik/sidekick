---
publish: true
id: system-design.non-functional.code-quality-checks.eslint.tsup
title: tsup
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 1.2.1
tags:
   - system-design
   - code-quality-check
   - eslint
---

**D41** `decision` #eslint #tooling: The ESLint plugin package compiles with `tsup`, because ESLint must load compiled JavaScript at lint time.

**What we chose:** `tsup` to compile `packages/eslint-plugin-sidekick` instead of running `tsc` directly.

**Why:** ESLint loads the plugin at lint time from `dist/index.js`, the only entry in the package's `exports`, so the TypeScript source must be compiled first. `tsup` does that in one command (`tsup src/index.ts --format esm --dts --out-dir dist`) and needs no separate tsconfig for the emit target. The output is one ES module, like the root `eslint.config.js` that imports it.

**Note:** This is the only place in the repo that uses `tsup`. All other packages are compiled by their consumers (Next.js, or the test runner).

**Consequence:** the root `eslint.config.js` loads the plugin from `dist/`, so a rule change reaches nothing until the plugin is rebuilt. `pnpm lint` builds it first through Turbo. An editor's ESLint server loads it once and keeps it: after a rebuild, restart the server (**ESLint: Restart ESLint Server**), or a newly configured rule makes it stop linting the files that rule covers, silently ([[08-ai-coding-harness/commands-and-environment|Commands and environment]]).

## Decision History

- 2026-09-19 · accepted · ESLint Rules to Use tsup
- 2026-12-24 · corrected · The plugin compiles to an ES module, not to CommonJS
