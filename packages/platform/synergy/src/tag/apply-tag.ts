import { isNull } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { currentUserId, toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { recordEvent } from '../commons/outbox';
import { toTag, type TagRow } from '../commons/tags';
import { tagNameRequestSchema, type Tag } from './commons/contracts/tag';
import { findLiveTagByName, markEntityUpdated } from './commons/tags';
import { tagApplications } from './db-schema/tag-applications';
import { tags } from './db-schema/tags';

/**
 * `POST /api/synergy/entities/:id/tags` with `{ "name": "deep-work" }`: puts
 * the tag on the entity and answers 201 with the tag. The name is the natural
 * key, so a repeat gives the same answer with no `Idempotency-Key` (D328).
 * Another user's id, a deleted entity and an id that never existed all answer
 * 404; an entity of a module the caller lacks answers 403 `locked` (D324).
 */
export const applyTagEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: tagNameRequestSchema,
   status: HTTP_STATUS.CREATED,
   async handle({ context, params: { id }, body: { name } }): Promise<Tag> {
      await requireLiveEntity(context, id);

      const tag = await applyTag(context, { entityId: id, name });

      return toTag(tag);
   },
});

/** What applyTag needs to put a tag on an entity */
interface ApplyTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The tag's name, already parsed by tagNameSchema */
   name: string;
}

/**
 * Puts a tag on an entity, and creates the tag if the user has none with this
 * name (D328). A tag that is already on the entity changes nothing and records
 * nothing.
 */
const applyTag = withUserLock(async function applyTag(
   context: SynergyContext,
   { entityId, name }: ApplyTagPayload,
): Promise<TagRow> {
   const { tx, actor } = context;
   const tag =
      (await findLiveTagByName(tx, name)) ?? (await createTag(context, name));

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
      await markEntityUpdated(context, entityId);
      await recordEvent(context, {
         kind: 'entity.tagged',
         subjectId: entityId,
         payload: { tagId: tag.id },
      });
   }

   return tag;
});

const createTag = withUserLock(
   async ({ tx, actor }: SynergyContext, name: string): Promise<TagRow> => {
      return requireRow(
         await tx
            .insert(tags)
            .values({ userId: currentUserId, name, ...toActorColumns(actor) })
            .returning(),
      );
   },
);
