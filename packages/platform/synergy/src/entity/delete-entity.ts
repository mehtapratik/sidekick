import { randomUUID } from 'node:crypto';

import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { getEntity } from '../entities/repository/entities';
import { recordEvent, recordEvents } from '../outbox/repository/outbox';
import { relationships } from '../relationship/db-schema/relationships';
import { toRelationshipEnds } from '../relationships/repository/relationship-row';
import { countReferencers } from '../relationships/repository/relationships';
import { createTombstone } from '../relationships/repository/remove-relationships';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import { toActorColumns, type Actor } from '../shared/repository/actor';
import { SynergyError } from '../shared/repository/errors';
import { entityIndex } from './db-schema/entity-index';

/** What deleteEntity needs to delete an entity */
export interface DeleteEntityPayload {
   /** The id of the entity */
   id: string;
   /** The key of the provider that deletes it, such as `sandbox-notes` */
   provider: string;
   /** The provider's key for the entity's type, such as `note` */
   type: string;
   /** Who is deleting it */
   actor: Actor;
}

/**
 * Deletes an entity: it becomes a tombstone, and its live outgoing
 * relationships go with it (removeOutgoingRelationships). The provider calls it
 * in the transaction that soft-deletes its own row. Under the user lock:
 *
 * 1. The entity must be this provider's and of this type, so a notes route
 *    can't delete a task.
 * 2. An entity that is already deleted stays as it is and records nothing (D309).
 * 3. A live reference to it refuses the delete. Associations never do; they
 *    stay live and show the entity's name as `deleted`.
 *
 * Its status does not change. Throws SynergyError `not_found`, or
 * `delete_blocked` with `referencedBy`.
 */
export const deleteEntity = withUserLock(async function deleteEntity(
   tx: RlsTx,
   payload: DeleteEntityPayload,
): Promise<void> {
   const { id, provider, type, actor } = payload;

   const entity = await getEntity(tx, id, { includeDeleted: true });
   if (entity?.provider !== provider || entity.type !== type) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const alreadyDeleted = entity.deletedAt !== null;
   if (alreadyDeleted) {
      return;
   }

   const referencedBy = await countReferencers(tx, id);
   if (referencedBy > 0) {
      throw new SynergyError(SYNERGY_ERROR_CODE.DELETE_BLOCKED, {
         referencedBy,
      });
   }

   await tx
      .update(entityIndex)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(eq(entityIndex.id, id));

   await recordEvent(tx, {
      kind: 'entity.deleted',
      subjectId: id,
      actor,
      payload: { provider, type },
   });

   await removeOutgoingRelationships(tx, { entityId: id, actor });
});

/** What removeOutgoingRelationships needs */
interface RemoveOutgoingRelationshipsPayload {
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
const removeOutgoingRelationships = withUserLock(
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
