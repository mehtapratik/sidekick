import { z } from 'zod';

/** A reference points at its target; an association only relates the two. */
export const RELATIONSHIP_KINDS = ['reference', 'association'] as const;

/** Whether a relationship is a reference or an association */
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/**
 * The system relationship type from an old entity to each replacement. The
 * first live one marks its source superseded; it is never part of a list.
 */
export const SUPERSEDED_BY_RELATIONSHIP_TYPE = 'superseded-by';

/** A deprecated type stays on existing relationships but is refused on new ones. */
export const RELATIONSHIP_TYPE_STATUSES = ['active', 'deprecated'] as const;

/** Whether a relationship type can be chosen for new relationships */
export type RelationshipTypeStatus =
   (typeof RELATIONSHIP_TYPE_STATUSES)[number];

/**
 * A relationship type as Synergy's API returns it. Keys only (D201): the words
 * for each key come from Synergy's catalog.
 */
export const relationshipTypeSchema = z.object({
   // The name the relationship's source gives the relation: 'violates'
   sourceKey: z.string(),
   // The name the target gives it back: 'violated-by'
   targetKey: z.string(),
   kind: z.enum(RELATIONSHIP_KINDS),
   status: z.enum(RELATIONSHIP_TYPE_STATUSES),
   isSystem: z.boolean(),
});

/** A relationship type as Synergy's API returns it */
export interface RelationshipType extends z.infer<
   typeof relationshipTypeSchema
> {}
