---
publish: true
id: system-design.non-functional.security.with-api-guard
title: With API Guard
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 3.1.1
tags:
   - system-design
   - security
   - api-guard
   - rls
   - api
   - authentication
   - typescript
---

1. Centralizes common security concerns at public API layer so these checks aren’t scattered across multiple clients.
2. Funnels request through auth, feature entitlement checks, API scope validations, and RLS context setup before handing over request to handler.

This note is the current spec, and the code is `packages/foundation/core/src/api/guard.ts`, exported from `@sidekick/core/api`. The guard shipped in Phase 2 ([[04-phases/02-gatekeeper/02-walkthrough]]). [[04-phases/02-gatekeeper/01-contracts#Guard|Phase 2 contracts]] keep the first design and its reasons, and the exact log fields; the signature has changed since.

## Signature

```ts
export interface GuardOptions {
  /** Key of the feature the caller must be entitled to */
  feature?: string;
  /** Scope an API-key caller must hold; session callers skip this check */
  requireScope?: string;
  /** Take the user's lock at the start of the transaction. Every write route sets it. */
  lockUser?: boolean;
}

/** A route with no dynamic segments */
export type NoRouteParams = Record<string, never>;

/** Next.js's second route-handler argument; a route with no dynamic segments gets no params */
export interface RouteContext<Params> {
  params?: Promise<Params>;
}

export interface ApiHandlerArgs<Params> {
  tx: RlsTx; // one RLS transaction for the caller
  caller: ApiCaller; // handlers read caller.userId
  req: Request;
  params: Params; // the route's dynamic segments, already awaited, such as { id }
  readEnabledFeatures: () => Promise<string[]>; // queries at most once per request
}

export type ApiHandler<Params = NoRouteParams> = (
  args: ApiHandlerArgs<Params>,
) => Promise<Response>;

export function withApiGuard<Params = NoRouteParams>(
  handler: ApiHandler<Params>,
  opts?: GuardOptions,
): (req: Request, ctx: RouteContext<Params>) => Promise<Response>;
```

A handler names its route's segments, not Next.js's context: `ApiHandler<{ id: string }>` reads `params.id`. Only the guard knows that Next.js sends `params` as a promise, so a handler stays a plain function of its inputs, and a test passes `params` as a value. A route with no dynamic segments takes the default `NoRouteParams` and gets `{}`.

`readEnabledFeatures` lives for one request. The first call queries `user_feature_entitlements`; later calls in the same request, the guard's `feature` check included, reuse that result. Nothing caches entitlements across requests: the query is cheap, the App runs on many instances, and a revoked feature must stop on the next request.

## Order of checks

Cheapest first; a request stops at the first failure.

1. `resolveApiCaller(req)`. No caller (no session, or any `Authorization` header until Phase 9) → 401 `UNAUTHENTICATED`.
2. `requireScope` set and a key caller without it → 403 `SCOPE_MISSING`. Needs no database, so it runs before a transaction takes a pooled connection. The guard then awaits the route's `params`, also before the transaction.
3. `withRLS(caller.userId, …, { lockUser })` opens one transaction with `app.current_user_id` set. With `lockUser`, it then takes the user's advisory lock before anything else, so every row lock comes after it and two of the user's writes can't deadlock (Synergy lesson 4). Write routes set it; reads don't, and never wait.
4. `feature` set and `readEnabledFeatures()` doesn't include it → 403 `FEATURE_DISABLED`. Entitlements are RLS-protected, so they're read inside the transaction.
5. `handler({ tx, caller, req, params, readEnabledFeatures })`. A response below 400 commits. A response of 400 or above, or a throw, rolls back everything the handler wrote ([[D268]], below), so the order of writes inside a handler doesn't matter for correctness.
6. Anything thrown → rolled back, logged, and 500 `INTERNAL`. No details reach the client.

## Error responses roll back

**D268** `decision` #api #database: A handler's response of 400 or above rolls back its transaction, the same as a throw, and reaches the client unchanged; only a response below 400 commits.

A client reads a response as all or nothing: an error means nothing changed. Before D268, only a throw rolled back, and a handler that wrote and then *returned* a 409 kept its write. Handlers had to run every check that could fail before their own first write ("validate before you write", and in Synergy lesson 4 "call Synergy first"), and nothing enforced the order (Pratik, 2026-11-19).

1. The guard runs the handler inside `withRLS`'s transaction.
2. If the response's status is 400 or above, the guard throws a private `ErrorResponseRollback` carrying it, so Drizzle rolls the transaction back.
3. Outside the transaction, the guard catches it and returns the handler's response as it was. Any other error is rethrown, logged and answered 500.

The guard's own 401 and 403s are decided before the handler runs and write nothing. A write that must survive an error (a failed-attempt counter behind a 429, an audit row for a denied request) needs an explicit opt-in, designed when the first one arrives. It never happens by accident.

## Authorization is read in the request

**D279** `rule` #security #api: Never cache an authorization decision across requests (Pratik, 2026-12-04, Synergy lesson 6). An entitlement is one cheap query in the transaction the request already has open, so a revoked feature stops working on the next request. Cache an authorization lookup only when it is expensive, such as a call to a remote identity provider, and then only with a short expiry and explicit invalidation. A handler that needs the enabled features reads them once per request.

## Errors

Handlers build their own error responses with core's helpers: `createErrorResponse(code, status)` sends `{ code }` and nothing else, statuses are named with `HTTP_STATUS` (`@sidekick/core/http`, safe in the browser), and `parseRequestBody(req, schema)` returns the typed body or a ready 400 `validation_failed` ([[03-system-design/non-functional/runtime-validations|Runtime validations]]). The guard's own errors below predate this and still carry an English `error` field next to the code.

Every guard error is `{ error, code }` ([[error-handling]]):

| Status | `code`             | `error`              |
| ------ | ------------------ | -------------------- |
| 401    | `UNAUTHENTICATED`  | `"Unauthorized"`     |
| 403    | `SCOPE_MISSING`    | `"Forbidden"`        |
| 403    | `FEATURE_DISABLED` | `"Feature disabled"` |
| 500    | `INTERNAL`         | `"Internal error"`   |

## Logs

The guard is the only place that logs a request, one JSON line per event ([[03-system-design/non-functional/observability/centralized|centralized observability]]):

| Event         | When                | Adds                                                   |
| ------------- | ------------------- | ------------------------------------------------------ |
| `api.denied`  | every 401 and 403   | `code`, and `feature` or `scope`                       |
| `api.error`   | every 500           | `error: { name, message, stack }`, no query parameters |
| `api.request` | every request, last | `status`, `latencyMs`                                  |

Every event carries `method`, `path` (no query string) and `userId` (`null` without a caller). Headers, cookies, tokens, bodies and emails are never logged.

## Enforcement

**Public API handlers must be protected by this wrapper.** Enforced in two layers, both in CI: the `sidekick/require-api-guard` ESLint rule on every `app/**/route.*` file in every app, and `apps/app/scripts/verify-endpoints.mjs`, which reads Next.js's build manifests and fails the build if anything is served that is not a lint-checked route handler (Server Actions, Pages Router entries, code-generated metadata routes). `next build` no longer runs ESLint (Next.js 16), so a local build serves an unguarded route: CI's `lint` step is the gate.

## Usage

```ts
import { withApiGuard } from '@sidekick/core/api';

export const GET = withApiGuard(
  async function GET({ tx }) {
    const rows = await tx.select().from(notes);

    return Response.json({ data: rows });
  },
  { feature: 'taxila', requireScope: 'notes:read' },
);
```

Each HTTP method is its own export with its own options. The handler's queries need no user filter: RLS limits `tx` to the caller's rows.

## Decision History

- 2026-11-19 · accepted · An error response rolls back ([[D268]]), Synergy lesson 4. Retires the Phase 2 rule that a handler which writes and then returns an error response commits, and with it "handlers validate before they write".
