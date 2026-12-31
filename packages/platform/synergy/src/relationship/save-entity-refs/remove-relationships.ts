import { and, inArray, isNull, sql } from 'drizzle-orm';

import { withUserLock } from '@sidekick/core/db';

import { toActorColumns, type Actor } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { recordEvents } from '../../commons/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
} from '../../commons/relationship-row';
import { createTombstone } from '../../commons/relationships';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { completeRelationshipRemoval } from '../commons/relationship-removal';
import { relationships } from '../db-schema/relationships';

/** The system removes these: the target's author changed words, and deleted no link */
const ANCHOR_REMOVED_ACTOR: Actor = { kind: 'system' };

/** What removeUnheldRelationships needs */
interface RemoveUnheldRelationshipsPayload {
   /** The live relationships a save left with neither `attached` nor `mentioned` */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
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
      context: SynergyContext,
      payload: RemoveUnheldRelationshipsPayload,
   ): Promise<void> {
      const { tx, actor } = context;
      const { relationshipIds, deletionBatchId } = payload;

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
         context,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(context, relationship);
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
 * the source, so that its readers see that a link is gone. The system is the
 * writer, not the caller.
 */
export const removeAnchoredAssociations = withUserLock(
   async function removeAnchoredAssociations(
      context: SynergyContext,
      payload: RemoveAnchoredAssociationsPayload,
   ): Promise<void> {
      const { tx } = context;
      const systemContext = { ...context, actor: ANCHOR_REMOVED_ACTOR };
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
         systemContext,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(systemContext, relationship);
      }
   },
);
