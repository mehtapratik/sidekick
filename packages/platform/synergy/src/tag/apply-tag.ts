import { isNull } from 'drizzle-orm';
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../entities/api/entity';
import { requireLiveEntity } from '../entities/repository/entities';
import { recordEvent } from '../outbox/repository/outbox';
import { identifyActor } from '../shared/api/actor';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import {
   currentUserId,
   toActorColumns,
   type Actor,
} from '../shared/repository/actor';
import { toTag } from '../tags/api/tag';
import type { TagRow } from '../tags/repository/tags';
import { tagNameRequestSchema } from './commons/contracts/tag';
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
export function createApplyTagHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function handleApplyTag({
      tx,
      req,
      params,
      caller,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, tagNameRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            await readEnabledFeatures(),
         );

         const tag = await applyTag(tx, {
            entityId: id,
            name: parsed.data.name,
            actor: identifyActor(caller),
         });

         return Response.json(toTag(tag), { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/** What applyTag needs to put a tag on an entity */
interface ApplyTagPayload {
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
const applyTag = withUserLock(async function applyTag(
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
