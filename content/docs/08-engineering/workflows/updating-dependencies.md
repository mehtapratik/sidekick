---
publish: true
id: harness.workflows.updating-dependencies
title: Updating Dependencies
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - dependencies
   - pnpm
---

Check [[08-engineering/standards/dependencies|the pinning rules]] before editing a manifest or CI workflow.

Leave versions held back by `renovate.json` alone. Renovate never updates Node. Keep `@types/node` on 24.x and TypeScript below 6.1. Track updates on the [Dependency Dashboard](https://github.com/mehtapratik/sidekick/issues/6).

1. **Match production.** Where a production platform decides the version, local and CI pin to that major. Supabase runs PostgreSQL 17, so tests use 17 — not whatever the machine happens to have.
2. **Fail loudly on a mismatch.** Scripts check the major version and stop with an install hint instead of quietly running with another version.
3. **Upgrade deliberately.** Changing a pinned version is its own commit, reviewed like code.
4. **Stay current.** Upgrade to the newest version that is stable, supported by production, and supported by the rest of the toolchain (peer ranges). End-of-life dates set deadlines. Renovate (`renovate.json`) does this weekly: minor and patch updates auto-merge once CI passes; majors are reviewed; production pins and known blockers are encoded as rules stating why.

For a package change, run `pnpm install` from the root and review the manifest and lockfile together. Run `pnpm test`. After a toolchain or configuration change, run `pnpm turbo build --force`, `pnpm turbo lint --force` and `pnpm turbo typecheck --force`. Resolve peer and engine warnings before merging.
