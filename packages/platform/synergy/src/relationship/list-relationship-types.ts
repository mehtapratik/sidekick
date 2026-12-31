import { asc } from 'drizzle-orm';

import type { ApiHandler } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';

import type { RelationshipType } from './commons/contracts/relationship-type';
import type { RelationshipTypeRow } from './commons/relationship-types';
import { relationshipTypes } from './db-schema/relationship-types';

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

/** Every relationship type, in a fixed order so the API answer is stable. */
async function listRelationshipTypes(
   tx: RlsTx,
): Promise<RelationshipTypeRow[]> {
   return tx
      .select()
      .from(relationshipTypes)
      .orderBy(asc(relationshipTypes.sourceKey));
}

/** Maps a relationship_types row to the RelationshipType the API returns */
function toRelationshipType(row: RelationshipTypeRow): RelationshipType {
   return row;
}
