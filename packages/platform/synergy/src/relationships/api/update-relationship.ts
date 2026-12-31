import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { identifyActor } from '../../shared/api/actor';
import { createSynergyErrorResponse } from '../../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { updateRelationshipRequestSchema } from '../contracts/relationship';
import { updateRelationship } from '../repository/update-relationship';
import {
   readRelationshipBody,
   type RelationshipRouteParams,
} from './relationship';

/**
 * `PATCH /api/synergy/relationships/:id` with the end state of `label`, `type` or
 * `attached` (D272): answers 200 with the relationship after the change, a list
 * with its live members. A repeat that changes nothing answers the same
 * relationship and writes nothing. Another user's id, a deleted relationship and
 * an id that never existed all answer 404. The route gives it the registry's map
 * of linkable types.
 */
export function createUpdateRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleUpdateRelationship({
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

      const parsed = await parseRequestBody(
         req,
         updateRelationshipRequestSchema,
      );
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const row = await updateRelationship(tx, {
            relationshipId: id,
            changes: parsed.data,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures,
         });

         return Response.json(
            await readRelationshipBody(tx, row, linkableTypes, enabledFeatures),
         );
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
