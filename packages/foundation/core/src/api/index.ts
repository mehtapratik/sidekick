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
