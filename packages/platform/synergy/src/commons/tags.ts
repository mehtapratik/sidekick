import type { InferSelectModel } from 'drizzle-orm';

import type { Tag } from '../tag/commons/contracts/tag';
import type { tags } from '../tag/db-schema/tags';

/** A row of tags, exactly as Drizzle returns it */
export interface TagRow extends InferSelectModel<typeof tags> {}

/** Maps a tags row to the Tag the API returns */
export function toTag(row: TagRow): Tag {
   return { id: row.id, name: row.name };
}
