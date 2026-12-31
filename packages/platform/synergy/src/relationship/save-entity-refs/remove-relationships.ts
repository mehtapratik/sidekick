import { and, inArray, isNull, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { entityIndex } from '../../entity/db-schema/entity-index';
import { recordEvents } from '../../outbox/repository/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
} from '../../relationships/repository/relationship-row';
import { createTombstone } from '../../relationships/repository/remove-relationships';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import { completeRelationshipRemoval } from '../commons/relationship-removal';
import { relationships } from '../db-schema/relationships';

/** What removeUnheldRelationships needs */
interface RemoveUnheldRelationshipsPayload {
   /** The live relationships a save left with neither `attached` nor `mentioned` */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
   /** Who saved */
   actor: Actor;
}

/**
 * Tombstones the relationships a save of their source left unheld: the content
 * no longer mentions them and nothing attaches them. One statement writes the
 * flag and the tombstone together, because `relationships_live_check` refuses a
 * live row with neither holder. They share the save's deletion batch (decision
 * 8), a list's members join it, and each removal finishes like a DELETE's.
 */
export const removeUnheldRelationships = withUserLock(
   async function removeUnheldRelationships(
      tx: RlsTx,
      payload: RemoveUnheldRelationshipsPayload,
   ): Promise<void> {
      const { relationshipIds, deletionBatchId, actor } = payload;

      const removedRows = await tx
         .update(relationships)
         .set({
            mentioned: false,
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();
      const removed = removedRows.map(toRelationshipRow);

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(tx, {
            removed: relationship,
            actor,
         });
      }
   },
);

/** What removeAnchoredAssociations needs */
interface RemoveAnchoredAssociationsPayload {
   /** The live associations whose anchor the target's save dropped */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
}

/**
 * Tombstones the associations whose anchored words a save of their target
 * dropped (D302). `attached` and `mentioned` stay as they were, because the
 * source did not change. Each source's `updated_at` moves, and nothing else of
 * the source, so that its readers see that a link is gone.
 */
export const removeAnchoredAssociations = withUserLock(
   async function removeAnchoredAssociations(
      tx: RlsTx,
      payload: RemoveAnchoredAssociationsPayload,
   ): Promise<void> {
      const { relationshipIds, deletionBatchId } = payload;

      const removedRows = await tx
         .update(relationships)
         .set({
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(ANCHOR_REMOVED_ACTOR),
            reason: 'anchor_removed',
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();
      const removed = removedRows.map(toRelationshipRow);

      await tx
         .update(entityIndex)
         .set({ updatedAt: sql`now()` })
         .where(
            and(
               inArray(
                  entityIndex.id,
                  removed.map(({ fromId }) => fromId),
               ),
               isNull(entityIndex.deletedAt),
            ),
         );

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor: ANCHOR_REMOVED_ACTOR,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(tx, {
            removed: relationship,
            actor: ANCHOR_REMOVED_ACTOR,
         });
      }
   },
);

/** The system removes these: the target's author changed words, and deleted no link */
const ANCHOR_REMOVED_ACTOR: Actor = { kind: 'system' };
