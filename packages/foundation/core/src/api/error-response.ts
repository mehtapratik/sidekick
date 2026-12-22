import type { HttpStatus } from '../http/status';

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
 * Builds an error response: the error's code, with any details beside it. The
 * code is written last, so a detail can never replace it.
 */
export function createErrorResponse(
   code: string,
   status: HttpStatus,
   details?: ApiErrorDetails,
): Response {
   const body: ApiErrorBody = { ...details, code };
   return Response.json(body, { status });
}
