import { asc, eq, type InferSelectModel } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { relationshipTypes } from '../db/schema/relationship-types';

/** A row of relationship_types, exactly as Drizzle returns it */
export interface RelationshipTypeRow extends InferSelectModel<
   typeof relationshipTypes
> {}

/** Every relationship type, in a fixed order so the API answer is stable. */
export async function listRelationshipTypes(
   tx: RlsTx,
): Promise<RelationshipTypeRow[]> {
   return tx
      .select()
      .from(relationshipTypes)
      .orderBy(asc(relationshipTypes.sourceKey));
}

/**
 * One relationship type by its source key, or undefined when there is none.
 * Segment 4's relationship create uses it to refuse an unknown or deprecated type.
 */
export async function getRelationshipType(
   tx: RlsTx,
   sourceKey: string,
): Promise<RelationshipTypeRow | undefined> {
   const [row] = await tx
      .select()
      .from(relationshipTypes)
      .where(eq(relationshipTypes.sourceKey, sourceKey))
      .limit(1);

   return row;
}
