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
