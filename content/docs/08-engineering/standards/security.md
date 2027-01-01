---
publish: true
id: harness.standards.security
title: Security
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.1.0
tags:
   - guidance
   - security
   - rls
   - api-guard
---

**D4** `rule` #api #security: All handlers to be wrapped in [[03-system-design/non-functional/security/with-api-guard|withApiGuard]].

**D5** `rule` #rls #database: Always use [[03-system-design/non-functional/security/row-level-security|row-level security]] via `withRLS`. derived-from [[D35]]

**D17** `rule` #database #react: Drizzle must never execute in browser/client components.

Only `packages/ops` may bypass RLS. Use the [[03-system-design/non-functional/database/repository-client|repository client]] and check permissions on the server even when the UI hides the action.

Check the module of every entity a route names, in addition to the route’s feature ([[D324]]). Test each new module with access disabled. For relationship removal, follow the [[08-engineering/standards/features/synergy#Writes|Synergy exception]].

Read enabled features once per request. Never cache an authorization decision across requests ([[D279]]).

Supabase's Data API is off, and its roles (`anon`, `authenticated`) hold no privileges in `public`; default privileges keep new tables, sequences and functions that way. Never grant them anything, and don't add `SECURITY DEFINER` functions without a review. Core's `tests/integration/data-api-roles.test.ts` fails if either slips; every package migrates into the same test database, so it checks every package's tables and functions.

Each table's policy writes out its own ownership check; a central function every policy calls is deferred ([[D267]]). Raise D267 with Pratik when a change would edit the ownership check in three or more tables' policies, or an ownership rule (sharing, workspaces, an agent acting for a user) must apply to most tables at once. Don't build it unasked.

## Supabase sessions

**D26** `rule` #nextjs: Add `export const dynamic = 'force-dynamic'` to the layout of every route group that touches Supabase cookies. [[03-system-design/non-functional/nextjs/force-dynamic|Why?]] derived-from [[D43]]

**D31** `rule` #supabase #edge: In `proxy.ts` use `createProxyClient`, never `createServerClient`, and use `createProxyClient` nowhere else. [[03-system-design/non-functional/security/edge-runtime|Why?]] derived-from [[D38]]
