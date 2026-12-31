import { eq, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { recordEvent } from '../../outbox/repository/outbox';
import { countReferencers } from '../../relationships/repository/relationships';
import { removeOutgoingRelationships } from '../../relationships/repository/remove-relationships';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import { entityIndex } from '../db/entity-index';
import { getEntity } from './entities';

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
