import type { Relationship } from '../contracts/relationship';
import type { RelationshipRow } from '../repository/relationships';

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

/** The dynamic segments of `/api/synergy/relationships/[id]` */
export interface RelationshipRouteParams {
   id: string;
}
