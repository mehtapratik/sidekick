import { inArray } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import {
   getEntity,
   writeEntityStatus,
   type EntityIndexRow,
} from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import type { EntityStatus } from '../../entity/commons/contracts/entity';
import { entityIndex } from '../../entity/db-schema/entity-index';

/**
 * Moves an entity to a status that its `superseded-by` links decide. A
 * tombstone is moved too, so a later restore (backlog B36) brings back a status that
 * matches its links. Throws SynergyError `not_found` for an id the user has no
 * entity with.
 */
async function markEntityStatus(
   context: SynergyContext,
   id: string,
   status: EntityStatus,
): Promise<EntityIndexRow> {
   const current = await getEntity(context.tx, id, { includeDeleted: true });
   if (!current) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return writeEntityStatus(context, { current, status });
}

/**
 * Marks an entity superseded. Only the first live `superseded-by` link from
 * it calls this, in the link's own transaction.
 */
export function markEntitySuperseded(
   context: SynergyContext,
   id: string,
): Promise<EntityIndexRow> {
   return markEntityStatus(context, id, 'superseded');
}

/**
 * Marks an entity active again. Only the removal of its last live
 * `superseded-by` link calls this, in the removal's own transaction.
 */
export function markEntityActive(
   context: SynergyContext,
   id: string,
): Promise<EntityIndexRow> {
   return markEntityStatus(context, id, 'active');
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
