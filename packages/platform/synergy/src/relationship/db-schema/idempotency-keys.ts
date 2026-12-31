import {
   integer,
   jsonb,
   pgTable,
   primaryKey,
   text,
   uuid,
} from 'drizzle-orm/pg-core';

import { toUtcTimestamp } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { createOwnRowsPolicy } from '../../commons/db-schema/policies';

/**
 * One row per create that came with an Idempotency-Key: what the client sent
 * (as a hash) and what we answered, so a retry gets the same answer instead of
 * a second create. Only successful responses are stored; an error response
 * rolls its transaction back (D268), and a retry should run again.
 *
 * Delete model: hard delete. Non-syncable: no device reads it, and a pruning
 * job will delete old keys (it arrives with the first pruning job).
 */
export const idempotencyKeys = pgTable(
   'idempotency_keys',
   {
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      // The client's Idempotency-Key header, scoped to the user.
      key: text('key').notNull(),
      // SHA-256 of the parsed request body: the same key with another body is
      // a mistake, not a retry.
      requestHash: text('request_hash').notNull(),
      responseStatus: integer('response_status').notNull(),
      responseBody: jsonb('response_body').notNull(),
      createdAt: toUtcTimestamp('created_at').notNull().defaultNow(),
   },
   (self) => [
      primaryKey({ columns: [self.userId, self.key] }),
      createOwnRowsPolicy('idempotency_keys', self),
   ],
);
