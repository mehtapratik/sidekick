import type { ApiHandler } from '@sidekick/core/api';

import type { RelationshipType } from '../contracts/relationship-type';
import {
   listRelationshipTypes,
   type RelationshipTypeRow,
} from '../repository/relationship-types';

/** Maps a relationship_types row to the RelationshipType the API returns */
export function toRelationshipType(row: RelationshipTypeRow): RelationshipType {
   return row;
}

/**
 * `GET /api/synergy/relationship-types`: the whole vocabulary, system rows
 * included. The table is small and the same for every user, so there is
 * no paging.
 */
export const listRelationshipTypesHandler: ApiHandler =
   async function listRelationshipTypesHandler({ tx }) {
      const rows = await listRelationshipTypes(tx);
      const body: RelationshipType[] = rows.map(toRelationshipType);
      return Response.json(body);
   };
