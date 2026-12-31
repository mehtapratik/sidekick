import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../../entities/api/entity';
import { requireLiveEntity } from '../../entities/repository/entities';
import { identifyActor } from '../../shared/api/actor';
import { createSynergyErrorResponse } from '../../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { removeTag } from '../repository/tags';

/** The dynamic segments of `/api/synergy/entities/[id]/tags/[tagId]` */
export interface EntityTagRouteParams extends EntityRouteParams {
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
