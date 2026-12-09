import type { RelationshipState } from '../contracts/relationship-state';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../registration/linkable-type';
import type { EntityIndexRow } from '../repository/entities';

/** What `decideRelationshipState` reads from the target's index row */
export interface RelationshipTarget extends Pick<
   EntityIndexRow,
   'provider' | 'type' | 'deletedAt'
> {}

/**
 * Decides a relationship's state from the target's index row, the registered types
 * and the caller's enabled features. Pure: no database, no provider.
 *
 * The order matters: `unknown`, then `locked`, then `deleted`. A caller who
 * lacks the entitlement must not learn whether the target was deleted, so a
 * locked target never reaches the deleted check.
 * @param target The target's index row, or undefined when it has none
 * @param linkableTypes The registry's map of linkable types
 * @param enabledFeatures The caller's enabled feature keys
 */
export function decideRelationshipState(
   target: RelationshipTarget | undefined,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipState {
   // No row at all. A deleted entity keeps its tombstone row, so this is not
   // a delete: only an erasure removes the row, and it removes the relationships too.
   // Without a provider and type there is nothing to show, so claim nothing.
   if (!target) {
      return 'unknown';
   }

   // find valid registration for target
   const registration = linkableTypes.get(
      buildLinkableTypeKey(target.provider, target.type),
   );

   // couldn't find valid registration from registry for given target
   if (!registration) {
      return 'unknown';
   }

   // feature is not enabled - not provisioned
   if (!enabledFeatures.includes(registration.entitlement)) {
      return 'locked';
   }

   return target.deletedAt ? 'deleted' : 'live';
}
