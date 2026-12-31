import { sql, type SQL } from 'drizzle-orm';

/**
 * The columns that turn a live relationship into a tombstone: when it was deleted,
 * and the batch it belongs to (a restore brings back one whole batch).
 */
export function createTombstone(deletionBatchId: string): {
   deletedAt: SQL;
   deletionBatchId: string;
} {
   return {
      deletedAt: sql`now()`,
      deletionBatchId,
   };
}
