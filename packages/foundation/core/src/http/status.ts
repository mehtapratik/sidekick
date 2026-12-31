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
