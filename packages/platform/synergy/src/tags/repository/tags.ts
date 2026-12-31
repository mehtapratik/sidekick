import {
   and,
   asc,
   eq,
   getTableColumns,
   isNull,
   type InferSelectModel,
} from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { tagApplications } from '../../tag/db-schema/tag-applications';
import { tags } from '../../tag/db-schema/tags';

/** A row of tags, exactly as Drizzle returns it */
export interface TagRow extends InferSelectModel<typeof tags> {}

/** Reads the tags on an entity, sorted by name */
export async function listEntityTags(
   tx: RlsTx,
   entityId: string,
): Promise<TagRow[]> {
   return tx
      .select(getTableColumns(tags))
      .from(tagApplications)
      .innerJoin(tags, eq(tags.id, tagApplications.tagId))
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            isNull(tagApplications.deletedAt),
            isNull(tags.deletedAt),
         ),
      )
      .orderBy(asc(tags.name));
}
