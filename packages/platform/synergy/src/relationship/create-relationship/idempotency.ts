import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { currentUserId } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { SynergyError } from '../../commons/errors';
import { idempotencyKeys } from '../db-schema/idempotency-keys';

/** The header a client sends to make a create safe to retry */
const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Longest key we store: a UUID is 36 characters, so this is generous */
const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/**
 * Reads the optional Idempotency-Key header: the client's key, or `undefined`
 * when the request has none and is not stored. Throws SynergyError
 * `invalid_idempotency_key` (400) for an empty or oversized key.
 */
export function readIdempotencyKey(headers: Headers): string | undefined {
   const key = headers.get(IDEMPOTENCY_KEY_HEADER);
   if (key === null) {
      return undefined;
   }

   if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      throw new SynergyError(SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY);
   }

   return key;
}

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
      { tx }: SynergyContext,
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
