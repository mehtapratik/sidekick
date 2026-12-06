import 'server-only';

import { withRLS, type RlsTx } from '../db/rls';
import { getEnabledFeatures } from '../features/entitlements';
import { HTTP_STATUS } from '../http/status';
import {
   logEvent,
   toLoggedError,
   type ApiDeniedEvent,
} from '../observability/log';
import { resolveApiCaller, type ApiCaller } from './auth';

/** Extra checks withApiGuard runs before the handler */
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

/**
 * Next.js's second route-handler argument. A route with dynamic segments gets
 * them as a promise; a route with none gets no `params` at all.
 */
export interface RouteContext<Params> {
   params?: Promise<Params>;
}

/** What withApiGuard hands a route handler */
export interface ApiHandlerArgs<Params> {
   /** The RLS transaction opened for the caller */
   tx: RlsTx;
   /** Who is calling */
   caller: ApiCaller;
   /** The incoming request */
   req: Request;
   /** The route's dynamic segments, already awaited, such as `{ id }` */
   params: Params;
   /** Reads the caller's enabled feature keys; the query runs at most once per request */
   readEnabledFeatures: () => Promise<string[]>;
}

/** A route handler that runs inside withApiGuard */
export type ApiHandler<Params = NoRouteParams> = (
   args: ApiHandlerArgs<Params>,
) => Promise<Response>;

/** The error-shape table from contracts.md: one place maps a code to its status and message */
const GUARD_ERRORS = {
   UNAUTHENTICATED: { status: HTTP_STATUS.UNAUTHORIZED, error: 'Unauthorized' },
   SCOPE_MISSING: { status: HTTP_STATUS.FORBIDDEN, error: 'Forbidden' },
   FEATURE_DISABLED: {
      status: HTTP_STATUS.FORBIDDEN,
      error: 'Feature disabled',
   },
   INTERNAL: {
      status: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      error: 'Internal error',
   },
} as const;

type GuardErrorCode = keyof typeof GUARD_ERRORS;

function guardError(code: GuardErrorCode): Response {
   const { status, error } = GUARD_ERRORS[code];

   return Response.json({ error, code }, { status });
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
 * Carries a handler's error response out of withRLS's transaction. Throwing it
 * rolls the transaction back; the guard then returns the response (D268).
 */
class ErrorResponseRollback extends Error {
   constructor(readonly response: Response) {
      super('Rolled back for an error response');
      this.name = 'ErrorResponseRollback';
   }
}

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
 * The auth, scope and feature checks, then the handler. Decides and never logs:
 * withApiGuard logs what it returns, and what it throws.
 */
async function authorizeAndHandle<Params>(
   caller: ApiCaller | undefined,
   handler: ApiHandler<Params>,
   opts: GuardOptions,
   req: Request,
   ctx: RouteContext<Params>,
): Promise<Response | GuardDenial> {
   // No caller: nobody signed in, or an API key we can't look up yet (Phase 9)
   if (!caller) {
      return { code: 'UNAUTHENTICATED' };
   }

   // Needs no database, so it runs before a transaction (and a pooled connection) is taken
   if (isMissingScope(caller, opts.requireScope)) {
      return { code: 'SCOPE_MISSING', scope: opts.requireScope };
   }

   // Awaited before the transaction, so no pooled connection waits on it.
   // Next.js sends no params only to a route with no dynamic segments, whose
   // handler takes NoRouteParams, and `{}` is that value.
   const params = ((await ctx.params) ?? {}) as Params;

   try {
      return await withRLS(
         caller.userId,
         async (tx) => {
            const readEnabledFeatures = createEnabledFeaturesReader(tx);

            if (
               opts.feature &&
               !(await readEnabledFeatures()).includes(opts.feature)
            ) {
               return { code: 'FEATURE_DISABLED', feature: opts.feature };
            }

            const response = await handler({
               tx,
               caller,
               req,
               params,
               readEnabledFeatures,
            });

            // An error response undoes everything the handler wrote (D268),
            // whatever order it wrote in
            if (response.status >= HTTP_STATUS.BAD_REQUEST) {
               throw new ErrorResponseRollback(response);
            }

            return response;
         },
         {
            lockUser: opts.lockUser,
         },
      );
   } catch (error) {
      if (error instanceof ErrorResponseRollback) {
         return error.response;
      }
      throw error;
   }
}

/**
 * Wraps a route handler with authentication, scope and feature checks, and runs it
 * inside one RLS transaction for the caller. Every App Router route handler must use it.
 * @param handler Runs only for an authenticated, permitted caller
 * @param opts Feature the caller must be entitled to, scope a key caller must hold, and whether to take the user's lock
 * @returns A Next.js route handler
 * @description
 * - It runs from cheapest to most expensive
 * - A request stops at the first failure
 * - It is the one place that logs: api.denied, api.error, then api.request for every request
 */
export function withApiGuard<Params = NoRouteParams>(
   handler: ApiHandler<Params>,
   opts: GuardOptions = {},
): (req: Request, ctx: RouteContext<Params>) => Promise<Response> {
   return async function apiGuard(req, ctx) {
      const startedAt = performance.now();
      const request = { method: req.method, path: new URL(req.url).pathname };
      // Known once the caller resolves, and still needed if a later step throws
      let userId: string | null = null;
      let response: Response;

      try {
         const caller = await resolveApiCaller(req);
         userId = caller?.userId ?? null;

         // `await`, not a bare promise: the try/catch only catches a rejection it awaits
         const outcome = await authorizeAndHandle(
            caller,
            handler,
            opts,
            req,
            ctx,
         );

         if (outcome instanceof Response) {
            response = outcome;
         } else {
            // Turned away: log why, then send the matching { error, code } body
            logEvent({ event: 'api.denied', ...request, userId, ...outcome });
            response = guardError(outcome.code);
         }
      } catch (error) {
         // withRLS has already rolled the transaction back
         logEvent({
            event: 'api.error',
            ...request,
            userId,
            error: toLoggedError(error),
         });
         response = guardError('INTERNAL');
      }

      logEvent({
         event: 'api.request',
         ...request,
         userId,
         status: response.status,
         latencyMs: Math.round(performance.now() - startedAt),
      });
      return response;
   };
}
