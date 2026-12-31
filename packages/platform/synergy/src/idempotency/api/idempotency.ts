import { createHash } from 'node:crypto';

import { createErrorResponse } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';

/** The header a client sends to make a create safe to retry */
const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Longest key we store: a UUID is 36 characters, so this is generous */
const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

export interface IdempotencyKeyResultOK {
   ok: true;
   /** The client's key, or undefined when the request has none */
   key: string | undefined;
}

export interface IdempotencyKeyResultNotOK {
   ok: false;
   /** The 400 to send back */
   response: Response;
}

/** The outcome of reading a request's Idempotency-Key header */
export type IdempotencyKeyResult =
   IdempotencyKeyResultOK | IdempotencyKeyResultNotOK;

/**
 * Reads the optional Idempotency-Key header. A request with no header has no
 * key and is not stored; an empty or oversized one is refused.
 */
export function readIdempotencyKey(req: Request): IdempotencyKeyResult {
   const key = req.headers.get(IDEMPOTENCY_KEY_HEADER);
   if (key === null) {
      return { ok: true, key: undefined };
   }

   if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      return {
         ok: false,
         response: createErrorResponse(
            SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY,
            HTTP_STATUS.BAD_REQUEST,
         ),
      };
   }

   return { ok: true, key };
}

/**
 * The hash a stored key is compared with: SHA-256 of the parsed request, so
 * whitespace and key order in the client's JSON don't change it.
 */
export function hashRequest(data: unknown): string {
   return createHash('sha256').update(JSON.stringify(data)).digest('base64url');
}
