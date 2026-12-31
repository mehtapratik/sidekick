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
