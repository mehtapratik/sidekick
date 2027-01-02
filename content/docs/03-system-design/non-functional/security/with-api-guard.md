---
publish: true
id: system-design.non-functional.security.with-api-guard
title: With API Guard
created: 2026-09-19
updated: 2027-01-01
kind: spec
version: 4.1.1
tags:
   - system-design
   - security
   - api-guard
   - rls
   - api
   - authentication
   - typescript
---

For implementation rules, see [[08-engineering/standards/api|API]].

1. Centralizes common security concerns at public API layer so these checks aren’t scattered across multiple clients.
2. Funnels request through auth, feature entitlement checks, API scope validations, and RLS context setup before handing over request to the endpoint.

This note is the current spec. The code is `packages/foundation/core/src/api/guard.ts` and `endpoint.ts`, exported from `@sidekick/core/api`, and `defineEntityEndpoint` in `@sidekick/synergy/server`. The guard shipped in Phase 2 ([[04-phases/02-gatekeeper/02-walkthrough]]). [[04-phases/02-gatekeeper/01-contracts#Guard|Phase 2 contracts]] keep the first design and its reasons, and the exact log fields; the signature has changed since.

## An endpoint is a definition

Every endpoint is a definition ([[D333]]): `defineEndpoint` from `@sidekick/core/api` makes it, or `defineEntityEndpoint` from `@sidekick/synergy/server` when it works with entities, in any package. The definition names the schemas of the route's segments, the query and the body, the status of a success, and whether the answer has an ETag. `handle` gets the parsed input and the context, never the request, and returns the JSON of the answer, or nothing. The wrapper runs a check only when the check needs no knowledge of the operation.

Before D333, each handler called the parse helpers itself, in its own order, and built its own error responses. Nothing made a developer use the helpers, and a handler that parsed the body before the route's id would answer 400 where its neighbour answered 404 (Pratik, 2026-12-30). Now the steps are in one place, and a developer cannot skip one or change their order.

Where each concern of an endpoint lives:

| Concern                                  | Where it is set                             | Who runs it   |
| ---------------------------------------- | ------------------------------------------- | ------------- |
| User lock                                | the HTTP method: all except `GET`, `HEAD`   | guard         |
| One moment, no writes ([[D336]])         | the HTTP method: `GET`, `HEAD`              | guard         |
| Route segments, query, body              | `params`, `query`, `body` schemas           | wrapper       |
| Status 201                               | `status`                                    | wrapper       |
| ETag, and 304 for `GET` and `HEAD`       | `etag: true`                                | wrapper       |
| Create or replay ([[D272]])              | `handle` calls `createOrReplay`             | the operation |
| `Idempotency-Key` (one endpoint)         | `handle` reads the header                   | the operation |

There is no option for the lock and no option for a confirmation. The lock follows the method, so a write cannot forget it. A confirmation (`409 confirmation_required`) needs to know the operation, so it stays in `handle`.

**D336** `rule` #api #database: A request that only reads sees one moment of the database and cannot write: the guard runs each `GET` and `HEAD` in a `REPEATABLE READ`, `READ ONLY` transaction (Pratik, 2026-12-31). So an answer that needs several queries never mixes the state before a save with the state after it, and a `GET` that writes by mistake fails.

At PostgreSQL's default level, `READ COMMITTED`, each query of a transaction sees the newest commit. A read that takes a note and then its `contentSeq` in two queries could give the client the old text with the new number; the next save would pass the `contentSeq` check and overwrite text that the client never saw. A read-only transaction at `REPEATABLE READ` never fails with a serialization error, so it needs no retry.

## Signature

```ts
// @sidekick/core/api
export interface EndpointDefinition<Context, Params, Query, Body> {
   params?: z.ZodType<Params>; // segments that do not match: 404 (D282)
   query?: z.ZodType<Query>; // a query that does not match: 400
   body?: z.ZodType<Body>; // a body that does not match, or is not JSON: 400
   status?: HttpSuccessStatus; // 200 (default) or 201
   etag?: boolean; // ETag of the exact JSON; 304 for GET and HEAD (D271)
   handle: (input: EndpointInput<Context, Params, Query, Body>) => Promise<unknown>;
}

export interface EndpointInput<Context, Params, Query, Body> {
   context: Context;
   params: Params; // undefined when the definition names no schema
   query: Query;
   body: Body;
   headers: Headers; // for the rare endpoint that reads one of its own
}

export function defineEndpoint<Context = ApiContext, Params, Query, Body>(
   definition: EndpointDefinition<Context, Params, Query, Body>,
): Endpoint<Context>;

// @sidekick/core/db: what every context holds (D335)
export interface TxContext {
   tx: RlsTx; // one RLS transaction for the caller
}

export interface ApiContext extends TxContext {
   caller: ApiCaller;
   readEnabledFeatures: () => Promise<string[]>; // queries at most once per request
}

export interface GuardOptions {
   feature?: string; // key of the feature the caller must be entitled to
   requireScope?: string; // scope an API-key caller must hold; session callers skip it
}

export function withApiGuard(
   endpoint: Endpoint<ApiContext>,
   opts?: GuardOptions,
): (req: Request, ctx: RouteContext) => Promise<Response>;

// @sidekick/synergy/server
export function defineEntityEndpoint<Params, Query, Body>(
   definition: EndpointDefinition<SynergyContext, Params, Query, Body>,
): Endpoint<SynergyContext>;

// @sidekick/features-registry/server
export const withSynergyContext: (endpoint: Endpoint<SynergyContext>) => Endpoint<ApiContext>;
```

- **Only `defineEndpoint` makes an `Endpoint`.** It holds its run function under a private symbol, so `withApiGuard` refuses a plain function at type check.
- **`handle` returns data, not a `Response`.** The wrapper sends it with the definition's status, or an empty body for `undefined`. A `handle` that returns a `Response` throws a plain `Error` (a bug, so 500).
- **A part without a schema is `undefined`.** An endpoint with no `params` schema cannot read `params.id`: it does not type check.
- **`SynergyContext`** holds `tx`, `userId`, `actor`, `linkableTypes` and `enabledFeatures`. `withSynergyContext` makes it from `ApiContext`. The registry makes `withSynergyContext` once, because only the registry knows every linkable type (D200).
- **The JSON only.** The first endpoint that streams, or takes a file, needs a decision first: a stream must not hold the transaction open.

`readEnabledFeatures` lives for one request. The first call queries `user_feature_entitlements`; later calls in the same request, the guard's `feature` check included, reuse that result. Nothing caches entitlements across requests ([[D279]]).

## Order of checks

Cheapest first; a request stops at the first failure.

1. `resolveApiCaller(req)`. No caller (no session, or any `Authorization` header until Phase 9) → 401 `unauthenticated`.
2. `requireScope` set and a key caller without it → 403 `scope_missing`. Needs no database, so it runs before a transaction takes a pooled connection.
3. The guard awaits the route's segments and, for every method except `GET` and `HEAD`, reads the body as text. Both happen before the transaction, so a slow client holds no pooled connection and no lock. Nothing is parsed yet.
4. `withRLS(caller.userId, …, options)` opens one transaction with `app.current_user_id` set. For `GET` and `HEAD` the options are `{ readOnly: true }`: the transaction is `REPEATABLE READ` and `READ ONLY` ([[D336]]), and reads never wait. For every other method they are `{ lockUser: true }`: the transaction takes the user's advisory lock before anything else, so every row lock comes after it and two of the user's writes can't deadlock (Synergy lesson 4).
5. `feature` set and `readEnabledFeatures()` doesn't include it → 403 `feature_disabled`. Entitlements are RLS-protected, so they're read inside the transaction. A refused caller learns nothing about the input: 403 comes before 400 ([[D324]]).
6. The endpoint: a context wrapper such as `withSynergyContext` makes its context, then it parses the route's segments (404), the query (400) and the body (400), runs `handle`, and answers.
7. A thrown `ApiError` → the transaction rolls back ([[D268]]) and the guard answers with the error's status and body.
8. Anything else thrown → rolled back, logged, and 500 `internal`. No details reach the client.

## A failure changes nothing

**D268** `decision` #api #database: A request that fails changes nothing: whatever an endpoint throws rolls its transaction back, an `ApiError` too, and only a success commits.

A client reads a response as all or nothing: an error means nothing changed. Before D268, only a throw rolled back, and a handler that wrote and then *returned* a 409 kept its write. Handlers had to run every check that could fail before their own first write ("validate before you write", and in Synergy lesson 4 "call Synergy first"), and nothing enforced the order (Pratik, 2026-11-19). From 2026-11-19 to 2026-12-30 a returned error response rolled back too; since [[D334]] an endpoint never returns an error: it throws one.

1. The guard runs the endpoint inside `withRLS`'s transaction.
2. The endpoint, or any function it calls at any depth, throws. Drizzle rolls the transaction back.
3. Outside the transaction, the guard catches it. An `ApiError` becomes its response. Any other error is logged and answered 500.

The guard's own 401 and 403s are decided before the endpoint runs and write nothing. A write that must survive an error (a failed-attempt counter behind a 429, an audit row for a denied request) needs an explicit opt-in, designed when the first one arrives. It never happens by accident.

## Authorization is read in the request

**D279** `rule` #security #api: Never cache an authorization decision across requests (Pratik, 2026-12-04, Synergy lesson 6). An entitlement is one cheap query in the transaction the request already has open, so a revoked feature stops working on the next request. Cache an authorization lookup only when it is expensive, such as a call to a remote identity provider, and then only with a short expiry and explicit invalidation. A handler that needs the enabled features reads them once per request.

## Errors

An expected failure is thrown, from any depth, as an `ApiError` ([[D334]]): a code, its status, and facts that a client can act on. `SynergyError` is Synergy's `ApiError`. The guard rolls the transaction back ([[D268]]) and answers with it. Anything else that is thrown is a bug: the guard logs it and answers 500. So an endpoint has no `try`/`catch` for a failure.

```ts
// @sidekick/core/api
export class ApiError<Code extends string = string> extends Error {
   constructor(code: Code, status: HttpErrorStatus, details?: ApiErrorDetails);
   toBody(): ApiErrorBody<Code>; // { ...details, code }
}
```

- `status` is an `HttpErrorStatus`: 400 or above, so an error cannot claim a success.
- The body is `{ code }`, plus the facts in `details` (such as `{ code: 'confirmation_required', referencedBy: 3 }`). The client looks up the words for the code (D201).
- Core's own codes are in `API_ERROR_CODE` (`@sidekick/core/http`). The endpoint throws three of them: `validation_failed` 400 with `issues` ([[03-system-design/non-functional/runtime-validations|Runtime validations]]), `not_found` 404 for route segments that do not match (D282), and `id_in_use` 409 from `createOrReplay` ([[D272]]). The guard answers the other four itself, with the same `{ code }` body:

| Status | `code`             | When                                                  |
| ------ | ------------------ | ----------------------------------------------------- |
| 401    | `unauthenticated`  | no signed-in caller                                   |
| 403    | `scope_missing`    | an API-key caller lacks the route's `requireScope`    |
| 403    | `feature_disabled` | the caller does not have the route's `feature` (D324) |
| 500    | `internal`         | anything thrown that is not an `ApiError`             |

- `SynergyError` extends `ApiError`. Its code alone gives its status, from `SYNERGY_ERROR_STATUS`.

## Logs

The guard is the only place that logs a request, one JSON line per event ([[03-system-design/non-functional/observability/centralized|centralized observability]]):

| Event         | When                | Adds                                                   |
| ------------- | ------------------- | ------------------------------------------------------ |
| `api.denied`  | every 401 and 403   | `code`, and `feature` or `scope`                       |
| `api.error`   | every 500           | `error: { name, message, stack }`, no query parameters |
| `api.request` | every request, last | `status`, `latencyMs`, and `code` for an error answer  |

Every event carries `method`, `path` (no query string) and `userId` (`null` without a caller). Headers, cookies, tokens, bodies and emails are never logged.

## Enforcement

**Every route handler must be made by this wrapper.** Enforced in two layers, both in CI: the `sidekick/require-api-guard` ESLint rule on every `app/**/route.*` file in every app, and `apps/app/scripts/verify-endpoints.mjs`, which reads Next.js's build manifests and fails the build if anything is served that is not a lint-checked route handler (Server Actions, Pages Router entries, code-generated metadata routes, [[D341]]). `next build` no longer runs ESLint (Next.js 16), so a local build serves an unguarded route: CI's `lint` step is the gate.

The same rule checks the `feature` option: a route file that imports from `@sidekick/<feature>/server` must name `feature` in each guard call, such as `withApiGuard(withSynergyContext(saveNoteEndpoint), { feature: FEATURE_KEY })`. Without it, a user who does not have the module can still call its route, and no test fails. Endpoints of `core`, `synergy` and `features-registry` are open to every signed-in user, so they are the only exceptions.

## Usage

### An endpoint with entities

The endpoint and its work live in one file of the package ([[D332]]). This is `packages/platform/synergy/src/tag/rename-tag.ts`, whole:

```ts
import { and, eq, isNull, sql } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import { toTag, type TagRow } from '../commons/tags';
import { tagNameRequestSchema, type Tag } from './commons/contracts/tag';
import { findLiveTagByName, selectLiveTagUses } from './commons/tags';
import { tags } from './db-schema/tags';

/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: tagNameRequestSchema,
   async handle({ context, params: { id }, body: { name } }): Promise<Tag> {
      const tag = await renameTag(context, { id, name });

      return toTag(tag);
   },
});

/** What renameTag needs to give a tag a new name */
interface RenameTagPayload {
   /** The id of the tag */
   id: string;
   /** The new name, already parsed by tagNameSchema */
   name: string;
}

/**
 * Gives a tag a new name, on every entity that has it. Under the user lock:
 *
 * 1. The name it already has changes nothing and records nothing.
 * 2. A name that another tag in use has is refused: to make them one tag is a
 *    merge (backlog B38).
 * 3. A name that only an unused tag has is free. That tag becomes a tombstone.
 *
 * Throws SynergyError `not_found`, or `tag_name_in_use`.
 */
const renameTag = withUserLock(async function renameTag(
   context: SynergyContext,
   { id, name }: RenameTagPayload,
): Promise<TagRow> {
   const { tx, actor } = context;
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.id, id), isNull(tags.deletedAt)));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (tag.name === name) {
      return tag;
   }

   const nameHolder = await findLiveTagByName(tx, name);
   if (nameHolder) {
      if (await isTagInUse(tx, nameHolder.id)) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TAG_NAME_IN_USE);
      }

      // Before the rename: the unique index permits one live tag with a name.
      await tx
         .update(tags)
         .set({
            deletedAt: sql`now()`,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, nameHolder.id));
   }

   const renamed = requireRow(
      await tx
         .update(tags)
         .set({
            name,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, id))
         .returning(),
   );

   await recordEvent(context, {
      kind: 'tag.renamed',
      subjectId: id,
      payload: {},
   });

   return renamed;
});

/** Whether a tag is on at least one entity that is not deleted (D329) */
async function isTagInUse(tx: RlsTx, tagId: string): Promise<boolean> {
   const uses = await selectLiveTagUses(tx, tagId).limit(1);

   return uses.length > 0;
}
```

1. `params: idParamsSchema` checks the route's id. A malformed id answers 404 before any query runs ([[D282]]).
2. `body: tagNameRequestSchema` checks the body. A bad name answers 400 `validation_failed`.
3. `handle` gets `params.id` and `body.name` typed and parsed, and the `SynergyContext`. It returns the `Tag`, and the wrapper sends it as JSON with 200.
4. `renameTag` writes, so it takes the whole context first and gets the transaction and the actor from it ([[D335]]). `withUserLock` wraps it.
5. `renameTag` throws `SynergyError` for an expected failure, from any depth. The guard rolls back and answers 404 or 409.

The package exports the endpoint from its `server.ts`. The route file in `apps/app` connects it to a URL. This is `apps/app/src/app/api/synergy/tags/[id]/route.ts`:

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { renameTagEndpoint } from '@sidekick/synergy/server';

/** Renames a tag on every entity that has it (see renameTagEndpoint) */
export const PATCH = withApiGuard(withSynergyContext(renameTagEndpoint));
```

Each HTTP method is its own export. A feature's endpoint adds its entitlement: `withApiGuard(withSynergyContext(createNoteEndpoint), { feature: FEATURE_KEY })`.

An integration test calls the same route handler with a real `Request` and the real database. Only the Supabase session is faked. From `packages/platform/synergy/tests/integration/tags.test.ts`:

```ts
import {
   NOTES,
   signInAs,
   TASKS,
   withSynergyContext,
   withTestContext,
} from '../helpers';

vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const PATCH_TAG = withApiGuard(withSynergyContext(renameTagEndpoint));

function patchTag(id: string, name: string): Promise<Response> {
   return PATCH_TAG(
      new Request(`http://localhost/api/synergy/tags/${id}`, {
         method: 'PATCH',
         body: JSON.stringify({ name }),
      }),
      { params: Promise.resolve({ id }) },
   );
}

it('refuses a name that another tag in use has, and changes nothing', async () => {
   const noteId = await createNote();
   const ml = await addTag(noteId, 'ml');
   const ai = await addTag(await createTask(), 'ai');

   const response = await patchTag(ml.id, 'ai');

   expect(response.status).toBe(409);
   expect(await response.json()).toEqual({ code: 'tag_name_in_use' });
   expect(await storedTags()).toEqual([
      { ...ai, deleted: false },
      { ...ml, deleted: false },
   ]);
   expect(await countRenames(ml.id)).toBe(0);
});
```

`tests/helpers.ts` holds the test's `withSynergyContext` with the sandbox's linkable types, and `signInAs`. Each package that tests entity endpoints has one.

### An endpoint without entities

An endpoint that does not work with entities uses `defineEndpoint` and gets `ApiContext`. This is `apps/app/src/app/api/health/route.ts`:

```ts
import { defineEndpoint, withApiGuard } from '@sidekick/core/api';

/** Health check for a signed-in caller: answers `{ status: 'ok' }` */
const healthEndpoint = defineEndpoint({
   async handle(): Promise<{ status: 'ok' }> {
      return { status: 'ok' };
   },
});

export const GET = withApiGuard(healthEndpoint);
```

`defineEndpoint` names no types: the context is `ApiContext` by default, and TypeScript infers the segments, the query and the body from the schemas. The queries in `handle` need no user filter: RLS limits `context.tx` to the caller's rows.

## Decision history

- 2026-11-19 · accepted · An error response rolls back ([[D268]]), Synergy lesson 4. Retires the Phase 2 rule that a handler which writes and then returns an error response commits, and with it "handlers validate before they write".
- 2026-12-30 · accepted · Every endpoint is a definition ([[D333]]) and an expected failure is a thrown `ApiError` ([[D334]]), Synergy review rows 14 and 16. Removes `ApiHandler`, the `lockUser` option (the lock follows the method), `createErrorResponse` and `ErrorResponseRollback`. [[D268]] now reads "whatever an endpoint throws rolls back".
- 2026-12-31 · accepted · A read sees one moment and cannot write ([[D336]]), Synergy review row 18.
- 2026-12-31 · accepted · The guard's own errors are `{ code }` in snake_case, like every other error (backlog B15).
