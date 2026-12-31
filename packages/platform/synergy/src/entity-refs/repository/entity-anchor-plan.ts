import type { RelationshipKind } from '../../relationships/contracts/relationship-type';
import type { RelationshipRow } from '../../relationships/repository/relationship-row';
import {
   SYNERGY_ERROR_CODE,
   type AnchorReferencedBody,
   type SynergyErrorCode,
} from '../../shared/contracts/errors';
import type { EntityAnchor } from '../contracts/entity-refs';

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

/** What decideEntityAnchorChanges reads of a live relationship to words of the saved entity */
export interface LiveAnchoredRelationship {
   id: string;
   fromId: string;
   kind: RelationshipKind;
   anchoredText: string;
   anchorRemovedInVersion: number | null;
}

/** What one save does to the live relationships that point at its entity's words */
export interface EntityAnchorPlan {
   /** References whose anchor is gone, in a save that may not remove it: the save is refused */
   refusedAnchors: AnchorReferencedBody['anchors'];
   /** References whose anchor this new version removes */
   anchorRemovedIds: string[];
   /** References whose removed anchor is back */
   anchorRestoredIds: string[];
   /** Relationships whose anchor now covers other words */
   changedAnchors: EntityAnchor[];
   /** Associations whose anchor is gone: tombstones */
   tombstoneIds: string[];
}

/**
 * Decides, with no database access, what a save does to the live relationships
 * that point at its entity's words (D302, D304). A repeated save plans nothing.
 *
 * | The anchor | A reference                                      | An association |
 * | ---------- | ------------------------------------------------ | -------------- |
 * | is gone    | refuses the save, or is removed by a new version | is tombstoned  |
 * | is there   | is restored if it was removed                    | nothing        |
 *
 * A reference that an earlier version already removed never refuses a save.
 */
export function decideEntityAnchorChanges(
   relationships: ReadonlyArray<LiveAnchoredRelationship>,
   reportedAnchors: ReadonlyArray<EntityAnchor>,
   isNewVersion: boolean,
): EntityAnchorPlan {
   const relationshipIdsInAnchors = new Set(
      reportedAnchors.map(({ relationshipId }) => relationshipId),
   );

   const isPresentInReportedAnchors = ({ id }: LiveAnchoredRelationship) =>
      relationshipIdsInAnchors.has(id);
   const isAnchorRemoved = ({
      anchorRemovedInVersion,
   }: LiveAnchoredRelationship) => anchorRemovedInVersion !== null;
   const isReference = ({ kind }: LiveAnchoredRelationship) =>
      kind === 'reference';
   const getId = ({ id }: LiveAnchoredRelationship) => id;

   const presentInReportedAnchors = relationships.filter(
      isPresentInReportedAnchors,
   );
   const missingInReportedAnchors = relationships.filter(
      (relationship) => !isPresentInReportedAnchors(relationship),
   );
   const referencesLosingAnchor = missingInReportedAnchors.filter(
      (relationship) =>
         isReference(relationship) && !isAnchorRemoved(relationship),
   );
   const presentAnchoredTexts = new Map(
      presentInReportedAnchors.map(({ id, anchoredText }) => [
         id,
         anchoredText,
      ]),
   );

   const refusedAnchors = isNewVersion
      ? []
      : referencesLosingAnchor.map(
           ({ id: relationshipId, fromId, anchoredText }) => ({
              relationshipId,
              fromId,
              anchoredText,
           }),
        );
   const anchorRemovedIds = isNewVersion
      ? referencesLosingAnchor.map(getId)
      : [];

   const anchorRestoredIds = presentInReportedAnchors
      .filter(isAnchorRemoved)
      .map(getId);

   const changedAnchors = reportedAnchors.filter(
      ({ relationshipId, anchoredText }) =>
         presentAnchoredTexts.has(relationshipId) &&
         presentAnchoredTexts.get(relationshipId) !== anchoredText,
   );

   const tombstoneIds = missingInReportedAnchors
      .filter((relationship) => !isReference(relationship))
      .map(getId);

   return {
      refusedAnchors,
      anchorRemovedIds,
      anchorRestoredIds,
      changedAnchors,
      tombstoneIds,
   };
}
