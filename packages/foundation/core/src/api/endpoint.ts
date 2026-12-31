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
