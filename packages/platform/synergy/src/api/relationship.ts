import type {
   Relationship,
   RelationshipListItem,
   RelationshipWithMembers,
} from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import type { EntityIndexRow } from '../repository/entities';
import type {
   OutgoingReferenceRow,
   RelationshipListRow,
   RelationshipRow,
} from '../repository/relationships';
import {
   decideRelationshipStaleness,
   type RelationshipRollUpItem,
} from './relationship-staleness';
import { decideRelationshipState } from './relationship-state';

/** Maps a relationships row to the Relationship the API returns */
export function toRelationship(row: RelationshipRow): Relationship {
   return {
      id: row.id,
      role: row.role,
      fromId: row.fromId,
      toId: row.toId ?? undefined,
      parentId: row.parentId ?? undefined,
      position: row.position ?? undefined,
      type: row.type,
      label: row.label ?? undefined,
      toVersion: row.toVersion ?? undefined,
      toRevision: row.toRevision ?? undefined,
      anchoredText: row.anchoredText ?? undefined,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/** Maps a list row and its members, in the order given, to the relationship the API returns */
export function toRelationshipWithMembers(
   list: RelationshipRow,
   members: RelationshipRow[],
): RelationshipWithMembers {
   return { ...toRelationship(list), members: members.map(toRelationship) };
}

/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its related entity for this caller, that entity's name, type
 * and status (never its content), and the relationship's staleness.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
export function toRelationshipListItem(
   { relationship, relatedEntity, kind }: RelationshipListRow,
   target: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipListItem {
   const staleness = decideRelationshipStaleness({
      kind,
      // Decided for the target, which for `direction=in` is not the related entity
      state: decideRelationshipState(target, linkableTypes, enabledFeatures),
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
      target,
   });
   return {
      ...toRelationship(relationship),
      state: decideRelationshipState(
         relatedEntity,
         linkableTypes,
         enabledFeatures,
      ),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
      },
   };
}

/** The dynamic segments of `/api/synergy/relationships/[id]` */
export interface RelationshipRouteParams {
   id: string;
}

/**
 * Maps an outgoing reference to what `decideRollUp` reads: its id and its
 * staleness, decided in the same order as a list item (state, then marks).
 */
export function toRollUpItem(
   { relationship, target }: OutgoingReferenceRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipRollUpItem {
   return {
      id: relationship.id,
      ...decideRelationshipStaleness({
         // listOutgoingReferences returns references only
         kind: 'reference',
         state: decideRelationshipState(target, linkableTypes, enabledFeatures),
         snapshot: {
            version: relationship.toVersion,
            revision: relationship.toRevision,
         },
         isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
         target,
      }),
   };
}
