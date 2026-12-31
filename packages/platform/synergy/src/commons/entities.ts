import { and, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import type { EntityStatus } from '../entity/commons/contracts/entity';
import type { EntityAvailability } from '../entity/commons/contracts/entity-availability';
import { entityIndex } from '../entity/db-schema/entity-index';
import { toActorColumns, type Actor } from './actor';
import { SYNERGY_ERROR_CODE } from './contracts/errors';
import { SynergyError } from './errors';
import { buildLinkableTypeKey, type LinkableTypes } from './linkable-type';
import { recordEvent } from './outbox';

/** The fields of an entity's index row that `decideEntityAvailability` reads */
export interface LinkableEntity extends Pick<
   EntityIndexRow,
   'provider' | 'type' | 'deletedAt'
> {}

/**
 * Decides what the caller may see of an entity, from its index row, the
 * registered types and the caller's enabled features. The entity may be either
 * end of a relationship, or one the caller opens. Pure: no database, no provider.
 *
 * The order matters: `unknown`, then `locked`, then `deleted`. A caller who
 * lacks the entitlement must not learn whether the entity was deleted, so a
 * locked entity never reaches the deleted check.
 *
 * `unknown` shows as little as `locked` does. Writes refuse it (requireLiveEntity);
 * reads must not throw on it, or one leftover row would break a whole list.
 * @param entity The entity's index row, or undefined when it has none
 * @param linkableTypes The registry's map of linkable types
 * @param enabledFeatures The caller's enabled feature keys
 */
export function decideEntityAvailability(
   entity: LinkableEntity | undefined,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): EntityAvailability {
   // No row the caller can read: missing, erased or another user's
   if (!entity) {
      return 'unknown';
   }

   const registration = linkableTypes.get(
      buildLinkableTypeKey(entity.provider, entity.type),
   );
   if (!registration) {
      return 'unknown';
   }

   if (!enabledFeatures.includes(registration.entitlement)) {
      return 'locked';
   }

   return entity.deletedAt ? 'deleted' : 'live';
}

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

/** The dynamic segments of `/api/synergy/entities/[id]` */
export interface EntityRouteParams {
   id: string;
}
