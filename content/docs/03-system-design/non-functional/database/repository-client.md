---
publish: true
id: system-design.non-functional.database.repository-client
title: Repository Client
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 1.0.1
tags:
   - system-design
   - database
   - rls
   - supabase
   - drizzle
   - api
   - repository-pattern
---

1. Database repository client’s job is to make sure all queries are executed under right context.
2. Every query must be funneled through database repository client to ensure right guards ([[row-level-security|RLS]] or no-RLS) are added.
3. Never run rogue database query directly. [[never-mutate-outside-api-layer]]
4. User data is read and written with `drizzle-orm` through `withRLS`, the only public database entry point (`@sidekick/core/db`). Supabase’s `createAdminClient` and the raw database client bypass RLS, so lint restricts each to the files that need it.

**Questions, answered since:**

> How can we ensure all queries, `createAdminClient` or Drizzle, are routed through DB repository layer?

By lint. `no-restricted-imports` bans the raw client and the admin client outside their wrappers, and keeps the App's UI off the data layer ([[D269]]).

> How do we ensure read queries are authenticated, and authorized? Original handover document only talks about mutations, not select queries. Can select queries be scattered? If so, why? Why not route select queries also through repository layer?

Reads take the same path as writes. Pages, layouts and components call the API ([[D48]]), and every route handler runs inside [[with-api-guard|withApiGuard]], which checks the caller and the entitlement and opens the RLS transaction.
