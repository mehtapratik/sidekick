import { randomUUID } from 'node:crypto';

import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { getEntity } from '../commons/entities';
import { SynergyError } from '../commons/errors';
import { recordEvent, recordEvents } from '../commons/outbox';
import { toRelationshipEnds } from '../commons/relationship-row';
import { countReferencers, createTombstone } from '../commons/relationships';
import { relationships } from '../relationship/db-schema/relationships';
import { entityIndex } from './db-schema/entity-index';

/** What deleteEntity needs to delete an entity */
export interface DeleteEntityPayload {
   /** The id of the entity */
   id: string;
   /** The key of the provider that deletes it, such as `sandbox-notes` */
   provider: string;
   /** The provider's key for the entity's type, such as `note` */
   type: string;
}

/**
 * Deletes an entity: it becomes a tombstone, and its live outgoing
 * relationships go with it (removeOutgoingRelationships). A feature calls it
 * from its delete endpoint, with the endpoint's context, in the transaction
 * that soft-deletes its own row:
 *
 * ```ts
 * await deleteEntity(context, { id, provider: NOTES, type: 'note' });
 * ```
 *
 * The context gives the transaction and the actor that the rows name as the
 * writer (D335). Under the user lock:
 *
 * 1. The entity must be this provider's and of this type, so a notes route
 *    can't delete a task.
 * 2. An entity that is already deleted stays as it is and records nothing (D309).
 * 3. A live reference to it refuses the delete. Associations never do; they
 *    stay live and show the entity's name as `deleted`.
 *
 * Its status does not change. Throws SynergyError `not_found`, or
 * `delete_blocked` with `referencedBy`.
 * @param context The endpoint's SynergyContext
 * @param payload The entity's id, and the provider and type that own it
 */
export const deleteEntity = withUserLock(async function deleteEntity(
   context: SynergyContext,
   payload: DeleteEntityPayload,
): Promise<void> {
   const { tx, actor } = context;
   const { id, provider, type } = payload;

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

   await recordEvent(context, {
      kind: 'entity.deleted',
      subjectId: id,
      payload: { provider, type },
   });

   await removeOutgoingRelationships(context, id);
});

/**
 * Tombstones every live relationship from a deleted entity in one batch. A
 * list and its members share the source, so one UPDATE covers them all.
 * `attached` and `mentioned` stay as they were, because the content did not
 * change. The entity's status stays too, so this does not finish each removal
 * with completeRelationshipRemoval: a deleted entity never becomes active again.
 */
const removeOutgoingRelationships = withUserLock(
   async function removeOutgoingRelationships(
      context: SynergyContext,
      entityId: string,
   ): Promise<void> {
      const { tx, actor } = context;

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
         context,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );
   },
);
