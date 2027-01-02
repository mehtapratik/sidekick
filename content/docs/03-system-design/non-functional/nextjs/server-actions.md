---
publish: true
id: system-design.non-functional.nextjs.server-actions
title: Guarded Next.js API Entry Points
created: 2026-09-19
updated: 2027-01-01
kind: spec
version: 2.1.0
tags:
   - system-design
   - nextjs
   - rls
   - api
   - authentication
---

**D341** `decision` #nextjs #api #security: Sidekick exposes API endpoints only through App Router route handlers wrapped in `withApiGuard`. We prohibit Server Actions, the Pages Router and custom `pageExtensions` so every endpoint passes through the same checks. derived-from [[D48]] related-to [[D4]]

## Why we chose one entry point

The [[03-system-design/non-functional/security/with-api-guard|API guard]] resolves the caller and checks feature access and scope before the handler runs. It applies row-level security in the request transaction. The [[08-engineering/standards/api|API standard]] describes how to define a route.

- **Server Actions** expose a separate POST entry point. An action accepts arguments or `FormData` and returns a value. The guard expects a `Request` and returns a `Response`. An action would also create a write path outside the API that the planned offline sync engine would miss.
- **The Pages Router** can serve endpoints from `pages/api/`. The guard lint rule checks App Router route files, so it would miss those endpoints.
- **Custom `pageExtensions`** can change which files Next.js treats as routes. Keeping the defaults lets the lint rule and build check recognize the same filenames.

## Enforcement

1. ESLint’s `sidekick/require-api-guard` checks that route handlers use the guard. The `no-restricted-syntax` rule rejects `'use server'` directives, Pages Router files and `pageExtensions` in Next.js configuration. The Pages Router restriction excludes `apps/www`, where Astro uses `src/pages/`.
2. After `next build`, `apps/app/scripts/verify-endpoints.mjs` checks the manifests. It rejects Server Actions, Pages Router entries beyond the built-in allowlist and generated endpoints without a corresponding route source. Static files are allowed.

Before allowing another entry point, design equivalent caller, feature, scope and RLS checks. Update lint and build verification together.

## Decision history

- 2027-01-01 · Recorded the existing restrictions from [[04-phases/01-front-door/02-hardening/01-walkthrough#Ban the other entry points|Front Door hardening]] under one ID.
