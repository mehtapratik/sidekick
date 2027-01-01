---
publish: true
id: build.phase-3.lesson-14.code-core
title: "Synergy Lesson 14 Code, Part 2: Core"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - security
   - api
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Code, Part 2 — Core


This page has the final code of `@sidekick/core`: how every endpoint is defined, how a failure travels, how the guard opens the transaction, and the policy helper. Core imports nothing of Synergy, so you write it first.

Work on the branch from [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|part 1]], from the repo root (`~/Projects/sidekick`). The code is the merged code, copied by a script from `9b69404`. **New file** and **Replace the whole file** show all of the file. **Change these lines** is a `diff` block with the whole change: remove the `-` lines and add the `+` lines. The numbers name the pull requests that made the change, so you can find the prompt for it in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|the walkthrough]].

## The endpoint and the guard

Read `endpoint.ts` first ([[D333]]), then `api-error.ts` ([[D334]]), then `guard.ts`, which runs both.

### `packages/foundation/core/src/api/api-error.ts`

New file. From #118.

```ts
import type { HttpErrorStatus } from '../http/status';

/** The body of every API error response: a stable code, never words (D201) */
export interface ApiErrorBody<Code extends string = string> {
   /** Which error happened; the client looks up the words */
   code: Code;
}

type ApiErrorFacts = Readonly<Record<string, string | number | boolean>>;

/**
 * Facts a client needs to act on an error: a value, such as a count to show,
 * or a list of items, such as the links that block a save. Values only, never
 * locale-specific copies (D201).
 */
export type ApiErrorDetails = Readonly<
   Record<string, ApiErrorFacts[string] | ReadonlyArray<ApiErrorFacts>>
>;

/**
 * An expected failure of a request, such as a stale save (D334). Throw it from
 * any depth: withApiGuard rolls the transaction back (D268) and answers with
 * its status and body. Anything else that is thrown is a bug and answers 500.
 */
export class ApiError<Code extends string = string> extends Error {
   constructor(
      readonly code: Code,
      readonly status: HttpErrorStatus,
      readonly details?: ApiErrorDetails,
   ) {
      super(code);
      this.name = 'ApiError';
   }

   /** What the client gets: the details, then the code, so a detail can never replace it */
   toBody(): ApiErrorBody<Code> {
      return { ...this.details, code: this.code };
   }
}
```

### `packages/foundation/core/src/api/api-error.test.ts`

New file. From #118.

```ts
import { describe, expect, it } from 'vitest';

import { HTTP_STATUS } from '../http/status';
import { ApiError } from './api-error';

describe('ApiError', () => {
   it('has a body of its code only', () => {
      const error = new ApiError('not_found', HTTP_STATUS.NOT_FOUND);

      expect(error.status).toBe(404);
      expect(error.toBody()).toEqual({ code: 'not_found' });
   });

   it('puts the details beside the code', () => {
      const error = new ApiError('cycle', HTTP_STATUS.CONFLICT, {
         referencedBy: 2,
      });

      expect(error.toBody()).toEqual({ code: 'cycle', referencedBy: 2 });
   });

   it('never lets a detail replace the code', () => {
      const error = new ApiError('not_found', HTTP_STATUS.NOT_FOUND, {
         code: 'something_else',
      });

      expect(error.toBody()).toEqual({ code: 'not_found' });
   });
});
```

### `packages/foundation/core/src/api/create-or-replay.ts`

Replace the whole file. From #118.

```ts
import { API_ERROR_CODE, HTTP_STATUS } from '../http/status';
import { ApiError } from './api-error';

/** What createOrReplay needs to decide, and to create when it must */
export interface CreateOrReplayOptions<Row> {
   /** Reads the caller's row for the client's id, or `undefined` if there is none */
   find: () => Promise<Row | undefined>;
   /** Whether the row found is what this request would create */
   matches: (existing: Row) => boolean;
   /** The normal create path. Runs only when `find` found nothing. */
   create: () => Promise<Row>;
}

/**
 * Makes a create with a client-generated id safe to repeat (D272):
 * 1. nothing has the id: create it;
 * 2. a row has it and is what this request would create: return that row,
 *    writing nothing (a retry of a lost response);
 * 3. a row has it and is something else: throw an ApiError that answers 409
 *    `id_in_use`.
 *
 * It knows nothing about tables: the caller supplies the three steps. The
 * request must hold the user's lock, as every POST does, so that two requests
 * of one user can't both find nothing and both create.
 */
export async function createOrReplay<Row>(
   options: CreateOrReplayOptions<Row>,
): Promise<Row> {
   const existing = await options.find();

   if (existing === undefined) {
      return options.create();
   }

   if (!options.matches(existing)) {
      throw new ApiError(API_ERROR_CODE.ID_IN_USE, HTTP_STATUS.CONFLICT);
   }

   return existing;
}
```

### `packages/foundation/core/src/api/create-or-replay.test.ts`

Replace the whole file. From #118.

```ts
import { describe, expect, it, vi } from 'vitest';

import { createOrReplay } from './create-or-replay';

interface Item {
   id: string;
   title: string;
}

const STORED: Item = { id: 'a', title: 'First' };

describe('createOrReplay', () => {
   it('creates when nothing has id', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => undefined,
         matches: () => false,
         create,
      });

      expect(result).toEqual(STORED);
      expect(create).toHaveBeenCalledOnce();
   });

   it('returns the existing row, and creates nothing, when it matches', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => STORED,
         matches: (existing) => existing.id === 'a',
         create,
      });

      expect(result).toEqual(STORED);
      expect(create).not.toHaveBeenCalled();
   });

   it('throws 409 id_in_use, and creates nothing, when the row is something else', async () => {
      const create = vi.fn(async () => STORED);

      await expect(
         createOrReplay({
            find: async () => STORED,
            matches: (existing) => existing.id === 'b',
            create,
         }),
      ).rejects.toThrow(
         expect.objectContaining({ code: 'id_in_use', status: 409 }),
      );
      expect(create).not.toHaveBeenCalled();
   });
});
```

### `packages/foundation/core/src/api/endpoint.ts`

New file. From #118, #121.

