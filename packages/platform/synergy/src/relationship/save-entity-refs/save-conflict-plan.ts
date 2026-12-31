import type { SaveConflict } from '../../commons/contracts/errors';
import type { EntityAvailability } from '../../entity/commons/contracts/entity-availability';

/** A link a save declares, seen from the saved entity */
interface DeclaredRelationship {
   /** The link's id */
   relationshipId: string;
   /** Which end the other entity is: the save itself is the other one */
   otherEnd: 'source' | 'target';
   /** What the caller may see of the other entity */
   otherEndAvailability: EntityAvailability;
}

/**
 * Decides which declared links a save can't create because of the entity at
 * their other end (D320), with no database access. A link to an entity the
 * caller can't see (`unknown`) is no conflict: creating it answers 404, so a
 * response never says whether another user's id exists.
 */
export function decideSaveConflicts(
   declaredRelationships: ReadonlyArray<DeclaredRelationship>,
): SaveConflict[] {
   return declaredRelationships.flatMap((declared) => {
      const reason = decideConflictReason(declared);

      return reason
         ? [{ relationshipId: declared.relationshipId, reason }]
         : [];
   });
}

function decideConflictReason({
   otherEnd,
   otherEndAvailability,
}: DeclaredRelationship): SaveConflict['reason'] | undefined {
   if (otherEndAvailability === 'locked') {
      return 'locked';
   }

   if (otherEndAvailability === 'deleted') {
      return otherEnd === 'target' ? 'target_deleted' : 'source_deleted';
   }

   return undefined;
}
