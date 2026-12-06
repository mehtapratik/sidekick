import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { deleteRelationship } from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import type { LinkRouteContext } from './link';

/**
 * `DELETE /api/synergy/links/:id`: makes the link a tombstone and answers 200
 * with no body. Deleting a link that is already deleted answers 200 again and
 * changes nothing (D272). Removing needs no entitlement. Another user's id and
 * an id that never existed answer 404.
 */
export const deleteLink: ApiHandler<LinkRouteContext> =
   async function deleteLink({ tx, ctx, caller }) {
      const { id } = await ctx.params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await deleteRelationship(tx, {
            relationshipId: id,
            actor: identifyActor(caller),
         });

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
