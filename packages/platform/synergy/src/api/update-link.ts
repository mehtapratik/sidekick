import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { getEnabledFeatures } from '@sidekick/core/features';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { updateLinkRequestSchema } from '../contracts/link';
import type { LinkableTypes } from '../registration/linkable-type';
import { updateRelationship } from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { toLink, type LinkRouteContext } from './link';

/**
 * `PATCH /api/synergy/links/:id` with the end state of `label`, `type` or
 * `attached` (D272): answers 200 with the link after the change. A repeat
 * that changes nothing answers the same link and writes nothing. Another
 * user's id, a deleted link and an id that never existed all answer 404.
 * The route gives it the registry's map of linkable types.
 */
export function createUpdateLinkHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<LinkRouteContext> {
   return async function updateLink({ tx, req, ctx, caller }) {
      const { id } = await ctx.params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, updateLinkRequestSchema);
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

         return Response.json(toLink(row));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
