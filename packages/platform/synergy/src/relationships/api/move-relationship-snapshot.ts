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
import { moveRelationshipSnapshotRequestSchema } from '../contracts/relationship';
import { moveRelationshipSnapshot } from '../repository/move-relationship-snapshot';
import {
   readRelationshipBody,
   type RelationshipRouteParams,
} from './relationship';

/**
 * `PATCH /api/synergy/relationships/:id/snapshot` with the target's `toVersion` and
 * `toRevision` the author has seen: moves the reference's snapshot there and answers
 * 200 with the relationship. A repeat that matches the snapshot answers the same
 * relationship and writes nothing (D272). An association answers 422
 * `not_a_reference`, and a target that has moved past the counters answers 409
 * `snapshot_outdated`. The route gives it the registry's map of linkable types.
 */
export function createMoveRelationshipSnapshotHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleMoveRelationshipSnapshot({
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
         moveRelationshipSnapshotRequestSchema,
      );
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const row = await moveRelationshipSnapshot(tx, {
            relationshipId: id,
            requested: parsed.data,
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
