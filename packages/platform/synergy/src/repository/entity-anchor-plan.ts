import { SYNERGY_ERROR_CODE, type SynergyErrorCode } from '../contracts/errors';
import type { RelationshipRow } from './relationships';

/** What decideEntityAnchorRefusal reads of a relationship an anchor names */
export type EntityAnchoredRelationship = Pick<
   RelationshipRow,
   'id' | 'toId' | 'anchoredText'
>;

/**
 * Decides whether a save may report these anchors, with no database access:
 * `anchor_not_allowed` when one names a relationship that the caller can't see,
 * or one that does not point at words of this entity, such as text pasted from
 * another note. `undefined`: the save may go ahead.
 *
 * @param found - The relationships the anchors name, as the caller can see
 * them, live or tombstone: an anchor on a tombstone stays in the content and
 * changes nothing (D296).
 */
export function decideEntityAnchorRefusal(
   entityId: string,
   reportedRelationshipIds: ReadonlyArray<string>,
   found: ReadonlyArray<EntityAnchoredRelationship>,
): SynergyErrorCode | undefined {
   const isTargetAnchored = (relationship: EntityAnchoredRelationship) =>
      relationship.toId === entityId && relationship.anchoredText !== null;
   const allowedRelationshipIds = new Set(
      found.filter(isTargetAnchored).map((relationship) => relationship.id),
   );

   return reportedRelationshipIds.every((id) => allowedRelationshipIds.has(id))
      ? undefined
      : SYNERGY_ERROR_CODE.ANCHOR_NOT_ALLOWED;
}
