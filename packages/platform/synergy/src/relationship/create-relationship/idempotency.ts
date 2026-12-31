import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { createErrorResponse } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import { currentUserId } from '../../shared/repository/actor';
import { idempotencyKeys } from '../db-schema/idempotency-keys';

interface IdempotencyKeyResultOK {
   ok: true;
   /** The client's key, or undefined when the request has none */
   key: string | undefined;
}

interface IdempotencyKeyResultNotOK {
   ok: false;
   /** The 400 to send back */
   response: Response;
}

/** The outcome of reading a request's Idempotency-Key header */
type IdempotencyKeyResult = IdempotencyKeyResultOK | IdempotencyKeyResultNotOK;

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

/** The header a client sends to make a create safe to retry */
const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Longest key we store: a UUID is 36 characters, so this is generous */
const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/**
 * The hash a stored key is compared with: SHA-256 of the parsed request, so
 * whitespace and key order in the client's JSON don't change it.
 */
export function hashRequest(data: unknown): string {
   return createHash('sha256').update(JSON.stringify(data)).digest('base64url');
}

interface StoredResponse {
   /** Hash of the request body that came with the key */
   requestHash: string;
   status: number;
   body: unknown;
}

/**
 * The response stored for this user's key, or undefined when the key is new.
 * RLS already limits the read to the caller's rows; the user_id in the
 * primary key is why two users can use the same key.
 */
export async function findStoredResponse(
   tx: RlsTx,
   key: string,
): Promise<StoredResponse | undefined> {
   const [result] = await tx
      .select({
         requestHash: idempotencyKeys.requestHash,
         status: idempotencyKeys.responseStatus,
         body: idempotencyKeys.responseBody,
      })
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, key))
      .limit(1);

   return result;
}

/**
 * Stores the response for this user's key, in the same transaction as the
 * create it answers: the relationship and its key commit or roll back together.
 */
export const saveStoredResponse = withUserLock(
   async function saveStoredResponse(
      tx,
      key: string,
      response: StoredResponse,
   ): Promise<void> {
      await tx.insert(idempotencyKeys).values({
         userId: currentUserId,
         key,
         requestHash: response.requestHash,
         responseStatus: response.status,
         responseBody: response.body,
      });
   },
);
