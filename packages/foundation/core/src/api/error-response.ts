import type { HttpStatus } from '../http/status';

/** The body of every API error response: a stable code, never words (D201) */
export interface ApiErrorBody<Code extends string = string> {
   /** Which error happened; the client looks up the words */
   code: Code;
}

/** Builds an error response whose whole body is the error's code */
export function createErrorResponse(
   code: string,
   status: HttpStatus,
): Response {
   const body: ApiErrorBody = { code };
   return Response.json(body, { status });
}