```ts
import { createHash } from 'node:crypto';

import type { z } from 'zod';

import { HTTP_STATUS, type HttpSuccessStatus } from '../http/status';
import type { ApiContext } from './guard';
import {
   parseQueryParams,
   parseRequestBody,
   parseRouteParams,
   type RouteParams,
} from './validation';

/** What the work of an endpoint gets: the context and the parsed input, never the request */
export interface EndpointInput<Context, Params, Query, Body> {
   /** Who calls, and in which transaction */
   context: Context;
   /** The route's dynamic segments, parsed; `undefined` when the endpoint names no schema for them */
   params: Params;
   /** The query string, parsed; `undefined` when the endpoint names no schema for it */
   query: Query;
   /** The JSON body, parsed; `undefined` when the endpoint names no schema for it */
   body: Body;
   /** The request's headers, for the rare endpoint that reads one of its own */
   headers: Headers;
}

/**
 * One endpoint as data: what it takes, what it answers, and the work (D333).
 * The wrapper takes JSON and answers JSON. The first endpoint that streams, or
 * takes a file, needs a decision first: a stream must not hold the
 * transaction open.
 */
export interface EndpointDefinition<Context, Params, Query, Body> {
   /** The route's dynamic segments. Segments that do not match answer 404 (D282). */
   params?: z.ZodType<Params>;
   /** The query string. A query that does not match answers 400. */
   query?: z.ZodType<Query>;
   /** The JSON body. A body that does not match, or is not JSON, answers 400. */
   body?: z.ZodType<Body>;
   /** The status of a success; 200 when left out */
   status?: HttpSuccessStatus;
   /**
    * Answers with an ETag of the exact JSON, and a `GET` or `HEAD` whose
    * `If-None-Match` already names it with 304 and no body (D271)
    */
   etag?: boolean;
   /**
    * The work. It returns what the client gets as JSON, or nothing for an empty
    * body. An expected failure is thrown as an ApiError (D334).
    */
   handle: (
      input: EndpointInput<Context, Params, Query, Body>,
   ) => Promise<unknown>;
}

/** What the guard gives an endpoint to run it */
interface EndpointArgs<Context> {
   /** What the endpoint's work gets as its context */
   context: Context;
   /** The request, for its URL, method and headers; its body is already read */
   req: Request;
   /** The route's dynamic segments, not checked yet */
   params: RouteParams;
   /** The body as text, read before the transaction; `undefined` for `GET` and `HEAD` */
   rawBody: string | undefined;
}

// Not exported: only defineEndpoint makes an Endpoint, so the guard can't be
// given a plain function that parses its input in its own way
const run = Symbol('run');

/** An endpoint made by defineEndpoint: the only thing withApiGuard takes */
export interface Endpoint<Context> {
   readonly [run]: (args: EndpointArgs<Context>) => Promise<Response>;
}

/**
 * Methods that only read: the guard runs them in a transaction that sees one
 * moment of the database and cannot write (D336), takes no user lock and reads
 * no body for them, and only they get a 304 for a cached copy.
 */
export const READ_METHODS: ReadonlyArray<string> = ['GET', 'HEAD'];

/**
 * The ETag of an answer: a hash of the exact JSON the API sends, so it changes
 * whenever any field does and never otherwise. HTTP requires an ETag to cover
 * the whole response (RFC 9110).
 */
export function createETag(answer: unknown): string {
   const hash = createHash('sha256')
      .update(JSON.stringify(answer))
      .digest('base64url');

   return `"${hash}"`;
}

/**
 * Whether an `If-None-Match` header names this ETag. The header may list
 * several ETags, mark them weak (`W/"4"`) or be `*`.
 */
function matchesIfNoneMatch(ifNoneMatch: string | null, etag: string): boolean {
   if (!ifNoneMatch) {
      return false;
   }

   return ifNoneMatch
      .split(',')
      .map((tag) => tag.trim().replace(/^W\//, ''))
      .some((tag) => tag === '*' || tag === etag);
}

function answerWithETag(
   req: Request,
   answer: unknown,
   status: HttpSuccessStatus,
): Response {
   const etag = createETag(answer);
   // private: only the caller's browser may store it; no-cache: it must ask
   // (cheaply, with If-None-Match) before it uses it again
   const headers = { 'ETag': etag, 'Cache-Control': 'private, no-cache' };

   if (
      READ_METHODS.includes(req.method) &&
      matchesIfNoneMatch(req.headers.get('if-none-match'), etag)
   ) {
      return new Response(null, { status: HTTP_STATUS.NOT_MODIFIED, headers });
   }

   return Response.json(answer, { status, headers });
}

/**
 * Makes an endpoint from its definition (D333). Every endpoint runs the same
 * steps in the same order:
 *
 * 1. the route's segments (404),
 * 2. the query (400),
 * 3. the body (400),
 * 4. the work,
 * 5. the answer: JSON with the definition's status, an empty body, or 304.
 *
 * @param definition The schemas, the status, the ETag, and the work
 * @returns The endpoint that withApiGuard (or a context wrapper) takes
 */
export function defineEndpoint<
   Context = ApiContext,
   Params = undefined,
   Query = undefined,
   Body = undefined,
>(
   definition: EndpointDefinition<Context, Params, Query, Body>,
): Endpoint<Context> {
   const { params, query, body, status = HTTP_STATUS.OK, etag } = definition;

   return {
      [run]: async ({ context, req, params: segments, rawBody }) => {
         // A part without a schema has the type `undefined`, and is `undefined`
         const input: EndpointInput<Context, Params, Query, Body> = {
            context,
            params: (params && parseRouteParams(segments, params)) as Params,
            query: (query &&
               parseQueryParams(new URL(req.url), query)) as Query,
            body: (body && parseRequestBody(rawBody, body)) as Body,
            headers: req.headers,
         };
         const answer = await definition.handle(input);

         if (answer instanceof Response) {
            throw new Error(
               'An endpoint returns the JSON of its answer, never a Response: return the data, and set `status` or `etag` in the definition',
            );
         }

         if (answer === undefined) {
            return new Response(null, { status });
         }

         return etag
            ? answerWithETag(req, answer, status)
            : Response.json(answer, { status });
      },
   };
}

/** Runs an endpoint. Only the guard calls it. */
export function runEndpoint<Context>(
   endpoint: Endpoint<Context>,
   args: EndpointArgs<Context>,
): Promise<Response> {
   return endpoint[run](args);
}

/**
 * Gives an endpoint that needs its own context, such as Synergy's, what it
 * needs, made from the guard's context. The context is made before the
 * endpoint parses its input.
 * @param endpoint An endpoint made for the inner context
 * @param toInner Makes the inner context from the outer one
 * @returns The same endpoint, for the outer context
 */
export function mapEndpointContext<Outer, Inner>(
   endpoint: Endpoint<Inner>,
   toInner: (context: Outer) => Promise<Inner>,
): Endpoint<Outer> {
   return {
      [run]: async ({ context, ...rest }) =>
         endpoint[run]({ context: await toInner(context), ...rest }),
   };
}
```

### `packages/foundation/core/src/api/endpoint.test.ts`

New file. From #118.

```ts
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HTTP_STATUS } from '../http/status';
import { ApiError } from './api-error';
import {
   createETag,
   defineEndpoint,
   runEndpoint,
   type Endpoint,
   type EndpointDefinition,
   type EndpointInput,
} from './endpoint';
import { idParamsSchema, type RouteParams } from './validation';

const ID = '0b5c1c0e-6f0e-4c0e-8a3e-4b3c2d1e0f9a';
const CONTEXT = { userId: 'user-1' };

type TestContext = typeof CONTEXT;

/** What a test sends: the method, the route's segments, the body as text and the headers */
interface TestRequest {
   method?: string;
   query?: string;
   params?: RouteParams;
   rawBody?: string;
   headers?: HeadersInit;
}

/** Runs an endpoint the way the guard does, with a request a test describes */
function call(
   endpoint: Endpoint<TestContext>,
   {
      method = 'GET',
      query = '',
      params = {},
      rawBody,
      headers,
   }: TestRequest = {},
): Promise<Response> {
   return runEndpoint(endpoint, {
      context: CONTEXT,
      req: new Request(`http://localhost/api/test${query}`, {
         method,
         headers,
      }),
      params,
      rawBody,
   });
}

/** What the guard answers for the ApiError an endpoint throws: its status and body */
async function callAndCatch(
   endpoint: Endpoint<TestContext>,
   request: TestRequest,
): Promise<{ status: number; body: unknown }> {
   try {
      await call(endpoint, request);
   } catch (error) {
      if (error instanceof ApiError) {
         return { status: error.status, body: error.toBody() };
      }
      throw error;
   }
   throw new Error('expected an ApiError');
}

function define<Params = undefined, Query = undefined, Body = undefined>(
   definition: EndpointDefinition<TestContext, Params, Query, Body>,
): Endpoint<TestContext> {
   return defineEndpoint(definition);
}

const bodySchema = z.object({ title: z.string().min(1) });

describe('defineEndpoint: input', () => {
   it('answers 404 for a bad id, also when the body is bad (D282)', async () => {
      const handle = vi.fn(async () => ({ ok: true }));
      const endpoint = define({
         params: idParamsSchema,
         body: bodySchema,
         handle,
      });

      const answer = await callAndCatch(endpoint, {
         method: 'PUT',
         params: { id: 'not-a-uuid' },
         rawBody: 'not json',
      });

      expect(answer).toEqual({ status: 404, body: { code: 'not_found' } });
      expect(handle).not.toHaveBeenCalled();
   });

   it.each([
      ['a bad query', { query: '?direction=sideways' }],
      ['a bad body', { rawBody: '{"title":""}' }],
      ['a body that is not JSON', { rawBody: 'not json' }],
      ['no body', { rawBody: undefined }],
   ])('answers 400 validation_failed for %s', async (_, request) => {
      const handle = vi.fn(async () => ({ ok: true }));
      const endpoint = define({
         query: z.object({ direction: z.enum(['out', 'in']).default('out') }),
         body: bodySchema,
         handle,
      });

      const answer = await callAndCatch(endpoint, {
         method: 'POST',
         rawBody: '{"title":"Hello"}',
         ...request,
      });

      expect(answer).toMatchObject({
         status: 400,
         body: { code: 'validation_failed' },
      });
      expect(handle).not.toHaveBeenCalled();
   });

   it('gives the work the parsed values, defaults included, and the context', async () => {
      const handle =
         vi.fn<
            (
               input: EndpointInput<TestContext, unknown, unknown, unknown>,
            ) => Promise<undefined>
         >();
      const endpoint = define({
         params: idParamsSchema,
         query: z.object({ direction: z.enum(['out', 'in']).default('out') }),
         body: bodySchema,
         handle,
      });

      await call(endpoint, {
         method: 'PATCH',
         params: { id: ID },
         rawBody: '{"title":"Hello","extra":1}',
         headers: { 'Idempotency-Key': 'k-1' },
      });

      expect(handle).toHaveBeenCalledWith({
         context: CONTEXT,
         params: { id: ID },
         query: { direction: 'out' },
         body: { title: 'Hello' },
         headers: expect.any(Headers),
      });
      expect(handle.mock.calls[0]?.[0].headers.get('idempotency-key')).toBe(
         'k-1',
      );
   });

   it('gives `undefined` for a part without a schema', async () => {
      const handle = vi.fn(async () => undefined);

      await call(define({ handle }), {
         method: 'POST',
         query: '?any=thing',
         params: { id: ID },
         rawBody: '{"title":"Hello"}',
      });

      expect(handle).toHaveBeenCalledWith(
         expect.objectContaining({
            params: undefined,
            query: undefined,
            body: undefined,
         }),
      );
   });
});

