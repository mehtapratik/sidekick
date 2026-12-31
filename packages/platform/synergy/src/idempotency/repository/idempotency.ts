import { eq } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { currentUserId } from '../../shared/repository/actor';
import { idempotencyKeys } from '../db/idempotency-keys';

export interface StoredResponse {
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
