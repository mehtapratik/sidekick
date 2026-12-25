---
publish: true
id: system-design.non-functional.monorepo.approve-builds
title: Approve Builds
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 1.1.2
tags:
   - system-design
   - monorepo
   - nextjs
   - pnpm
---

Sidekick to maintain the `allowBuilds` map in `pnpm-workspace.yaml` to prevent any package from running a rogue script during or after installation.

As of this writing, four packages genuinely need script execution post install: `esbuild`, `sharp`, `unrs-resolver` and `workerd` (Cloudflare's runtime, which Wrangler installs for the public site). All are legitimate, widely used packages. Approving them is safe.

```yaml
allowBuilds:
   esbuild: true
   sharp: true
   unrs-resolver: true
   workerd: true
```

pnpm 11 and later no longer read the `pnpm.onlyBuiltDependencies` field in `package.json`, so it must not be used (removed in sidekick#14). The workspace file covers every package, `apps/app` included, so no per-app `pnpm approve-builds` run is needed.