describe('defineEndpoint: answer', () => {
   it('answers 200 with the JSON the work returns', async () => {
      const response = await call(define({ handle: async () => ({ a: 1 }) }));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ a: 1 });
      expect(response.headers.get('ETag')).toBeNull();
   });

   it('answers with the status of the definition', async () => {
      const response = await call(
         define({
            status: HTTP_STATUS.CREATED,
            handle: async () => ({ a: 1 }),
         }),
         { method: 'POST' },
      );

      expect(response.status).toBe(201);
   });

   it('answers an empty body when the work returns nothing', async () => {
      const response = await call(define({ handle: async () => undefined }), {
         method: 'DELETE',
      });

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('');
   });

   it('throws a plain Error, so the guard answers 500, when the work returns a Response', async () => {
      const endpoint = define({ handle: async () => Response.json({ a: 1 }) });

      await expect(call(endpoint)).rejects.toThrow(/never a Response/);
   });
});

describe('defineEndpoint: ETag', () => {
   const answer = { id: ID, title: 'A note' };
   const etag = createETag(answer);
   const endpoint = define({ etag: true, handle: async () => answer });

   it('answers with the ETag of the exact JSON, revalidated each time', async () => {
      const response = await call(endpoint);

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
      expect(await response.json()).toEqual(answer);
   });

   it('keeps the status of the definition', async () => {
      const response = await call(
         define({
            etag: true,
            status: HTTP_STATUS.CREATED,
            handle: async () => answer,
         }),
         { method: 'POST' },
      );

      expect(response.status).toBe(201);
      expect(response.headers.get('ETag')).toBe(etag);
   });

   it.each([
      ['the same ETag', etag],
      ['one of several ETags', `"other", ${etag}`],
      ['a weak ETag', `W/${etag}`],
      ['any ETag', '*'],
   ])('answers 304 with no body to a GET that names %s', async (_, header) => {
      const response = await call(endpoint, {
         headers: { 'If-None-Match': header },
      });

      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(await response.text()).toBe('');
   });

   it('answers 304 to a HEAD that names the ETag', async () => {
      const response = await call(endpoint, {
         method: 'HEAD',
         headers: { 'If-None-Match': etag },
      });

      expect(response.status).toBe(304);
   });

   it('answers 200 to a GET that names another ETag', async () => {
      const response = await call(endpoint, {
         headers: { 'If-None-Match': '"other"' },
      });

      expect(response.status).toBe(200);
   });

   it('answers 200 with the new ETag to a PATCH, whatever it names', async () => {
      const response = await call(endpoint, {
         method: 'PATCH',
         headers: { 'If-None-Match': etag },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(etag);
   });
});

describe('createETag', () => {
   it('is the same for the same JSON', () => {
      expect(createETag({ ...{ a: 1 } })).toBe(createETag({ a: 1 }));
   });

   it('changes when any field changes', () => {
      expect(createETag({ a: 1, status: 'deprecated' })).not.toBe(
         createETag({ a: 1, status: 'active' }),
      );
   });
});
```

### `packages/foundation/core/src/api/endpoint.types.test.ts`

New file. From #118.

```ts
import { describe, expect, it } from 'vitest';

import { defineEndpoint } from './endpoint';
import { withApiGuard } from './guard';

// These checks run when the package type-checks: each @ts-expect-error fails
// the typecheck if the line below it ever compiles.
describe('the types of an endpoint', () => {
   it('refuses what must not compile', () => {
      // @ts-expect-error a plain function is not an endpoint: only defineEndpoint makes one
      withApiGuard(async () => Response.json({ ok: true }));

      defineEndpoint({
         // @ts-expect-error a part without a schema is `undefined`, so it has no `id`
         handle: async ({ params }) => params.id,
      });

      defineEndpoint({
         // @ts-expect-error a success never answers with an error status
         status: 404,
         handle: async () => undefined,
      });

      expect(true).toBe(true);
   });

   it("gives an endpoint without entities the guard's context, with no type named", () => {
      // Compiles only if `context` is ApiContext without `<ApiContext>`
      withApiGuard(
         defineEndpoint({
            handle: async ({ context }) => context.caller.userId,
         }),
      );

      expect(true).toBe(true);
   });
});
```

### `packages/foundation/core/src/api/guard.ts`

Replace the whole file. From #118, #120, #121, #122.

```ts
import 'server-only';

import { withRLS, type RlsTx, type TxContext } from '../db/rls';
import { getEnabledFeatures } from '../features/entitlements';
import { API_ERROR_CODE, HTTP_STATUS } from '../http/status';
import {
   logEvent,
   toLoggedError,
   type ApiDeniedEvent,
} from '../observability/log';
import { ApiError } from './api-error';
import { resolveApiCaller, type ApiCaller } from './auth';
import { READ_METHODS, runEndpoint, type Endpoint } from './endpoint';
import type { RouteParams } from './validation';

/** Extra checks withApiGuard runs before the endpoint */
export interface GuardOptions {
   /** Key of the feature the caller must be entitled to */
   feature?: string;
   /**
    * Scope an API-key caller must hold. API keys arrive in Phase 9; until then
    * it refuses nobody, because a session caller has no scopes and skips this
    * check. It stays so a route can name its scope before keys exist.
    */
   requireScope?: string;
}

/**
 * Next.js's second route-handler argument. A route with dynamic segments gets
 * them as a promise; a route with none gets no `params` at all.
 */
export interface RouteContext {
   params?: Promise<RouteParams>;
}

/** What withApiGuard gives every endpoint: the caller, inside their transaction */
export interface ApiContext extends TxContext {
   /** Who is calling */
   caller: ApiCaller;
   /** Reads the caller's enabled feature keys; the query runs at most once per request */
   readEnabledFeatures: () => Promise<string[]>;
}

/**
 * The guard's own errors and their statuses. The body is `{ code }`, like every
 * other error: the client looks up the words for a code (D201).
 */
const GUARD_ERROR_STATUS = {
   [API_ERROR_CODE.UNAUTHENTICATED]: HTTP_STATUS.UNAUTHORIZED,
   [API_ERROR_CODE.SCOPE_MISSING]: HTTP_STATUS.FORBIDDEN,
   [API_ERROR_CODE.FEATURE_DISABLED]: HTTP_STATUS.FORBIDDEN,
   [API_ERROR_CODE.INTERNAL]: HTTP_STATUS.INTERNAL_SERVER_ERROR,
} as const;

type GuardErrorCode = keyof typeof GUARD_ERROR_STATUS;

/** The response for one of the guard's own errors */
function createGuardErrorResponse(code: GuardErrorCode): Response {
   return Response.json({ code }, { status: GUARD_ERROR_STATUS[code] });
}

/** Scopes only narrow what an API key may do; a session caller has no scopes to check */
function isMissingScope(caller: ApiCaller, scope?: string): boolean {
   return (
      caller.kind === 'key' &&
      scope !== undefined &&
      !caller.scopes.includes(scope)
   );
}

/** Why the checks turned a caller away: the fields api.denied adds to the request's */
type GuardDenial = Pick<ApiDeniedEvent, 'code' | 'feature' | 'scope'>;

/**
 * Builds a reader of the caller's enabled features that queries once and then
 * answers from the first result. It lives for one transaction only: never cache
 * authorization across requests, because a revoked feature must stop at once.
 */
function createEnabledFeaturesReader(tx: RlsTx): () => Promise<string[]> {
   // The one mutable value: the first call's promise, shared by every later call
   let enabledFeatures: Promise<string[]> | undefined;

   return () => (enabledFeatures ??= getEnabledFeatures(tx));
}

/**
 * The auth, scope and feature checks, then the endpoint. Decides and never logs:
 * withApiGuard logs what it returns, and what it throws.
 */
async function authorizeAndHandle(
   caller: ApiCaller | undefined,
   endpoint: Endpoint<ApiContext>,
   opts: GuardOptions,
   req: Request,
   ctx: RouteContext,
): Promise<Response | GuardDenial> {
   // No caller: nobody signed in, or an API key we can't look up yet (Phase 9)
   if (!caller) {
      return { code: API_ERROR_CODE.UNAUTHENTICATED };
   }

   // Needs no database, so it runs before a transaction (and a pooled connection) is taken
   if (isMissingScope(caller, opts.requireScope)) {
      return { code: API_ERROR_CODE.SCOPE_MISSING, scope: opts.requireScope };
   }

   // Read before the transaction, so no pooled connection and no user lock
   // waits on a slow client. Next.js sends no params to a route with no
   // dynamic segments. The endpoint parses both at its own step.
   const isRead = READ_METHODS.includes(req.method);
   const params = (await ctx.params) ?? {};
   const rawBody = isRead ? undefined : await req.text().catch(() => undefined);

   return withRLS(
      caller.userId,
      async (tx) => {
         const readEnabledFeatures = createEnabledFeaturesReader(tx);

         if (
            opts.feature &&
            !(await readEnabledFeatures()).includes(opts.feature)
         ) {
            return {
               code: API_ERROR_CODE.FEATURE_DISABLED,
               feature: opts.feature,
            };
         }

         // A failure is a throw, so it undoes everything the endpoint wrote (D268)
         return runEndpoint(endpoint, {
            context: { tx, caller, readEnabledFeatures },
            req,
            params,
            rawBody,
         });
      },
      isRead ? { readOnly: true } : { lockUser: true },
   );
}

/**
 * Wraps an endpoint with authentication, scope and feature checks, and runs it
 * inside one RLS transaction for the caller. Every App Router route handler must use it.
 * @param endpoint Made by defineEndpoint (or defineEntityEndpoint and its context wrapper); runs only for an authenticated, permitted caller
 * @param opts Feature the caller must be entitled to, and scope a key caller must hold
 * @returns A Next.js route handler
 * @description
 * - It runs from cheapest to most expensive
 * - Every method except `GET` and `HEAD` takes the user's lock first in the transaction
 * - `GET` and `HEAD` run in a transaction that sees one moment and cannot write (D336)
 * - An ApiError the endpoint throws becomes its error response; any other throw is a 500
 * - A request stops at the first failure
 * - It is the one place that logs: api.denied, api.error, then api.request for every request
 */
export function withApiGuard(
   endpoint: Endpoint<ApiContext>,
   opts: GuardOptions = {},
): (req: Request, ctx: RouteContext) => Promise<Response> {
   return async function apiGuard(req, ctx) {
      const startedAt = performance.now();
      const request = { method: req.method, path: new URL(req.url).pathname };
      // Known once the caller resolves, and still needed if a later step throws
      let userId: string | null = null;
      // The code of an error answer, so the log line and the client have the same word
      let errorCode: string | undefined;
      let response: Response;

      try {
         const caller = await resolveApiCaller(req);
         userId = caller?.userId ?? null;

         // `await`, not a bare promise: the try/catch only catches a rejection it awaits
         const outcome = await authorizeAndHandle(
            caller,
            endpoint,
            opts,
            req,
            ctx,
         );

         if (outcome instanceof Response) {
            response = outcome;
         } else {
            // Turned away: log why, then send the matching { code } body
            logEvent({ event: 'api.denied', ...request, userId, ...outcome });
            errorCode = outcome.code;
            response = createGuardErrorResponse(outcome.code);
         }
      } catch (error) {
         // withRLS has already rolled the transaction back: an expected failure
         // answers with its own status and body (D334), anything else is a bug
         if (error instanceof ApiError) {
            errorCode = error.code;
            response = Response.json(error.toBody(), { status: error.status });
         } else {
            logEvent({
               event: 'api.error',
               ...request,
               userId,
               error: toLoggedError(error),
            });
            errorCode = API_ERROR_CODE.INTERNAL;
            response = createGuardErrorResponse(API_ERROR_CODE.INTERNAL);
         }
      }

      logEvent({
         event: 'api.request',
         ...request,
         userId,
         status: response.status,
         code: errorCode,
         latencyMs: Math.round(performance.now() - startedAt),
      });
      return response;
   };
}
```

### `packages/foundation/core/src/api/guard.test.ts`

Replace the whole file. From #118, #121.

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
   createMockHttpRequest,
   NO_ROUTE_CONTEXT,
} from '@sidekick/test-utils/http';

import {
   MOCK_KEY_CALLER,
   MOCK_RLS_TX,
   MOCK_SESSION_CALLER,
} from '../../tests/helpers/mocks';
import { withRLS } from '../db/rls';
import { getEnabledFeatures } from '../features/entitlements';
import { logEvent, type LogEvent } from '../observability/log';
import { ApiError } from './api-error';
import { resolveApiCaller } from './auth';
import { defineEndpoint, type EndpointInput } from './endpoint';
import { withApiGuard, type ApiContext } from './guard';

vi.mock('./auth', () => ({ resolveApiCaller: vi.fn() }));
vi.mock('../db/rls', () => ({ withRLS: vi.fn() }));
vi.mock('../features/entitlements', () => ({ getEnabledFeatures: vi.fn() }));
// Spies that keep the real code: toLoggedError runs for real, logEvent is silenced below
vi.mock('../observability/log', { spy: true });

type MockInput = EndpointInput<ApiContext, unknown, unknown, unknown>;

/** The work of the endpoint under test: answers `{ ok: true }` unless a test says otherwise */
const mockHandler = vi.fn<(input: MockInput) => Promise<unknown>>();

/** An endpoint whose work is mockHandler, with whatever schemas a test names */
function createMockEndpoint(
   schemas: { params?: z.ZodType; body?: z.ZodType } = {},
) {
   return defineEndpoint<ApiContext, unknown, unknown, unknown>({
      ...schemas,
      handle: mockHandler,
   });
}

const mockEndpoint = createMockEndpoint();

/** Every event the guard logged, in order */
function loggedEvents(): LogEvent[] {
   return vi.mocked(logEvent).mock.calls.map(([event]) => event);
}

/** The fields every event for createMockHttpRequest() carries */
const MOCK_REQUEST_FIELDS = { method: 'GET', path: '/api/test' };

describe('withApiGuard', () => {
   beforeEach(() => {
      vi.resetAllMocks();
      vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_SESSION_CALLER);
      // Run the callback the way withRLS does, minus the database
      vi.mocked(withRLS).mockImplementation(async (_userId, fn) =>
         fn(MOCK_RLS_TX),
      );
      vi.mocked(getEnabledFeatures).mockResolvedValue(['core-drive']);
      vi.mocked(logEvent).mockImplementation(() => {});
      mockHandler.mockResolvedValue({ ok: true });
   });

   it('responds 401 without opening a transaction when there is no caller', async () => {
      vi.mocked(resolveApiCaller).mockResolvedValue(undefined);
      const response = await withApiGuard(mockEndpoint)(
         createMockHttpRequest(),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
         code: 'unauthenticated',
      });
      expect(withRLS).not.toHaveBeenCalled();
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('responds 403 without opening a transaction when a key caller lacks the scope', async () => {
      vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_KEY_CALLER);
      const guarded = withApiGuard(mockEndpoint, {
         requireScope: 'notes:write',
      });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
         code: 'scope_missing',
      });
      expect(withRLS).not.toHaveBeenCalled();
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('lets a key caller with the scope through', async () => {
      vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_KEY_CALLER);
      const guarded = withApiGuard(mockEndpoint, {
         requireScope: 'notes:read',
      });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(200);
      expect(mockHandler).toHaveBeenCalledOnce();
   });

   it('skips the scope check for session callers', async () => {
      const guarded = withApiGuard(mockEndpoint, {
         requireScope: 'notes:write',
      });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(200);
      expect(mockHandler).toHaveBeenCalledOnce();
   });

   it('responds 403 when the caller is not entitled to the feature', async () => {
      const guarded = withApiGuard(mockEndpoint, { feature: 'taxila' });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
         code: 'feature_disabled',
      });
      expect(getEnabledFeatures).toHaveBeenCalledWith(MOCK_RLS_TX);
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('does not read entitlements when no feature is required', async () => {
      const response = await withApiGuard(mockEndpoint)(
         createMockHttpRequest(),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(200);
      expect(getEnabledFeatures).not.toHaveBeenCalled();
   });

   it('runs the endpoint in the caller’s transaction with the awaited params', async () => {
      const mockCtx = { params: Promise.resolve({ id: 'note-1' }) };
      const guarded = withApiGuard(
         createMockEndpoint({ params: z.object({ id: z.string() }) }),
         { feature: 'core-drive' },
      );
      const response = await guarded(createMockHttpRequest(), mockCtx);

      expect(withRLS).toHaveBeenCalledWith(
         MOCK_SESSION_CALLER.userId,
         expect.any(Function),
         { readOnly: true },
      );
      expect(mockHandler).toHaveBeenCalledWith(
         expect.objectContaining({
            context: {
               tx: MOCK_RLS_TX,
               caller: MOCK_SESSION_CALLER,
               readEnabledFeatures: expect.any(Function),
            },
            params: { id: 'note-1' },
         }),
      );
      expect(await response.json()).toEqual({ ok: true });
   });

   it('gives the endpoint empty params when the route has no dynamic segments', async () => {
      await withApiGuard(
         createMockEndpoint({
            params: z.object({ id: z.string().optional() }),
         }),
      )(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(mockHandler).toHaveBeenCalledWith(
         expect.objectContaining({ params: {} }),
      );
   });

   it('reads entitlements once when the guard and the handler both need them', async () => {
      mockHandler.mockImplementation(
         async ({ context: { readEnabledFeatures } }) => {
            await readEnabledFeatures();
            return readEnabledFeatures();
         },
      );
      const guarded = withApiGuard(mockEndpoint, { feature: 'core-drive' });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(await response.json()).toEqual(['core-drive']);
      expect(getEnabledFeatures).toHaveBeenCalledOnce();
   });

   it('reads entitlements again on the next request', async () => {
      mockHandler.mockImplementation(
         async ({ context: { readEnabledFeatures } }) => readEnabledFeatures(),
      );
      const guarded = withApiGuard(mockEndpoint);
      await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(getEnabledFeatures).toHaveBeenCalledTimes(2);
   });

   it.each([
      ['GET', { readOnly: true }],
      ['HEAD', { readOnly: true }],
      ['POST', { lockUser: true }],
      ['PUT', { lockUser: true }],
      ['PATCH', { lockUser: true }],
      ['DELETE', { lockUser: true }],
   ])('for a %s, opens the transaction with %o', async (method, options) => {
      await withApiGuard(mockEndpoint)(
         new Request('http://localhost/api/test', { method }),
         NO_ROUTE_CONTEXT,
      );

      expect(withRLS).toHaveBeenCalledWith(
         MOCK_SESSION_CALLER.userId,
         expect.any(Function),
         options,
      );
   });

   it('reads the body before it opens the transaction', async () => {
      const mockRequest = new Request('http://localhost/api/test', {
         method: 'POST',
         body: '{"title":"Hello"}',
      });
      let bodyReadFirst: boolean | undefined;
      vi.mocked(withRLS).mockImplementation(async (_userId, fn) => {
         bodyReadFirst = mockRequest.bodyUsed;
         return fn(MOCK_RLS_TX);
      });

      await withApiGuard(
         createMockEndpoint({ body: z.object({ title: z.string() }) }),
      )(mockRequest, NO_ROUTE_CONTEXT);

      expect(bodyReadFirst).toBe(true);
      expect(mockHandler).toHaveBeenCalledWith(
         expect.objectContaining({ body: { title: 'Hello' } }),
      );
   });

   it('reads no body for a GET', async () => {
      const mockRequest = createMockHttpRequest();
      await withApiGuard(mockEndpoint)(mockRequest, NO_ROUTE_CONTEXT);

      expect(mockRequest.bodyUsed).toBe(false);
   });

   it('answers 403 for a missing feature before it checks the body (D324)', async () => {
      const response = await withApiGuard(
         createMockEndpoint({ body: z.object({ title: z.string() }) }),
         { feature: 'taxila' },
      )(
         new Request('http://localhost/api/test', {
            method: 'POST',
            body: 'not json',
         }),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(403);
   });

   it('answers with the status and body of an ApiError the endpoint throws, and logs no error', async () => {
      mockHandler.mockRejectedValue(
         new ApiError('stale_content', 409, { contentSeq: 4 }),
      );
      const response = await withApiGuard(mockEndpoint)(
         createMockHttpRequest(),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
         code: 'stale_content',
         contentSeq: 4,
      });
      expect(loggedEvents()).toEqual([
         expect.objectContaining({
            event: 'api.request',
            status: 409,
            code: 'stale_content',
         }),
      ]);
   });

   it('answers the ApiError of a bad route segment with 404', async () => {
      const response = await withApiGuard(
         createMockEndpoint({ params: z.object({ id: z.uuid() }) }),
      )(createMockHttpRequest(), { params: Promise.resolve({ id: 'nope' }) });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it.each([
      [
         'the endpoint',
         () =>
            mockHandler.mockRejectedValue(
               new Error('relation "notes" does not exist'),
            ),
         MOCK_SESSION_CALLER.userId,
      ],
      [
         'resolveApiCaller',
         () =>
            vi.mocked(resolveApiCaller).mockRejectedValue(new Error('no env')),
         null,
      ],
   ])(
      'turns a throw in %s into a generic 500',
      async (_where, makeItThrow, loggedUserId) => {
         makeItThrow();
         const response = await withApiGuard(mockEndpoint)(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(response.status).toBe(500);
         // Exactly the generic body: no message, stack or SQL reaches the client
         expect(await response.json()).toEqual({
            code: 'internal',
         });

         // The details go to the server log instead
         expect(loggedEvents()).toEqual([
            {
               event: 'api.error',
               ...MOCK_REQUEST_FIELDS,
               userId: loggedUserId,
               error: expect.objectContaining({ name: 'Error' }),
            },
            expect.objectContaining({
               event: 'api.request',
               status: 500,
               code: 'internal',
            }),
         ]);
      },
   );

   describe('logging', () => {
      it('logs one api.request with status and latency for an allowed request', async () => {
         await withApiGuard(mockEndpoint)(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()).toEqual([
            {
               event: 'api.request',
               ...MOCK_REQUEST_FIELDS,
               userId: MOCK_SESSION_CALLER.userId,
               status: 200,
               latencyMs: expect.any(Number),
            },
         ]);
      });

      it('logs api.denied with a null userId before the api.request for a 401', async () => {
         vi.mocked(resolveApiCaller).mockResolvedValue(undefined);
         await withApiGuard(mockEndpoint)(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()).toEqual([
            {
               event: 'api.denied',
               ...MOCK_REQUEST_FIELDS,
               userId: null,
               code: 'unauthenticated',
            },
            expect.objectContaining({
               event: 'api.request',
               status: 401,
               code: 'unauthenticated',
               userId: null,
            }),
         ]);
      });

      it('logs the missing scope for a scope denial', async () => {
         vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_KEY_CALLER);
         await withApiGuard(mockEndpoint, { requireScope: 'notes:write' })(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()[0]).toEqual({
            event: 'api.denied',
            ...MOCK_REQUEST_FIELDS,
            userId: MOCK_KEY_CALLER.userId,
            code: 'scope_missing',
            scope: 'notes:write',
         });
      });

      it('logs the missing feature for a feature denial', async () => {
         await withApiGuard(mockEndpoint, { feature: 'taxila' })(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()[0]).toEqual({
            event: 'api.denied',
            ...MOCK_REQUEST_FIELDS,
            userId: MOCK_SESSION_CALLER.userId,
            code: 'feature_disabled',
            feature: 'taxila',
         });
      });

      it('logs the pathname only, and never a cookie, token or query value', async () => {
         const mockRequest = new Request(
            'http://localhost/api/test?email=jane%40example.com&token=query-secret',
            {
               headers: {
                  authorization: 'Bearer header-secret',
                  cookie: 'sb-access-token=cookie-secret',
               },
            },
         );
         await withApiGuard(mockEndpoint)(mockRequest, NO_ROUTE_CONTEXT);

         expect(loggedEvents()[0]).toMatchObject({ path: '/api/test' });
         expect(JSON.stringify(loggedEvents())).not.toMatch(
            /jane|query-secret|header-secret|cookie-secret/,
         );
      });
   });
});
```

### `packages/foundation/core/src/api/index.ts`

Replace the whole file. From #118.

```ts
/**
 * Public API surface: route files import withApiGuard, and packages make their
 * endpoints with defineEndpoint, from @sidekick/core/api. resolveApiCaller and
 * the parse functions stay internal: only the guard and defineEndpoint call them.
 */
export {
   type ApiContext,
   type GuardOptions,
   type RouteContext,
   withApiGuard,
} from './guard';
export type { ApiCaller } from './auth';
export { ApiError, type ApiErrorBody, type ApiErrorDetails } from './api-error';
export {
   idParamsSchema,
   type ValidationFailedBody,
   type ValidationIssue,
   type ValidationMessage,
} from './validation';
export {
   createETag,
   defineEndpoint,
   mapEndpointContext,
   type Endpoint,
   type EndpointDefinition,
   type EndpointInput,
} from './endpoint';
export { createOrReplay, type CreateOrReplayOptions } from './create-or-replay';
```

### `packages/foundation/core/src/api/validation.ts`

Replace the whole file. From #118.

```ts
import { z } from 'zod';

import { API_ERROR_CODE, HTTP_STATUS } from '../http/status';
import { ApiError, type ApiErrorBody } from './api-error';

// Every zod issue's message is a catalog key, never a sentence (D252). Set
// once for the process: it holds keys, not words, so it's the same for every
// request and locale.
z.config({
   customError: (issue) => `common.validation.${issue.code}`,
});

/** A word the client looks up: a catalog key and the values its message needs (D250) */
export interface ValidationMessage {
   /** The catalog key */
   key: string;
   /** Values the message reads, such as `minimum` */
   values?: Record<string, unknown>;
}

/** One problem with a request's input, at its path */
export interface ValidationIssue {
   /** Where in the input the problem is, such as `['title']` */
   path: (string | number)[];
   /** What the problem is, as a key the client looks up */
   message: ValidationMessage;
}

/** The body of a 400 for invalid input: one code, one issue per problem */
export interface ValidationFailedBody extends ApiErrorBody<'validation_failed'> {
   /** Every problem zod found */
   issues: ValidationIssue[];
}

// Issue fields that aren't message values: the key already says the code, and
// `input` would echo what the user sent back to them.
const NON_VALUE_KEYS = new Set(['code', 'path', 'message', 'input']);

function toValidationMessage(issue: z.core.$ZodIssue): ValidationMessage {
   return {
      key: issue.message,
      // strip out known key/value pairs from ZodIssue object to return only real values
      values: Object.fromEntries(
         Object.entries(issue).filter(([key]) => !NON_VALUE_KEYS.has(key)),
      ),
   };
}

function toPath(issue: z.core.$ZodIssue) {
   return issue.path.map((segment) =>
      typeof segment === 'number' ? segment : String(segment),
   );
}

function toValidationIssue(issue: z.core.$ZodIssue): ValidationIssue {
   return { path: toPath(issue), message: toValidationMessage(issue) };
}

/** Input that failed its schema: answers 400 in Sidekick's own shape, never zod's */
class ValidationFailedError extends ApiError<'validation_failed'> {
   constructor(private readonly issues: ValidationIssue[]) {
      super(API_ERROR_CODE.VALIDATION_FAILED, HTTP_STATUS.BAD_REQUEST);
      this.name = 'ValidationFailedError';
   }

   override toBody(): ValidationFailedBody {
      return { code: this.code, issues: this.issues };
   }
}

/** Checks input against a schema: the typed data, or a throw that answers 400 */
function parseInput<Schema extends z.ZodType>(
   schema: Schema,
   input: unknown,
): z.output<Schema> {
   const result = schema.safeParse(input);

   if (!result.success) {
      throw new ValidationFailedError(
         result.error.issues.map(toValidationIssue),
      );
   }

   return result.data;
}

/**
 * Parses a request's JSON body, read as text, against a schema. Throws an
 * ApiError that answers 400 `validation_failed` for a body the schema refuses,
 * and for one that is not JSON or is missing.
 */
export function parseRequestBody<Schema extends z.ZodType>(
   rawBody: string | undefined,
   schema: Schema,
): z.output<Schema> {
   return parseInput(schema, toJson(rawBody));
}

/** The JSON in a body, or `undefined` for a body that is missing or is not JSON */
function toJson(rawBody: string | undefined): unknown {
   try {
      return rawBody === undefined ? undefined : JSON.parse(rawBody);
   } catch {
      return undefined;
   }
}

/**
 * Parses a request's query string against a schema. Every value arrives as a
 * string, so the schema decides what a missing or unknown value means (a
 * default, or a failure). A key repeated in the query keeps its last value.
 * Throws an ApiError that answers 400 `validation_failed`.
 */
export function parseQueryParams<Schema extends z.ZodType>(
   url: URL,
   schema: Schema,
): z.output<Schema> {
   return parseInput(schema, Object.fromEntries(url.searchParams));
}

/**
 * A route's dynamic segments as Next.js sends them: text that nobody checked.
 * parseRouteParams gives them their types.
 */
export type RouteParams = Readonly<
   Record<string, string | string[] | undefined>
>;

/** The dynamic segment of a route such as `/api/synergy/entities/[id]` */
export const idParamsSchema = z.object({ id: z.uuid() });

/**
 * Parses a route's dynamic segments against a schema. A segment that does not
 * match, such as an id that is not a UUID, can't name a row, so it answers like
 * an id that never existed: throws an ApiError that answers 404 `not_found`
 * (D282).
 */
export function parseRouteParams<Schema extends z.ZodType>(
   params: RouteParams,
   schema: Schema,
): z.output<Schema> {
   const result = schema.safeParse(params);

   if (!result.success) {
      throw new ApiError(API_ERROR_CODE.NOT_FOUND, HTTP_STATUS.NOT_FOUND);
   }

   return result.data;
}
```

### `packages/foundation/core/src/api/validation.test.ts`

Replace the whole file. From #118.

```ts
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { ApiError } from './api-error';
import {
   idParamsSchema,
   parseQueryParams,
   parseRequestBody,
   parseRouteParams,
} from './validation';

const schema = z.object({ title: z.string().min(1) });

/** The ApiError that `parse` throws */
function catchApiError(parse: () => unknown): ApiError {
   try {
      parse();
   } catch (error) {
      return error as ApiError;
   }
   throw new Error('expected a throw');
}

describe('parseRequestBody', () => {
   it('returns the parsed data for a valid body', () => {
      expect(parseRequestBody('{"title":"Hello"}', schema)).toEqual({
         title: 'Hello',
      });
   });

   it('throws 400 with one keyed issue per problem', () => {
      const error = catchApiError(() =>
         parseRequestBody('{"title":""}', schema),
      );

      expect(error.status).toBe(400);
      const body = error.toBody() as unknown as {
         issues: { message: { values: object } }[];
      };
      expect(body).toEqual({
         code: 'validation_failed',
         issues: [
            {
               path: ['title'],
               message: {
                  key: 'common.validation.too_small',
                  values: expect.objectContaining({ minimum: 1 }),
               },
            },
         ],
      });
      // Never echoes what the user sent
      expect(body.issues[0]?.message.values).not.toHaveProperty('input');
   });

   it.each([
      ['is not JSON', 'not json'],
      ['is empty', ''],
      ['is missing', undefined],
   ])('throws 400 validation_failed when the body %s', (_, rawBody) => {
      const error = catchApiError(() => parseRequestBody(rawBody, schema));

      expect(error.status).toBe(400);
      expect(error.code).toBe('validation_failed');
   });
});

describe('parseQueryParams', () => {
   const querySchema = z.object({
      direction: z.enum(['out', 'in']).default('out'),
      type: z.string().min(1).optional(),
   });

   function urlOf(query: string): URL {
      return new URL(`http://localhost/api/test${query}`);
   }

   it('returns the parsed data, with defaults for what is left out', () => {
      expect(parseQueryParams(urlOf(''), querySchema)).toEqual({
         direction: 'out',
      });

      expect(
         parseQueryParams(urlOf('?direction=in&type=violates'), querySchema),
      ).toEqual({ direction: 'in', type: 'violates' });
   });

   it('throws 400 with a keyed issue for a value the schema refuses', () => {
      const error = catchApiError(() =>
         parseQueryParams(urlOf('?direction=sideways'), querySchema),
      );

      expect(error.status).toBe(400);
      expect(error.toBody()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['direction'] }],
      });
   });
});

