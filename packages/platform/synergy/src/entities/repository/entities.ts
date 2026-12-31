import {
   and,
   eq,
   inArray,
   isNull,
   sql,
   type InferSelectModel,
} from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import type { EntityStatus } from '../../entity/commons/contracts/entity';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { recordEvent } from '../../outbox/repository/outbox';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import { decideEntityAvailability } from './entity-availability';

/** A row of entity_index, exactly as Drizzle returns it */
export interface EntityIndexRow extends InferSelectModel<typeof entityIndex> {}

/** What writeEntityStatus needs to move an entity to a status */
interface EntityStatusWrite {
   /** The entity's index row, read under the user lock */
   current: EntityIndexRow;
   /** The status it moves to */
   status: EntityStatus;
   /** Who is changing it */
   actor: Actor;
}

/**
 * Moves an entity to a status and records `entity.status_changed`. A metadata
 * write: no counter moves. The status it already has changes nothing and
 * records nothing.
 */
export const writeEntityStatus = withUserLock(async function writeEntityStatus(
   tx: RlsTx,
   { current, status, actor }: EntityStatusWrite,
): Promise<EntityIndexRow> {
   if (current.status === status) {
      return current;
   }

   const updated = requireRow(
      await tx
         .update(entityIndex)
         .set({
            status,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(entityIndex.id, current.id))
         .returning(),
   );

   await recordEvent(tx, {
      kind: 'entity.status_changed',
      subjectId: current.id,
      actor,
      payload: { from: current.status, to: status },
   });

   return updated;
});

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

/** How getEntity looks up an entity */
export interface GetEntityOptions {
   /** Also return the entity if it is a tombstone */
   includeDeleted: boolean;
}

/** Reads one entity's index row, or `undefined` if the user has none with that id */
export async function getEntity(
   tx: RlsTx,
   id: string,
   options: GetEntityOptions,
): Promise<EntityIndexRow | undefined> {
   const [entity] = await tx
      .select()
      .from(entityIndex)
      .where(
         options.includeDeleted
            ? eq(entityIndex.id, id)
            : and(eq(entityIndex.id, id), isNull(entityIndex.deletedAt)),
      );
   return entity;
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

/**
 * Reads a live entity that the caller may open or link. This is the one check of
 * an entity's own entitlement (D324): one Synergy route serves every module, so
 * withApiGuard cannot know which feature to ask for.
 *
 * Throws SynergyError `locked` when the caller lacks the entity's entitlement,
 * deleted or not, and `not_found` for an entity that is missing, someone else's,
 * deleted or of a type nobody registered.
 */
export async function requireLiveEntity(
   tx: RlsTx,
   id: string,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   const entity = await getEntity(tx, id, { includeDeleted: true });
   const availability = decideEntityAvailability(
      entity,
      linkableTypes,
      enabledFeatures,
   );

   if (availability === 'locked') {
      throw new SynergyError(SYNERGY_ERROR_CODE.LOCKED);
   }

   if (availability !== 'live' || !entity) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return entity;
}
