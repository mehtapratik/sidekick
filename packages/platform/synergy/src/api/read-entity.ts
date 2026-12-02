import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { getEntity } from '../repository/entities';
import {
   createEntityETag,
   createEntityHeaders,
   toEntity,
   type EntityRouteContext,
} from './entity';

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

/**
 * `GET /api/synergy/entities/:id`: an entity's index fields with
 * its ETag (createEntityETag), or 304 with no body when the caller's
 * `If-None-Match` already names it (D210). Another user's id, a deleted
 * entity and an id that never existed all answer 404 (D209).
 */
export const readEntity: ApiHandler<EntityRouteContext> =
   async function readEntity({ tx, req, ctx }) {
      const { id } = await ctx.params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const row = await getEntity(tx, id, { includeDeleted: false });
      if (!row) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const entity = toEntity(row);
      const etag = createEntityETag(entity);
      const headers = createEntityHeaders(etag);

      if (matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
         return new Response(null, {
            status: HTTP_STATUS.NOT_MODIFIED,
            headers,
         });
      }

      return Response.json(entity, { headers });
   };
