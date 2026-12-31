import {
   and,
   asc,
   eq,
   exists,
   getTableColumns,
   gt,
   isNull,
   sql,
   type InferSelectModel,
} from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { entityIndex } from '../../entities/db/entity-index';
import { markEntityUpdated } from '../../entities/repository/entities';
import { recordEvent } from '../../outbox/repository/outbox';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import {
   currentUserId,
   toActorColumns,
   type Actor,
} from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import { tagApplications } from '../db/tag-applications';
import { tags } from '../db/tags';

/** A row of tags, exactly as Drizzle returns it */
export interface TagRow extends InferSelectModel<typeof tags> {}

/** Reads the user's live tag with this name, in use or not */
async function findLiveTagByName(
   tx: RlsTx,
   name: string,
): Promise<TagRow | undefined> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.name, name), isNull(tags.deletedAt)));

   return tag;
}

const createTag = withUserLock(
   async (tx: RlsTx, name: string, actor: Actor): Promise<TagRow> => {
      return requireRow(
         await tx
            .insert(tags)
            .values({ userId: currentUserId, name, ...toActorColumns(actor) })
            .returning(),
      );
   },
);

/** What applyTag needs to put a tag on an entity */
export interface ApplyTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The tag's name, already parsed by tagNameSchema */
   name: string;
   /** Who is adding the tag */
   actor: Actor;
}

/**
 * Puts a tag on an entity, and creates the tag if the user has none with this
 * name (D328). A tag that is already on the entity changes nothing and records
 * nothing.
 */
export const applyTag = withUserLock(async function applyTag(
   tx: RlsTx,
   { entityId, name, actor }: ApplyTagPayload,
): Promise<TagRow> {
   const tag =
      (await findLiveTagByName(tx, name)) ?? (await createTag(tx, name, actor));

   const [added] = await tx
      .insert(tagApplications)
      .values({
         userId: currentUserId,
         entityId,
         tagId: tag.id,
         ...toActorColumns(actor),
      })
      .onConflictDoNothing({
         target: [tagApplications.entityId, tagApplications.tagId],
         // The unique index covers live rows only, and Postgres finds a partial
         // index only when ON CONFLICT repeats its condition.
         where: isNull(tagApplications.deletedAt),
      })
      .returning({ id: tagApplications.id });

   if (added) {
      await markEntityUpdated(tx, { id: entityId, actor });
      await recordEvent(tx, {
         kind: 'entity.tagged',
         subjectId: entityId,
         actor,
         payload: { tagId: tag.id },
      });
   }

   return tag;
});

/** What removeTag needs to take a tag off an entity */
export interface RemoveTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The id of the tag */
   tagId: string;
   /** Who is removing the tag */
   actor: Actor;
}

/**
 * Takes a tag off an entity. The tag itself stays. A tag that is not on the
 * entity changes nothing and records nothing. Throws SynergyError `not_found`
 * for an id the user has no tag with.
 */
export const removeTag = withUserLock(async function removeTag(
   tx: RlsTx,
   { entityId, tagId, actor }: RemoveTagPayload,
): Promise<void> {
   // Tombstones too: a rename can delete an unused tag, and a repeated remove
   // of that tag must still answer 200.
   const [tag] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.id, tagId));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const [removed] = await tx
      .update(tagApplications)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
         ),
      )
      .returning({ id: tagApplications.id });

   if (removed) {
      await markEntityUpdated(tx, { id: entityId, actor });
      await recordEvent(tx, {
         kind: 'entity.untagged',
         subjectId: entityId,
         actor,
         payload: { tagId },
      });
   }
});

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

/**
 * Selects the live uses of a tag: its applications on entities that are not
 * deleted. A tag with at least one is in use (D329). `tagId` is a tag's id, or
 * the `tags.id` column when an outer query asks for each of its tags.
 */
function selectLiveTagUses(tx: RlsTx, tagId: string | typeof tags.id) {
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

/** Which page of the tags in use to read */
export interface ListTagsInUseOptions {
   /** Only tags whose name sorts after this one; leave it out for the first page */
   after?: string;
   /** At most this many rows */
   limit: number;
}

/** One page of the user's tags in use, sorted by name */
export async function listTagsInUse(
   tx: RlsTx,
   { after, limit }: ListTagsInUseOptions,
): Promise<TagRow[]> {
   return tx
      .select()
      .from(tags)
      .where(
         and(
            isNull(tags.deletedAt),
            after === undefined ? undefined : gt(tags.name, after),
            exists(selectLiveTagUses(tx, tags.id)),
         ),
      )
      .orderBy(asc(tags.name))
      .limit(limit);
}

/** Whether a tag is on at least one entity that is not deleted (D329) */
async function isTagInUse(tx: RlsTx, tagId: string): Promise<boolean> {
   const uses = await selectLiveTagUses(tx, tagId).limit(1);

   return uses.length > 0;
}

/** What renameTag needs to give a tag a new name */
export interface RenameTagPayload {
   /** The id of the tag */
   id: string;
   /** The new name, already parsed by tagNameSchema */
   name: string;
   /** Who is renaming the tag */
   actor: Actor;
}

/**
 * Gives a tag a new name, on every entity that has it. Under the user lock:
 *
 * 1. The name it already has changes nothing and records nothing.
 * 2. A name that another tag in use has is refused: to make them one tag is a
 *    merge (backlog B38).
 * 3. A name that only an unused tag has is free. That tag becomes a tombstone.
 *
 * Throws SynergyError `not_found`, or `tag_name_in_use`.
 */
export const renameTag = withUserLock(async function renameTag(
   tx: RlsTx,
   { id, name, actor }: RenameTagPayload,
): Promise<TagRow> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.id, id), isNull(tags.deletedAt)));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (tag.name === name) {
      return tag;
   }

   const nameHolder = await findLiveTagByName(tx, name);
   if (nameHolder) {
      if (await isTagInUse(tx, nameHolder.id)) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TAG_NAME_IN_USE);
      }

      // Before the rename: the unique index permits one live tag with a name.
      await tx
         .update(tags)
         .set({
            deletedAt: sql`now()`,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, nameHolder.id));
   }

   const renamed = requireRow(
      await tx
         .update(tags)
         .set({
            name,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, id))
         .returning(),
   );

   await recordEvent(tx, {
      kind: 'tag.renamed',
      subjectId: id,
      actor,
      payload: {},
   });

   return renamed;
});
