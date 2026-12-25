import type { SaveConflict } from '../contracts/errors';
import type { RelationshipState } from '../contracts/relationship-state';

/** A link a save declares, seen from the saved entity */
export interface DeclaredRelationship {
   /** The link's id */
   relationshipId: string;
   /** Which end the other entity is: the save itself is the other one */
   otherEnd: 'source' | 'target';
   /** What the other entity looks like to the caller */
   otherEndState: RelationshipState;
}

function decideConflictReason({
   otherEnd,
   otherEndState,
}: DeclaredRelationship): SaveConflict['reason'] | undefined {
   if (otherEndState === 'locked') {
      return 'locked';
   }

   if (otherEndState === 'deleted') {
      return otherEnd === 'target' ? 'target_deleted' : 'source_deleted';
   }

   return undefined;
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
