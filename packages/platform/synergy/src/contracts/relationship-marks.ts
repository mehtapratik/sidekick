import z from 'zod';

/**
 * What moved in a reference's target since the snapshot: `changed` (the
 * author flagged a new version) or `edited` (any other save). Never both:
 * `changed` wins.
 */
export const RELATIONSHIP_MARKS = ['changed', 'edited'] as const;

/** A reference's state. One of `RELATIONSHIP_MARKS` values. */
export type RelationshipMark = (typeof RELATIONSHIP_MARKS)[number];

/** The one colour a reader sees: `urgent` needs a look, `standard` is a quiet dot */
export const RELATIONSHIP_ATTENTION_LEVELS = ['urgent', 'standard'] as const;

/** How much a relationship needs the reader. One of
 * `RELATIONSHIP_ATTENTION_LEVELS` values. */
export type RelationshipAttentionLevel =
   (typeof RELATIONSHIP_ATTENTION_LEVELS)[number];

/**
 * The roll-up of an entity's outgoing references: the strongest attention
 * among them, and the ids that are the reason. `attention` is left out
 * when no attention is necessary.
 */
export const relationshipRollUpSchema = z.object({
   attention: z.enum(RELATIONSHIP_ATTENTION_LEVELS).optional(),
   relationshipIds: z.array(z.uuid()),
});

/** The roll-up of an entity's outgoing references */
export interface RelationshipRollUp extends z.infer<
   typeof relationshipRollUpSchema
> {}
