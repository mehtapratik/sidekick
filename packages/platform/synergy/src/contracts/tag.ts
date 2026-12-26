import { z } from 'zod';

/** The most characters a tag's name can have */
export const TAG_NAME_MAX_LENGTH = 64;

/**
 * The format of a tag's name (D330): words of lowercase letters and digits,
 * single dashes between them, and one optional `:` between a key and a value.
 * A string, not a RegExp, because the tags table's CHECK uses it too.
 */
export const TAG_NAME_PATTERN =
   '^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)?$';

/**
 * A tag's name as a user types it. Capital letters become lowercase; nothing
 * else is converted, so `deep work` is refused, not changed to `deep-work`.
 */
export const tagNameSchema = z
   .string()
   .toLowerCase()
   .max(TAG_NAME_MAX_LENGTH)
   .regex(new RegExp(TAG_NAME_PATTERN));

/** The body of `POST /api/synergy/entities/:id/tags` and `PATCH /api/synergy/tags/:id` */
export const tagNameRequestSchema = z.object({
   name: tagNameSchema,
});

/** The body of `POST /api/synergy/entities/:id/tags` and `PATCH /api/synergy/tags/:id` */
export interface TagNameRequest extends z.infer<typeof tagNameRequestSchema> {}

/** A tag as Synergy's API returns it */
export const tagSchema = z.object({
   id: z.uuid(),
   name: z.string(),
});

/** A tag as Synergy's API returns it */
export interface Tag extends z.infer<typeof tagSchema> {}

/**
 * One page of `GET /api/synergy/tags`: the tags in use, sorted by name.
 * `nextCursor` is null on the last page.
 */
export const tagsPageSchema = z.object({
   tags: z.array(tagSchema),
   nextCursor: z.string().nullable(),
});

/** One page of the tags in use */
export interface TagsPage extends z.infer<typeof tagsPageSchema> {}
