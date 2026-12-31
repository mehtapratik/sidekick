import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../entities/api/entity';
import { requireLiveEntity } from '../entities/repository/entities';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import {
   createEntityETag,
   createEntityHeaders,
   readEntityWithDetails,
} from './commons/entity-response';

/**
 * `GET /api/synergy/entities/:id`: an entity's index fields, the roll-up of
 * its outgoing references and its tags, with its ETag (createEntityETag), or
 * 304 with no body when the caller's `If-None-Match` already names it (D210).
 * The ETag hashes the whole body, so a change that moves only the roll-up or a
 * tag's name gives a new one (D271). Another user's id, a deleted entity and an
 * id that never existed all answer 404 (D209); an entity of a module the caller
 * lacks answers 403 `locked` (D324).
 */
export function createReadEntityHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function readEntity({ tx, req, params, readEnabledFeatures }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const row = await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            enabledFeatures,
         );
         const entity = await readEntityWithDetails(
            tx,
            row,
            linkableTypes,
            enabledFeatures,
         );
         const etag = createEntityETag(entity);
         const headers = createEntityHeaders(etag);

         if (matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
            return new Response(null, {
               status: HTTP_STATUS.NOT_MODIFIED,
               headers,
            });
         }

         return Response.json(entity, { headers });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/**
 * Whether an `If-None-Match` header names this ETag. The header may list
 * several ETags, mark them weak (`W/"4"`) or be `*`.
 */
export function matchesIfNoneMatch(
   ifNoneMatch: string | null,
   etag: string,
): boolean {
   if (!ifNoneMatch) {
      return false;
   }

   return ifNoneMatch
      .split(',')
      .map((tag) => tag.trim().replace(/^W\//, ''))
      .some((tag) => tag === '*' || tag === etag);
}