describe('parseRouteParams', () => {
   const id = '0b5c1c0e-6f0e-4c0e-8a3e-4b3c2d1e0f9a';

   it('returns the typed segments', () => {
      expect(parseRouteParams({ id }, idParamsSchema)).toEqual({ id });
   });

   it.each([
      ['an id that is not a UUID', { id: 'not-a-uuid' }],
      ['a missing id', {}],
   ])('throws 404 not_found for %s (D282)', (_, params) => {
      const error = catchApiError(() =>
         parseRouteParams(params, idParamsSchema),
      );

      expect(error.status).toBe(404);
      expect(error.toBody()).toEqual({ code: 'not_found' });
   });
});
```

## The database

`withRLS` opens the transaction, and `RlsOptions` says how ([[D336]]). `policies.ts` came from Synergy, because each feature needs it ([[D332]]).

### `packages/foundation/core/package.json`

Change these lines. From #121.

```diff
@@ -14,6 +14,7 @@
       "./supabase/admin": "./src/supabase/admin.ts",
       "./db": "./src/db/index.ts",
       "./db/columns": "./src/db/columns.ts",
+      "./db/policies": "./src/db/policies.ts",
       "./db/schema": "./src/db/schema/index.ts",
       "./http": "./src/http/status.ts",
       "./features": "./src/features/entitlements.ts"
