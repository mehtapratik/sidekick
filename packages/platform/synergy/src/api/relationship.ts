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

/** Next.js's second route-handler argument for `/api/synergy/relationships/[id]` */
export interface RelationshipRouteContext {
   /** The route's dynamic segments */
   params: Promise<{ id: string }>;
}
