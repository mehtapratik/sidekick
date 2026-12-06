import z from 'zod';

/** The longest label a link may carry: free text, but not a document */
export const LINK_LABEL_MAX_LENGTH = 500;

/** The body of `POST /api/synergy/links` */
export const createLinkRequestSchema = z.object({
   // Client-generated, so a retry names the same link
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relation type's source key. Left out, the link is 'untyped'.
   type: z.string().min(1).optional(),
   label: z.string().min(1).max(LINK_LABEL_MAX_LENGTH).optional(),
});

/** The body of `POST /api/synergy/links` */
export interface CreateLinkRequest extends z.infer<
   typeof createLinkRequestSchema
> {}

/**
 * The body of `PATCH /api/synergy/links/:id`: the end state of the fields the
 * client wants to change (D272), never a step. A field left out stays as it
 * is. `label: null` clears the label. `fromId` and `toId` can't change.
 */
export const updateLinkRequestSchema = z
   .object({
      label: z.string().min(1).max(LINK_LABEL_MAX_LENGTH).nullable(),
      // A relation type's source key
      type: z.string().min(1),
      attached: z.boolean(),
   })
   .partial()
   // No message: the issue's key is `common.validation.custom` (D252)
   .refine((body) => Object.keys(body).length > 0);

/** The body of `PATCH /api/synergy/links/:id` */
export interface UpdateLinkRequest extends z.infer<
   typeof updateLinkRequestSchema
> {}

/**
 * A link as Synergy's API returns it: its fields, never its owner or
 * provenance. Timestamps are ISO 8601 strings.
 */
export const linkSchema = z.object({
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relation type's source key: 'untyped', 'violates'
   type: z.string(),
   label: z.string().optional(),
   // The target's version and revision when the link was made or last
   // confirmed
   toVersion: z.int(),
   toRevision: z.int(),
   attached: z.boolean(),
   mentioned: z.boolean(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});

/** A link as Synergy's API returns it */
export interface Link extends z.infer<typeof linkSchema> {}
