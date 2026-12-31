import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { recordEvents } from '../../commons/outbox';
import {
   toRelationshipEnds,
   type ListRelationshipRow,
   type RelationshipRow,
} from '../../commons/relationship-row';
import { relationships } from '../db-schema/relationships';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './contracts/relationship-type';
import { markEntityActive } from './entities';

/**
 * True when nothing holds the relationship any more: no field or panel attaches
 * it, and its source's content does not mention it. Such a row must become a
 * tombstone (`relationships_live_check`). Every write that can drop a holder
 * (a PATCH, a save) checks the row's state after the write with this one rule.
 */
export function isRelationshipUnheld(
   next: Pick<RelationshipRow, 'attached' | 'mentioned'>,
): boolean {
   return !next.attached && !next.mentioned;
}

/**
 * Tombstones the live members of a deleted list, under the list's own deletion
 * batch (a restore brings back one whole batch), and records one
 * `relationship.deleted` for each. A list with no live members writes nothing.
 * It takes the user lock like every write; the caller holds it already, so
 * taking it again waits for nothing.
 */
const deleteListMembers = withUserLock(async function deleteListMembers(
   context: SynergyContext,
   list: ListRelationshipRow,
): Promise<void> {
   const { tx, actor } = context;
   const deletedMembers = await tx
      .update(relationships)
      .set({
         deletedAt: list.deletedAt,
         deletionBatchId: list.deletionBatchId,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(relationships.parentId, list.id),
            isNull(relationships.deletedAt),
         ),
      )
      .returning();

   await recordEvents(
      context,
      deletedMembers.map((member) => ({
         subjectId: member.id,
         kind: 'relationship.deleted',
         payload: toRelationshipEnds(member),
      })),
   );
});

/**
 * Runs after a relationship becomes a tombstone. When it was its source's last
 * live `superseded-by`, marks the source active again (decision 8); anything
 * else changes nothing.
 */
async function markSourceActiveIfLastSupersedeRemoved(
   context: SynergyContext,
   removed: RelationshipRow,
): Promise<void> {
   if (removed.type !== SUPERSEDED_BY_RELATIONSHIP_TYPE) {
      return;
   }

   const [liveSupersede] = await context.tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, removed.fromId),
            eq(relationships.type, SUPERSEDED_BY_RELATIONSHIP_TYPE),
            isNull(relationships.deletedAt),
         ),
      )
      .limit(1);

   if (!liveSupersede) {
      await markEntityActive(context, removed.fromId);
   }
}

/**
 * Finishes every removal the same way, whichever write made the tombstone
 * (a DELETE, a PATCH that detaches, a save that drops the last mark):
 *
 * 1. A list takes its live members with it, in its deletion batch.
 * 2. The source's last live `superseded-by` gone marks the source active again.
 *
 * It takes the user lock like every write; the caller holds it already.
 */
export const completeRelationshipRemoval = withUserLock(
   async function completeRelationshipRemoval(
      context: SynergyContext,
      removed: RelationshipRow,
   ): Promise<void> {
      if (removed.role === 'list') {
         await deleteListMembers(context, removed);
      }

      await markSourceActiveIfLastSupersedeRemoved(context, removed);
   },
);