```

### `packages/foundation/core/src/db/index.ts`

Replace the whole file. From #120.

```ts
/** Safe entry point: every user-data query runs inside withRLS. */
export {
   withRLS,
   withUserLock,
   type RlsTx,
   type TxContext,
   type TxContextWork,
   type RlsOptions,
} from './rls';
export { requireRow } from './rows';
```

### `packages/foundation/core/src/db/policies.ts`

Moved from `packages/platform/synergy/src/db/schema/policies.ts`. Replace the whole file. From #117, #121.

```ts
import { sql, type SQL } from 'drizzle-orm';
import { pgPolicy, type AnyPgColumn, type PgPolicy } from 'drizzle-orm/pg-core';

/**
 * True when the row belongs to the user withRLS set. Compares only user_id,
 * never deleted_at: tombstones stay visible to Synergy's queries, which filter
 * deleted rows themselves (D66).
 */
export function createOwnRowCondition(self: { userId: AnyPgColumn }): SQL {
   // nullif: once a withRLS transaction ends, its pooled connection reads the
   // setting back as '' (not NULL), and ''::uuid would throw.
   return sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`;
}

/** Row-level security for a table with a `user_id`: a user reads and writes only their own rows */
export function createOwnRowsPolicy(
   tableName: string,
   self: { userId: AnyPgColumn },
): PgPolicy {
   return pgPolicy(`${tableName}_own_rows`, {
      for: 'all',
      using: createOwnRowCondition(self),
      withCheck: createOwnRowCondition(self),
   });
}
```

### `packages/foundation/core/src/db/rls.ts`

Replace the whole file. From #118, #120, #121.

```ts
import { sql } from 'drizzle-orm';

import { getUnsafeDb } from './unsafe';

type UnsafeDbTx = Parameters<
   Parameters<ReturnType<typeof getUnsafeDb>['transaction']>[0]
>[0];

/** A database transaction scoped to one user, so RLS policies apply to every query in it */
export interface RlsTx extends UnsafeDbTx {}

/** Work to run inside withRLS's transaction */
export type RlsTxHandler<T> = (tx: RlsTx) => Promise<T>;

/**
 * What carries the RLS transaction to the work that needs it (D335). A package
 * extends it with what its work needs, such as Synergy's SynergyContext.
 */
export interface TxContext {
   /** The caller's RLS transaction */
   tx: RlsTx;
}

/** Work that takes its context first, then its own arguments */
export type TxContextWork<
   Context extends TxContext,
   Args extends unknown[],
   Result,
> = (context: Context, ...args: Args) => Promise<Result>;

/** How withRLS opens its transaction */
export interface RlsOptions {
   /**
    * Only read: every query in fn sees the database at one moment
    * (`REPEATABLE READ`), and a write is a database error (`READ ONLY`, D336).
    * A read-only transaction at this level never fails with a serialization
    * error, so it needs no retry. withApiGuard sets it for `GET` and `HEAD`.
    */
   readOnly?: boolean;
   /** Take the user's lock before fn runs. withApiGuard sets it for every method except `GET` and `HEAD`. */
   lockUser?: boolean;
}

/** Takes the current user's lock, and holds it until the transaction ends */
async function lockCurrentUser(tx: RlsTx): Promise<void> {
   // The key is the user withRLS set, so the lock can't name another user.
   // Without withRLS, current_setting raises an error instead of locking nothing.
   await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(current_setting('app.current_user_id'), 0))`,
   );
}

