import { and, countDistinct, eq, isNull, sql, type SQL } from 'drizzle-orm';

import { requireRow, type RlsTx } from '@sidekick/core/db';

import { relationshipTypes } from '../relationship/db-schema/relationship-types';
import { relationships } from '../relationship/db-schema/relationships';

/**
 * How many entities hold a live reference to an entity: the entities that
 * superseding it would mark `urgent` (lesson 7), and that block its delete.
 * Associations are left out, and an entity with several references to it
 * counts once.
 */
export async function countReferencers(
   tx: RlsTx,
   entityId: string,
): Promise<number> {
   const { referencers } = requireRow(
      await tx
         .select({ referencers: countDistinct(relationships.fromId) })
         .from(relationships)
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.toId, entityId),
               isNull(relationships.deletedAt),
               eq(relationshipTypes.kind, 'reference'),
            ),
         ),
   );

   return referencers;
}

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
