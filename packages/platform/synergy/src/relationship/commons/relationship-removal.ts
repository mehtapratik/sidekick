import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { recordEvents } from '../../outbox/repository/outbox';
import {
   toRelationshipEnds,
   type ListRelationshipRow,
   type RelationshipRow,
} from '../../relationships/repository/relationship-row';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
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

/** What deleteListMembers needs to delete the members of a deleted list */
interface DeleteListMembersPayload {
   /** The list, already a tombstone */
   list: ListRelationshipRow;
   /** Who deleted the list */
   actor: Actor;
}

/**
 * Tombstones the live members of a deleted list, under the list's own deletion
 * batch (a restore brings back one whole batch), and records one
 * `relationship.deleted` for each. A list with no live members writes nothing.
 * It takes the user lock like every write; the caller holds it already, so
 * taking it again waits for nothing.
 */
const deleteListMembers = withUserLock(async function deleteListMembers(
   tx: RlsTx,
   payload: DeleteListMembersPayload,
): Promise<void> {
   const { list, actor } = payload;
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
      tx,
      deletedMembers.map((member) => ({
         subjectId: member.id,
         actor,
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
   tx: RlsTx,
   removed: RelationshipRow,
   actor: Actor,
): Promise<void> {
   if (removed.type !== SUPERSEDED_BY_RELATIONSHIP_TYPE) {
      return;
   }

   const [liveSupersede] = await tx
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
      await markEntityActive(tx, { id: removed.fromId, actor });
   }
}

/** What completeRelationshipRemoval needs to finish one removal */
interface CompleteRelationshipRemovalPayload {
   /** The relationship, already a tombstone */
   removed: RelationshipRow;
   /** Who removed it */
   actor: Actor;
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
      tx: RlsTx,
      payload: CompleteRelationshipRemovalPayload,
   ): Promise<void> {
      const { removed, actor } = payload;

      if (removed.role === 'list') {
         await deleteListMembers(tx, { list: removed, actor });
      }

      await markSourceActiveIfLastSupersedeRemoved(tx, removed, actor);
   },
);
