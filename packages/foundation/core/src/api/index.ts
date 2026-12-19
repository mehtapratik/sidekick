/**
 * Public API surface: route handlers import withApiGuard from @sidekick/core/api.
 * resolveApiCaller stays internal; only the guard calls it.
 */
export {
   type ApiHandler,
   type ApiHandlerArgs,
   type GuardOptions,
   type NoRouteParams,
   type RouteContext,
   withApiGuard,
} from './guard';
export type { ApiCaller } from './auth';
export {
   createErrorResponse,
   type ApiErrorBody,
   type ApiErrorDetails,
} from './error-response';
export {
   parseRequestBody,
   parseQueryParams,
   type ValidBody,
   type InvalidBody,
   type ParsedBody,
   type ValidationFailedBody,
   type ValidationIssue,
   type ValidationMessage,
} from './validation';
export {
   createOrReplay,
   type CreateOrReplayOptions,
   type CreateOrReplayResult,
} from './create-or-replay';
