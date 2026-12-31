import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../../entities/api/entity';
import { requireLiveEntity } from '../../entities/repository/entities';
import { identifyActor } from '../../shared/api/actor';
import { createSynergyErrorResponse } from '../../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { tagNameRequestSchema } from '../contracts/tag';
import { applyTag } from '../repository/tags';
import { toTag } from './tag';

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
