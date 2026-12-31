import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import type { LinkableTypes } from '../commons/linkable-type';
import {
   readRelationshipBody,
   type RelationshipRouteParams,
} from './commons/relationship-response';
import {
   getRelationshipDetail,
   type RelationshipDetailRows,
} from './commons/relationships';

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
         await readRelationshipBody(
            tx,
            relationship,
            linkableTypes,
            await readEnabledFeatures(),
         ),
      );
   };
}

/**
 * Reads one live relationship, and for a list its live members in position
 * order. Answers `undefined` for a relationship that is missing, someone
 * else's or a tombstone, so the three look the same.
 */
export async function getLiveRelationshipDetail(
   tx: RlsTx,
   id: string,
): Promise<RelationshipDetailRows | undefined> {
   const relationship = await getRelationshipDetail(tx, id);

   return relationship?.deletedAt ? undefined : relationship;
}
