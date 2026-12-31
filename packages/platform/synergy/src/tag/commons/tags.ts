import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { entityIndex } from '../../entity/db-schema/entity-index';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import type { TagRow } from '../../tags/repository/tags';
import { tagApplications } from '../db-schema/tag-applications';
import { tags } from '../db-schema/tags';

/** What markEntityUpdated needs */
interface MarkEntityUpdatedPayload {
   /** The id of the entity */
   id: string;
   /** Who made the change */
   actor: Actor;
}

/**
 * Moves an entity's `updated_at` for a change beside its content, such as a
 * tag. `edited_at` and the counters stay: they are for the author's content.
 */
export const markEntityUpdated = withUserLock(async function markEntityUpdated(
   tx: RlsTx,
   { id, actor }: MarkEntityUpdatedPayload,
): Promise<void> {
   await tx
      .update(entityIndex)
      .set({ updatedAt: sql`now()`, ...toActorColumns(actor), reason: null })
      .where(eq(entityIndex.id, id));
});

/** Reads the user's live tag with this name, in use or not */
export async function findLiveTagByName(
   tx: RlsTx,
   name: string,
): Promise<TagRow | undefined> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.name, name), isNull(tags.deletedAt)));

   return tag;
}

/**
 * Selects the live uses of a tag: its applications on entities that are not
 * deleted. A tag with at least one is in use (D329). `tagId` is a tag's id, or
 * the `tags.id` column when an outer query asks for each of its tags.
 */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the type of a Drizzle subquery is too long to write by hand
export function selectLiveTagUses(tx: RlsTx, tagId: string | typeof tags.id) {
   return tx
      .select({ id: tagApplications.id })
      .from(tagApplications)
      .innerJoin(entityIndex, eq(entityIndex.id, tagApplications.entityId))
      .where(
         and(
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
            isNull(entityIndex.deletedAt),
         ),
      );
}
