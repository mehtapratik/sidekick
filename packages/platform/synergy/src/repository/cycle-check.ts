import { sql } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

/** The two ends of a reference about to be created or retyped */
export interface ReferenceEnds {
   /** The entity the reference starts at */
   fromId: string;
   /** The entity the reference points to */
   toId: string;
}

/**
 * True when the new reference would close a loop: a path of live references
 * already leads from its target back to its source. Associations are never
 * walked, so they may cycle.
 */
export async function wouldCloseCycle(
   tx: RlsTx,
   ends: ReferenceEnds,
): Promise<boolean> {
   const { fromId, toId } = ends;

   // The walk starts from the edges leaving the target, so it can't see that
   // an entity linked to itself is already a loop
   if (fromId === toId) {
      return true;
   }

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
                    relationship_types.kind = 'reference'

            UNION ALL

                SELECT 
                    r2.from_id, 
                    r2.to_id
                FROM 
                    relationships r2 
                JOIN 
                    relationship_types t ON t.source_key = r2.type
                JOIN 
                    relationship_cycle_traversal r1 ON r2.from_id = r1.to_id
                WHERE 
                    r2.deleted_at IS NULL AND 
                    t.kind = 'reference'
        ) CYCLE from_id SET is_cycle USING path

        SELECT EXISTS (
            SELECT 1
            FROM relationship_cycle_traversal
            WHERE to_id = ${fromId}::uuid
        ) AS forms_cycle;
    `);

   return firstRow?.forms_cycle ?? false;
}