/**
 * Wraps work so it takes the current user's lock before anything else. The lock
 * is held until the transaction ends, so one user's locked work runs one at a
 * time. The work takes its context first (D335).
 */
export function withUserLock<
   Context extends TxContext,
   Args extends unknown[],
   Result,
>(
   work: TxContextWork<Context, Args, Result>,
): TxContextWork<Context, Args, Result> {
   return async function lockedWork(context, ...args) {
      await lockCurrentUser(context.tx);
      return work(context, ...args);
   };
}

/**
 * Opens a transaction as the given user, so RLS filters every query to that
 * user's rows, and runs fn in it. The only public way into user data.
 */
export async function withRLS<T>(
   userId: string,
   fn: RlsTxHandler<T>,
   options: RlsOptions = {},
): Promise<T> {
   return getUnsafeDb().transaction(
      async (tx) => {
         // is_local = true: the user ends with the transaction, so it can't leak
         // to the next request on the pooled connection
         await tx.execute(
            sql`select set_config('app.current_user_id', ${userId}, true)`,
         );
         // Before fn touches a row, so two of the user's requests can't take
         // locks in opposite orders and deadlock
         if (options.lockUser) {
            await lockCurrentUser(tx);
         }
         return fn(tx);
      },
      options.readOnly
         ? { isolationLevel: 'repeatable read', accessMode: 'read only' }
         : undefined,
   );
}
```

## The migration

Two migrations of Phase 1 and Phase 2 compare ids as text. One custom migration corrects both policies (#121). Let drizzle-kit make the file, its snapshot and its journal entry, because the three move together:

```bash
DATABASE_DIRECT_URL=postgres://x pnpm -C packages/foundation/core db:generate --custom --name=core_policies_compare_uuids
```

Expected: `src/db/migrations/0011_core_policies_compare_uuids.sql`, `meta/0011_snapshot.json`, and one more entry in `meta/_journal.json`. The snapshot's `id` and the entry's `when` are made at random and from the clock, so yours are different from the repo's. The config file wants a `DATABASE_DIRECT_URL`, but a custom migration does not connect, so any value is good.

Then write the SQL into the empty file:

### `packages/foundation/core/src/db/migrations/0011_core_policies_compare_uuids.sql`

New file. From #121.

```sql
-- The first two policies compared ids as text. Postgres cannot use an index on
-- a uuid column for that, so every read scanned the whole table. They now have
-- the condition every other table has (src/db/policies.ts).
-- nullif: once a withRLS transaction ends, its pooled connection reads the
-- setting back as '' (not NULL), and ''::uuid would throw.
ALTER POLICY "users_own_profile" ON public.profiles
  USING (id = nullif(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.current_user_id', true), '')::uuid);
--> statement-breakpoint
ALTER POLICY "users_read_own_entitlements" ON public.user_feature_entitlements
  USING (user_id = nullif(current_setting('app.current_user_id', true), '')::uuid);
```

## Statuses, codes and the log

One list has every error code of core, and `api.request` names the code of an error.

### `packages/foundation/core/src/http/status.ts`

Replace the whole file. From #118, #121.

```ts
// Its own entry point, with no imports: browser code (Synergy's /contracts,
// later the UI) can use it without pulling in server-only modules.

/** The HTTP statuses Sidekick's API answers with, by their standard names */
export const HTTP_STATUS = Object.freeze({
   OK: 200,
   CREATED: 201,
   NOT_MODIFIED: 304,
   BAD_REQUEST: 400,
   UNAUTHORIZED: 401,
   FORBIDDEN: 403,
   NOT_FOUND: 404,
   CONFLICT: 409,
   UNPROCESSABLE_CONTENT: 422,
   INTERNAL_SERVER_ERROR: 500,
});

/** One of the statuses in HTTP_STATUS */
type HttpStatus = (typeof HTTP_STATUS)[keyof typeof HTTP_STATUS];

/** A status an endpoint may answer a success with */
export type HttpSuccessStatus =
   typeof HTTP_STATUS.OK | typeof HTTP_STATUS.CREATED;

/** A status an error may answer with: 400 and above */
export type HttpErrorStatus = Exclude<
   HttpStatus,
   HttpSuccessStatus | typeof HTTP_STATUS.NOT_MODIFIED
>;

/**
 * The error codes core itself answers with, for any endpoint. Keys only
 * (D201): the client looks up the words.
 */
export const API_ERROR_CODE = Object.freeze({
   /** The query or the body does not match its schema: 400 */
   VALIDATION_FAILED: 'validation_failed',
   /** The route's segments do not name a row, or no row has the id: 404 (D282) */
   NOT_FOUND: 'not_found',
   /** A create's id belongs to something else (D272): 409 */
   ID_IN_USE: 'id_in_use',
   /** No signed-in caller: 401 */
   UNAUTHENTICATED: 'unauthenticated',
   /** An API-key caller lacks the scope the route requires: 403 */
   SCOPE_MISSING: 'scope_missing',
   /** The caller does not have the feature the route serves: 403 (D324) */
   FEATURE_DISABLED: 'feature_disabled',
   /** A bug: anything thrown that is not an ApiError. No details reach the client: 500 */
   INTERNAL: 'internal',
});
```

### `packages/foundation/core/src/observability/log.ts`

Change these lines. From #121.

```diff
@@ -2,6 +2,8 @@ import 'server-only';
 
 import { DrizzleQueryError } from 'drizzle-orm';
 
+import type { API_ERROR_CODE } from '../http/status';
+
 /** Fields every API event shares.
  *
  *  Never add headers, cookies, tokens, bodies or emails. */
@@ -19,12 +21,17 @@ export interface ApiRequestEvent extends RequestLogContext {
    event: 'api.request';
    /** The HTTP status sent back */
    status: number;
+   /** The error code sent back, for every error answer: a 409 alone has many reasons */
+   code?: string;
    /** How long the request took, in whole milliseconds */
    latencyMs: number;
 }
 
-/** The guard's 401 and 403 codes: the same value the client receives in `{ error, code }` */
-export type DenyCode = 'UNAUTHENTICATED' | 'SCOPE_MISSING' | 'FEATURE_DISABLED';
+/** The guard's 401 and 403 codes: the same value the client receives in `{ code }` */
+export type DenyCode =
+   | typeof API_ERROR_CODE.UNAUTHENTICATED
+   | typeof API_ERROR_CODE.SCOPE_MISSING
+   | typeof API_ERROR_CODE.FEATURE_DISABLED;
 
 /** Every 401 and 403, with what the caller was missing */
 export interface ApiDeniedEvent extends RequestLogContext {
```

### `packages/foundation/core/src/observability/log.test.ts`

Change these lines. From #121.

```diff
@@ -32,7 +32,7 @@ const MOCK_LOG_EVENT_ARGS: readonly {
       mockEvent: {
          event: 'api.denied',
          ...MOCK_LOG_CONTEXT,
-         code: 'FEATURE_DISABLED',
+         code: 'feature_disabled',
          feature: 'taxila',
       },
       consoleMethod: 'warn',
```

## The integration test of the guard

The guard test uses a real database, so it also proves the lock for each method and the read-only transaction.

### `packages/foundation/core/tests/integration/guard.test.ts`

Replace the whole file. From #118, #121.

```ts
import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';
import {
   afterAll,
   beforeAll,
   beforeEach,
   describe,
   expect,
   it,
   vi,
} from 'vitest';

import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import {
   createMockHttpRequest,
   NO_ROUTE_CONTEXT,
} from '@sidekick/test-utils/http';

import { ApiError } from '../../src/api/api-error';
import { resolveApiCaller } from '../../src/api/auth';
import { defineEndpoint } from '../../src/api/endpoint';
import { withApiGuard } from '../../src/api/guard';
import { requireRow } from '../../src/db/rows';
import { profiles } from '../../src/db/schema/profiles';

// Proves the guard end to end on a database built from our migrations. Only the caller
// is mocked (there is no Supabase Auth here); withRLS, the RLS policies, entitlements,
// commit and rollback all run for real. Runs inside pnpm test:integration.
vi.mock('../../src/api/auth', () => ({ resolveApiCaller: vi.fn() }));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const entitledUserId = randomUUID();
const otherUserId = randomUUID();

function mockSignedInAs(userId: string) {
   vi.mocked(resolveApiCaller).mockResolvedValue({ kind: 'session', userId });
}

function createWriteRequest(): Request {
   return new Request('http://localhost/api/test', { method: 'POST' });
}

// Reads as postgres, which bypasses RLS, so the check doesn't depend on the code under test
async function getProfileEmail(userId: string) {
   const row = requireRow(
      await testAdminDb`SELECT email FROM profiles WHERE id = ${userId}`,
   );
   return row.email;
}

beforeAll(async () => {
   // The 0005 trigger creates each user's profile
   await testAuthDb`INSERT INTO auth.users ${testAuthDb(
      [
         { id: entitledUserId, email: 'entitled@example.com' },
         { id: otherUserId, email: 'other@example.com' },
      ],
      'id',
      'email',
   )}`;

   await testAdminDb`INSERT INTO user_feature_entitlements (user_id, feature_key)
    VALUES (${entitledUserId}, 'core-drive')`;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

beforeEach(() => {
   vi.resetAllMocks();
});

describe('withApiGuard on a real database', () => {
   it('lets an entitled user reach a feature route', async () => {
      mockSignedInAs(entitledUserId);
      const guarded = withApiGuard(
         defineEndpoint({ handle: async () => ({ ok: true }) }),
         { feature: 'core-drive' },
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(200);
   });

   it('responds 403 to a user who is not entitled to the feature', async () => {
      mockSignedInAs(otherUserId);
      const mockHandler = vi.fn(async () => ({ ok: true }));
      const guarded = withApiGuard(defineEndpoint({ handle: mockHandler }), {
         feature: 'core-drive',
      });

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
         code: 'feature_disabled',
      });
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('gives the endpoint a transaction that sees only the caller’s profile', async () => {
      mockSignedInAs(entitledUserId);
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx } }) =>
               tx.select({ id: profiles.id }).from(profiles),
         }),
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(await response.json()).toEqual([{ id: entitledUserId }]);
   });

   it('answers a GET from one moment of the database, whatever commits meanwhile', async () => {
      mockSignedInAs(entitledUserId);
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx } }) => {
               const [before] = await tx.select().from(profiles);
               await testAdminDb`UPDATE profiles SET email = 'meanwhile@example.com' WHERE id = ${entitledUserId}`;
               const [after] = await tx.select().from(profiles);
               return [before?.email, after?.email];
            },
         }),
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      await testAdminDb`UPDATE profiles SET email = 'entitled@example.com' WHERE id = ${entitledUserId}`;
      expect(await response.json()).toEqual([
         'entitled@example.com',
         'entitled@example.com',
      ]);
   });

   it('refuses a write in a GET and changes nothing', async () => {
      mockSignedInAs(entitledUserId);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx, caller } }) => {
               await tx
                  .update(profiles)
                  .set({ email: 'changed@example.com' })
                  .where(eq(profiles.id, caller.userId));
               return { ok: true };
            },
         }),
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(500);
      expect(await getProfileEmail(entitledUserId)).toBe(
         'entitled@example.com',
      );
   });

   it('rolls back the endpoint’s write when it throws', async () => {
      mockSignedInAs(entitledUserId);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx, caller } }) => {
               await tx
                  .update(profiles)
                  .set({ email: 'changed@example.com' })
                  .where(eq(profiles.id, caller.userId));
               throw new Error('failed after the write');
            },
         }),
      );

      const response = await guarded(createWriteRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(500);
      expect(await getProfileEmail(entitledUserId)).toBe(
         'entitled@example.com',
      );
   });

   it('rolls back the endpoint’s write when it throws an ApiError (D268)', async () => {
      mockSignedInAs(otherUserId);
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx, caller } }) => {
               await tx
                  .update(profiles)
                  .set({ email: 'changed@example.com' })
                  .where(eq(profiles.id, caller.userId));
               throw new ApiError('stale_content', 409);
            },
         }),
      );

      const response = await guarded(createWriteRequest(), NO_ROUTE_CONTEXT);
      // The error's status and body reach the client...
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'stale_content' });
      // ...and its write is gone
      expect(await getProfileEmail(otherUserId)).toBe('other@example.com');
   });

   it.each([
      ['GET', 0],
      ['HEAD', 0],
      ['POST', 1],
      ['PUT', 1],
      ['PATCH', 1],
      ['DELETE', 1],
   ])(
      'for a %s, holds %i user lock when the endpoint runs',
      async (method, expected) => {
         mockSignedInAs(entitledUserId);
         let held: number | undefined;
         const guarded = withApiGuard(
            defineEndpoint({
               handle: async ({ context: { tx } }) => {
                  const row = requireRow(
                     await tx.execute<{ held: number }>(
                        sql`select count(*)::int as held from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`,
                     ),
                  );
                  held = row.held;
               },
            }),
         );

         const response = await guarded(
            new Request('http://localhost/api/test', { method }),
            NO_ROUTE_CONTEXT,
         );
         expect(response.status).toBe(200);
         expect(held).toBe(expected);
      },
   );
});
```

## Verify

```bash
pnpm turbo typecheck test --filter=@sidekick/core --force --output-logs=full
```

Expected: no type error, and **83** unit tests pass. The other packages do not compile yet, because they still use the old handlers. Continue with [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/06-code-synergy-entities-and-tags|part 3]].
