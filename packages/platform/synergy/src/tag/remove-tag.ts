import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../entities/api/entity';
import { requireLiveEntity } from '../entities/repository/entities';
import { recordEvent } from '../outbox/repository/outbox';
import { identifyActor } from '../shared/api/actor';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import { toActorColumns, type Actor } from '../shared/repository/actor';
import { SynergyError } from '../shared/repository/errors';
import { markEntityUpdated } from './commons/tags';
import { tagApplications } from './db-schema/tag-applications';
import { tags } from './db-schema/tags';

/** The dynamic segments of `/api/synergy/entities/[id]/tags/[tagId]` */
interface EntityTagRouteParams extends EntityRouteParams {
   tagId: string;
}

/**
 * `DELETE /api/synergy/entities/:id/tags/:tagId`: takes the tag off the entity
 * and answers 200 with no body, also when the tag is not on it (D272). An id
 * that is not a tag of the user answers 404. Unlike an unlink (D281), it needs
 * the entity's entitlement: a tag shows only on the entity itself (D324).
 */
export function createRemoveTagHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityTagRouteParams> {
   return async function handleRemoveTag({
      tx,
      params,
      caller,
      readEnabledFeatures,
   }) {
      const { id, tagId } = params;
      if (
         z.uuid().safeParse(id).error !== undefined ||
         z.uuid().safeParse(tagId).error !== undefined
      ) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            await readEnabledFeatures(),
         );

         await removeTag(tx, {
            entityId: id,
            tagId,
            actor: identifyActor(caller),
         });

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/** What removeTag needs to take a tag off an entity */
interface RemoveTagPayload {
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
const removeTag = withUserLock(async function removeTag(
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
