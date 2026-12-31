import type { EntityAvailability } from '../../entity/commons/contracts/entity-availability';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../shared/linkable-type';
import type { EntityIndexRow } from './entities';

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
