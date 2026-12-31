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
