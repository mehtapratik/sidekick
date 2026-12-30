import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { LinkableTypes } from '../registration/linkable-type';
import { getLiveRelationshipDetail } from '../repository/relationships';
import {
   readRelationshipDetailBody,
   type RelationshipRouteParams,
} from './relationship';

/**
 * `GET /api/synergy/relationships/:id`: one live relationship. A list comes
 * with its live members in position order; a solo and a member have no
 * `members`. A relationship into a module the caller lacks still answers, but
 * without `anchoredText` (D324). A malformed id, a missing or deleted
 * relationship and another user's id all answer 404 (D282).
 */
export function createReadRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleReadRelationship({
      tx,
      params,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const relationship = await getLiveRelationshipDetail(tx, id);
      if (!relationship) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      return Response.json(
         await readRelationshipDetailBody(
            tx,
            relationship,
            linkableTypes,
            await readEnabledFeatures(),
         ),
      );
   };
}
