import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { setEntityStatusRequestSchema } from '../contracts/entity';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { LinkableTypes } from '../registration/linkable-type';
import { requireLiveEntity, setEntityStatus } from '../repository/entities';
import { identifyActor } from './actor';
import {
   createEntityETag,
   createEntityHeaders,
   type EntityRouteParams,
} from './entity';
import { createSynergyErrorResponse } from './error-response';
import { readEntityWithDetails } from './read-entity';

/**
 * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
 * or `"active"`: answers the entity after the change, as
 * `GET /api/synergy/entities/:id` would (roll-up and tags included), with the same new
 * ETag. Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324).
 */
export function createChangeEntityStatusHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function changeEntityStatus({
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

      const parsed = await parseRequestBody(req, setEntityStatusRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         await requireLiveEntity(tx, id, linkableTypes, enabledFeatures);

         const row = await setEntityStatus(tx, {
            id,
            status: parsed.data.status,
            actor: identifyActor(caller),
         });
         const entity = await readEntityWithDetails(
            tx,
            row,
            linkableTypes,
            enabledFeatures,
         );

         return Response.json(entity, {
            headers: createEntityHeaders(createEntityETag(entity)),
         });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
