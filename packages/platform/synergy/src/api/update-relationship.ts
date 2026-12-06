import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { getEnabledFeatures } from '@sidekick/core/features';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { updateRelationshipRequestSchema } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { updateRelationship } from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { toRelationship, type RelationshipRouteContext } from './relationship';

/**
 * `PATCH /api/synergy/relationships/:id` with the end state of `label`, `type` or
 * `attached` (D272): answers 200 with the relationship after the change. A repeat
 * that changes nothing answers the same relationship and writes nothing. Another
 * user's id, a deleted relationship and an id that never existed all answer 404.
 * The route gives it the registry's map of linkable types.
 */
export function createUpdateRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteContext> {
   return async function handleUpdateRelationship({ tx, req, ctx, caller }) {
      const { id } = await ctx.params;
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
         const row = await updateRelationship(tx, {
            relationshipId: id,
            changes: parsed.data,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await getEnabledFeatures(tx),
         });

         return Response.json(toRelationship(row));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
