import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRead } from '../contracts/entity';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { LinkableTypes } from '../registration/linkable-type';
import { requireLiveEntity, type EntityIndexRow } from '../repository/entities';
import { listOutgoingReferences } from '../repository/relationships';
import { listEntityTags } from '../repository/tags';
import {
   createEntityETag,
   createEntityHeaders,
   toEntity,
   type EntityRouteParams,
} from './entity';
import { createSynergyErrorResponse } from './error-response';
import { toRollUpItem } from './relationship';
import { decideRollUp } from './relationship-staleness';
import { toTag } from './tag';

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
 * Reads what the API answers for an entity: its index fields, the roll-up of
 * its outgoing references and its tags. The read and the status change both
 * answer this, so their ETags agree.
 */
export async function readEntityWithDetails(
   tx: RlsTx,
   row: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityRead> {
   const references = await listOutgoingReferences(tx, row.id);
   const tags = await listEntityTags(tx, row.id);

   return {
      ...toEntity(row),
      rollUp: decideRollUp(
         references.map((reference) =>
            toRollUpItem(reference, linkableTypes, enabledFeatures),
         ),
      ),
      tags: tags.map(toTag),
   };
}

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
