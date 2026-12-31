import type { RelationshipRow } from '../../relationships/repository/relationship-row';
import { isRelationshipUnheld } from '../../relationships/repository/relationship-update-plan';
import {
   SYNERGY_ERROR_CODE,
   type SynergyErrorCode,
} from '../../shared/contracts/errors';

/** What decideEntityMentionRefusal reads of a relationship a mark names */
export type EntityMentionedRelationship = Pick<
   RelationshipRow,
   'id' | 'fromId' | 'toId' | 'role'
>;

/**
 * Decides whether a save may report these marks, with no database access:
 *
 * 1. `mention_not_allowed`: a mark names a relationship the caller can't see,
 *    or one with neither end at this entity.
 * 2. `member_not_mentionable`: a source mark names a member; a source mentions
 *    the list instead (D290). A target mark on a member is fine.
 * 3. `undefined`: the save may go ahead.
 *
 * @param found - The relationships the marks name, as the caller can see them,
 * live or tombstone.
 */
export function decideEntityMentionRefusal(
   entityId: string,
   reportedRelationshipIds: ReadonlyArray<string>,
   found: ReadonlyArray<EntityMentionedRelationship>,
): SynergyErrorCode | undefined {
   const hasEntityIdOnEitherEnd = (relationship: EntityMentionedRelationship) =>
      relationship.fromId === entityId || relationship.toId === entityId;
   const allowedRelationshipIds = new Set(
      found
         .filter(hasEntityIdOnEitherEnd)
         .map((relationship) => relationship.id),
   );
   if (!reportedRelationshipIds.every((id) => allowedRelationshipIds.has(id))) {
      return SYNERGY_ERROR_CODE.MENTION_NOT_ALLOWED;
   }

   const isSourceMarkOnMember = (relationship: EntityMentionedRelationship) =>
      relationship.role === 'member' && relationship.fromId === entityId;

   return found.some(isSourceMarkOnMember)
      ? SYNERGY_ERROR_CODE.MEMBER_NOT_MENTIONABLE
      : undefined;
}

/** What decideEntityMentionChanges reads of a live relationship from the saved entity */
export type EntityOwnRelationship = Pick<
   RelationshipRow,
   'id' | 'attached' | 'mentioned'
>;

/** What one save does to the `mentioned` flag of its entity's own relationships */
export interface EntityMentionPlan {
   /** Their `mentioned` flips, and something still holds them */
   flipIds: string[];
   /** Their `mentioned` becomes false, and nothing holds them: tombstones */
   tombstoneIds: string[];
}

/**
 * Decides, with no database access, what a save does to the live relationships
 * its entity is the source of (D291): `mentioned` becomes "the content has a mark
 * for it". A relationship whose flag does not change is left out, so a repeated
 * save plans nothing. One whose flag changes and that ends unheld becomes a
 * tombstone (isRelationshipUnheld, the rule a PATCH uses too).
 */
export function decideEntityMentionChanges(
   sourceRelationships: ReadonlyArray<EntityOwnRelationship>,
   reportedRelationshipIds: ReadonlyArray<string>,
): EntityMentionPlan {
   const reportedRelationshipIdSet = new Set(reportedRelationshipIds);
   const changedRelationships = sourceRelationships
      .map((sourceRelationship) => ({
         id: sourceRelationship.id,
         mentionedChanges:
            reportedRelationshipIdSet.has(sourceRelationship.id) !==
            sourceRelationship.mentioned,
         next: {
            attached: sourceRelationship.attached,
            mentioned: reportedRelationshipIdSet.has(sourceRelationship.id),
         },
      }))
      .filter((change) => change.mentionedChanges);

   return {
      flipIds: changedRelationships
         .filter((r) => !isRelationshipUnheld(r.next))
         .map((r) => r.id),
      tombstoneIds: changedRelationships
         .filter((r) => isRelationshipUnheld(r.next))
         .map((r) => r.id),
   };
}
