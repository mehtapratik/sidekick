import { randomUUID } from 'node:crypto';

import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { entityIndex } from '../../entities/db/entity-index';
import { markEntityActive } from '../../entities/repository/entities';
import { recordEvent, recordEvents } from '../../outbox/repository/outbox';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from '../contracts/relationship-type';
import { relationships } from '../db/relationships';
import {
   toRelationshipEnds,
   toRelationshipRow,
   type ListRelationshipRow,
   type RelationshipRow,
} from './relationship-row';
import { getRelationship } from './relationships';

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

/** What removeUnheldRelationships needs */
export interface RemoveUnheldRelationshipsPayload {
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
export interface RemoveAnchoredAssociationsPayload {
   /** The live associations whose anchor the target's save dropped */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
}

/** The system removes these: the target's author changed words, and deleted no link */
const ANCHOR_REMOVED_ACTOR: Actor = { kind: 'system' };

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

/** What removeOutgoingRelationships needs */
export interface RemoveOutgoingRelationshipsPayload {
   /** The deleted entity */
   entityId: string;
   /** Who deleted the entity */
   actor: Actor;
}

/**
 * Tombstones every live relationship from a deleted entity in one batch. A
 * list and its members share the source, so one UPDATE covers them all.
 * `attached` and `mentioned` stay as they were, because the content did not
 * change. The entity's status stays too, so this does not finish each removal
 * with completeRelationshipRemoval: a deleted entity never becomes active again.
 */
export const removeOutgoingRelationships = withUserLock(
   async function removeOutgoingRelationships(
      tx: RlsTx,
      payload: RemoveOutgoingRelationshipsPayload,
   ): Promise<void> {
      const { entityId, actor } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            ...createTombstone(randomUUID()),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: 'entity_deleted',
         })
         .where(
            and(
               eq(relationships.fromId, entityId),
               isNull(relationships.deletedAt),
            ),
         )
         .returning();

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );
   },
);

/** What deleteRelationship needs to delete a relationship */
export interface DeleteRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** Who is deleting the relationship */
   actor: Actor;
}

/**
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as they were,
 * so a later restore (backlog B36) can bring it back as it was. A list takes its live members with it, under
 * the same deletion batch (deleteListMembers). Removing needs no entitlement, so neither
 * end is checked. The last live `superseded-by` from an entity marks that entity active
 * again. A relationship that is already a tombstone stays as it is and records
 * nothing (D272).
 *
 * Throws SynergyError `not_found` for a relationship that is missing or someone else's.
 */
export const deleteRelationship = withUserLock(
   async function deleteRelationship(
      tx: RlsTx,
      payload: DeleteRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, actor } = payload;

      const current = await getRelationship(tx, relationshipId);
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      const alreadyDeleted = current.deletedAt !== null;
      if (alreadyDeleted) {
         return current;
      }

      const deletedRow = requireRow(
         await tx
            .update(relationships)
            .set({
               ...createTombstone(randomUUID()),
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );
      const deleted = toRelationshipRow(deletedRow);

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.deleted',
         actor,
         payload: toRelationshipEnds(deleted),
      });

      await completeRelationshipRemoval(tx, { removed: deleted, actor });

      return deleted;
   },
);
