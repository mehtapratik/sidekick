import z from 'zod';

/** The longest label a relationship may carry: free text, but not a document */
export const RELATIONSHIP_LABEL_MAX_LENGTH = 500;

/** The body of `POST /api/synergy/relationships` */
export const createRelationshipRequestSchema = z.object({
   // Client-generated, so a retry names the same relationship
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relation type's source key. Left out, the relationship is 'untyped'.
   type: z.string().min(1).optional(),
   label: z.string().min(1).max(RELATIONSHIP_LABEL_MAX_LENGTH).optional(),
});

/** The body of `POST /api/synergy/relationships` */
export interface CreateRelationshipRequest extends z.infer<
   typeof createRelationshipRequestSchema
> {}

/**
 * The body of `PATCH /api/synergy/relationships/:id`: the end state of the fields the
 * client wants to change (D272), never a step. A field left out stays as it
 * is. `label: null` clears the label. `fromId` and `toId` can't change.
 */
export const updateRelationshipRequestSchema = z
   .object({
      label: z.string().min(1).max(RELATIONSHIP_LABEL_MAX_LENGTH).nullable(),
      // A relation type's source key
      type: z.string().min(1),
      attached: z.boolean(),
   })
   .partial()
   // No message: the issue's key is `common.validation.custom` (D252)
   .refine((body) => Object.keys(body).length > 0);

/** The body of `PATCH /api/synergy/relationships/:id` */
export interface UpdateRelationshipRequest extends z.infer<
   typeof updateRelationshipRequestSchema
> {}

/**
 * A relationship as Synergy's API returns it: its fields, never its owner or
 * provenance. Timestamps are ISO 8601 strings.
 */
export const relationshipSchema = z.object({
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relation type's source key: 'untyped', 'violates'
   type: z.string(),
   label: z.string().optional(),
   // The target's version and revision when the relationship was made or last
   // confirmed
   toVersion: z.int(),
   toRevision: z.int(),
   attached: z.boolean(),
   mentioned: z.boolean(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});

/** A relationship as Synergy's API returns it */
export interface Relationship extends z.infer<typeof relationshipSchema> {}
