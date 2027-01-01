---
publish: true
id: harness.standards.api
title: API
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.1.0
tags:
   - guidance
   - api
   - api-guard
   - idempotency
---

**D6** `rule` #api: [[03-system-design/non-functional/api/never-mutate-outside-api-layer|Never mutate outside the API layer]]. derived-from [[D48]]

**D32** `rule` #api: Build REST route handlers that return JSON. No GraphQL and no `/api/v1` prefix until the deferred decisions change. derived-from [[D44]] derived-from [[D46]]

Wrap every route with `withApiGuard`. Apply the [[08-engineering/standards/security|security checks]] to all referenced entities. For a route without entities, follow `apps/app/src/app/api/health/route.ts`. For entities, follow [[08-engineering/standards/features/synergy|Synergy]]. See the [[03-system-design/non-functional/security/with-api-guard|guard examples]] for route wiring and tests.

## Route boundaries

- Use App Router route handlers only. Do not use [[03-system-design/non-functional/nextjs/server-actions|Server Actions]], the Pages Router or custom `pageExtensions`.
- The UI calls the API. In `apps/app`, only `src/app/api/**/route.ts` files may import `@sidekick/core/db`, `@sidekick/core/api` or a package’s `/server` entry point ([[D269]]).
- Never write in a `GET` or `HEAD` endpoint. The guard runs each in a `REPEATABLE READ`, `READ ONLY` transaction ([[D336]]).
- Keep the API in `apps/app` until Phase 9. Revisit the split earlier only if the API must deploy or scale independently ([[D270]]).

## Endpoints and errors

**D333** `rule` #api #architecture: Every endpoint is a definition, not a function: `defineEndpoint` from `@sidekick/core/api` makes it, or `defineEntityEndpoint` from `@sidekick/synergy/server` when it works with entities, in any package. The definition names the schemas of the route's segments, the query and the body, the status of a success, and whether the answer has an ETag. `handle` does the work: it gets the parsed input and the context, never the request, and returns the JSON of the answer, or nothing. So no endpoint can parse its input in its own way or in another order, and `withApiGuard` takes nothing else. The wrapper runs a check only when the check needs no knowledge of the operation: a replay ([[D272]]) and a confirmation stay in `handle`.

**D334** `rule` #api #typescript: An expected failure is thrown, from any depth, as an `ApiError`: a code, its status, and facts that a client can act on. `SynergyError` is Synergy's `ApiError`, and its code gives the status. The guard rolls the transaction back ([[D268]]) and answers with it. Anything else that is thrown is a bug: the guard logs it and answers 500. So an endpoint has no `try`/`catch` for a failure, and no function returns a result with an `ok` field.

**D335** `rule` #typescript #architecture: A function that writes, or whose answer depends on the caller, takes the context as its first argument; a function that only reads rows takes `tx`. `SynergyContext` holds the transaction, the user, the actor, the linkable types and the caller's enabled features. A pure decision takes only the part it reads (`EntityAccess`). The context is an argument and not an `AsyncLocalStorage`, so a signature shows what a function needs, and a test or a job passes its own.

The guard takes the user lock before any row lock for every method except `GET` and `HEAD`. There is no override. Return data from `handle`. The definition controls the status and ETag.

A thrown error rolls back all writes. Do not impose a write order to compensate for failed checks. If a write must survive rollback, discuss it with Pratik first. Streams and uploads need a design decision before implementation. Never hold a transaction open for a stream.

**D9** `rule` #api: [[03-system-design/non-functional/api/idempotent-api|Keep APIs idempotent]]; the rules are D272.

Every mutation is safe to repeat ([[03-system-design/non-functional/api/idempotent-api|D272]]): a create carries a client id or an `Idempotency-Key`, an update is a `PATCH` of the end state, a repeated delete answers 200, and every mutation's test runs it twice. A malformed path id answers `not_found` ([[03-system-design/functional-design/04-synergy/00-overview|D282]]). Status codes follow [[03-system-design/functional-design/04-synergy/00-overview|D287]]: 400 for shape, 422 for a rule (its own code each), 409 for a row's state.
