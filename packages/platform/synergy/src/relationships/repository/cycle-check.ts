import { sql } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from '../contracts/relationship-type';

/** The two ends of a reference about to be created or retyped */
export interface ReferenceEnds {
   /** The entity the reference starts at */
   fromId: string;
   /** The entity the reference points to */
   toId: string;
}

/**
 * True when the new reference of `type` would close a loop: a path of live
 * references in the same graph already leads from its target back to its
 * source. There are two graphs (D295): `superseded-by` links, and every other
 * reference. So "B derived-from A, then A superseded-by B" is allowed, while
 * a loop inside either graph is not. Associations are never walked, so they
 * may cycle.
 */
export async function wouldCloseCycle(
   tx: RlsTx,
   ends: ReferenceEnds,
   type: string,
): Promise<boolean> {
   const { fromId, toId } = ends;

   // The walk starts from the edges leaving the target, so it can't see that
   // an entity linked to itself is already a loop
   if (fromId === toId) {
      return true;
   }

   // One condition for both parts of the walk, so they can't walk different graphs
   const isInSameGraph =
      type === SUPERSEDED_BY_RELATIONSHIP_TYPE
         ? sql`relationships.type = ${SUPERSEDED_BY_RELATIONSHIP_TYPE}`
         : sql`relationship_types.kind = 'reference' AND relationships.type <> ${SUPERSEDED_BY_RELATIONSHIP_TYPE}`;

   const [firstRow] = await tx.execute<{ forms_cycle: boolean }>(sql`
        WITH RECURSIVE relationship_cycle_traversal AS 
        (
                SELECT 
                    relationships.from_id, 
                    relationships.to_id
                FROM  
                    relationships
                JOIN 
                    relationship_types ON relationship_types.source_key = relationships.type
                WHERE 
                    relationships.from_id = ${toId}::uuid AND 
                    relationships.deleted_at IS NULL AND 
                    ${isInSameGraph}

            UNION ALL

                SELECT 
                    relationships.from_id, 
                    relationships.to_id
                FROM 
                    relationships
                JOIN 
                    relationship_types ON relationship_types.source_key = relationships.type
                JOIN 
                    relationship_cycle_traversal ON relationships.from_id = relationship_cycle_traversal.to_id
                WHERE 
                    relationships.deleted_at IS NULL AND 
                    ${isInSameGraph}
        ) CYCLE from_id SET is_cycle USING path

        SELECT EXISTS (
            SELECT 1
            FROM relationship_cycle_traversal
            WHERE to_id = ${fromId}::uuid
        ) AS forms_cycle;
    `);

   return firstRow?.forms_cycle ?? false;
}
