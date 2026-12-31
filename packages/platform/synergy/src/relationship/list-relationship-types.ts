import { asc } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { defineEntityEndpoint } from '../commons/entity-endpoint';
import type { RelationshipType } from './commons/contracts/relationship-type';
import type { RelationshipTypeRow } from './commons/relationship-types';
import { relationshipTypes } from './db-schema/relationship-types';

/**
 * `GET /api/synergy/relationship-types`: the whole vocabulary, system rows
 * included. The table is small and the same for every user, so there is
 * no paging.
 */
export const listRelationshipTypesEndpoint = defineEntityEndpoint({
   async handle({ context }): Promise<RelationshipType[]> {
      const rows = await listRelationshipTypes(context.tx);

      return rows.map(toRelationshipType);
   },
});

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
