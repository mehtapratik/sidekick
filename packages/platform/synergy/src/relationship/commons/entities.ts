import { inArray } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import {
   getEntity,
   writeEntityStatus,
   type EntityIndexRow,
} from '../../entities/repository/entities';
import type { EntityStatus } from '../../entity/commons/contracts/entity';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';

/** What markEntitySuperseded and markEntityActive need */
interface MarkEntityStatusPayload {
   /** The id of the entity */
   id: string;
   /** Who made the change that moves the status */
   actor: Actor;
}

/**
 * Moves an entity to a status that its `superseded-by` links decide. A
 * tombstone is moved too, so a later restore (backlog B36) brings back a status that
 * matches its links. Throws SynergyError `not_found` for an id the user has no
 * entity with.
 */
async function markEntityStatus(
   tx: RlsTx,
   { id, actor }: MarkEntityStatusPayload,
   status: EntityStatus,
): Promise<EntityIndexRow> {
   const current = await getEntity(tx, id, { includeDeleted: true });
   if (!current) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return writeEntityStatus(tx, { current, status, actor });
}

/**
 * Marks an entity superseded. Only the first live `superseded-by` link from
 * it calls this, in the link's own transaction.
 */
export function markEntitySuperseded(
   tx: RlsTx,
   payload: MarkEntityStatusPayload,
): Promise<EntityIndexRow> {
   return markEntityStatus(tx, payload, 'superseded');
}

/**
 * Marks an entity active again. Only the removal of its last live
 * `superseded-by` link calls this, in the removal's own transaction.
 */
export function markEntityActive(
   tx: RlsTx,
   payload: MarkEntityStatusPayload,
): Promise<EntityIndexRow> {
   return markEntityStatus(tx, payload, 'active');
}

/** Reads the index rows of these entities, tombstones included, in no fixed order */
export async function listEntitiesByIds(
   tx: RlsTx,
   ids: ReadonlyArray<string>,
): Promise<EntityIndexRow[]> {
   return tx
      .select()
      .from(entityIndex)
      .where(inArray(entityIndex.id, [...ids]));
}
