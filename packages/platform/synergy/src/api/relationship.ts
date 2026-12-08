import type {
   Relationship,
   RelationshipListItem,
} from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import type {
   RelationshipRow,
   RelationshipWithOtherEnd,
} from '../repository/relationships';
import { decideRelationshipState } from './relationship-state';

/** Maps a relationships row to the Relationship the API returns */
export function toRelationship(row: RelationshipRow): Relationship {
   return {
      id: row.id,
      fromId: row.fromId,
      toId: row.toId,
      type: row.type,
      label: row.label ?? undefined,
      toVersion: row.toVersion,
      toRevision: row.toRevision,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its other end for this caller, and the other end's name, type
 * and status. Never the other end's content, whatever the state.
 */
export function toRelationshipListItem(
   { relationship, otherEnd }: RelationshipWithOtherEnd,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipListItem {
   return {
      ...toRelationship(relationship),
      state: decideRelationshipState(otherEnd, linkableTypes, enabledFeatures),
      otherEnd: {
         id: otherEnd.id,
         provider: otherEnd.provider,
         type: otherEnd.type,
         displayName: otherEnd.displayName,
         status: otherEnd.status,
      },
   };
}

/** The dynamic segments of `/api/synergy/relationships/[id]` */
export interface RelationshipRouteParams {
   id: string;
}
