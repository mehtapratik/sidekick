import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { getLiveRelationshipDetail } from '../repository/relationships';
import {
   toRelationship,
   toRelationshipWithMembers,
   type RelationshipRouteParams,
} from './relationship';

/**
 * `GET /api/synergy/relationships/:id`: one live relationship. A list comes
 * with its live members in position order; a solo and a member have no
 * `members`. It reads no entity content, so it checks no entitlement. A
 * malformed id, a missing or deleted relationship and another user's id all
 * answer 404 (D282).
 */
export const readRelationshipHandler: ApiHandler<RelationshipRouteParams> =
   async function handleReadRelationship({ tx, params }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const found = await getLiveRelationshipDetail(tx, id);
      if (!found) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const { relationship, members } = found;

      return Response.json(
         members
            ? toRelationshipWithMembers(relationship, members)
            : toRelationship(relationship),
      );
   };
