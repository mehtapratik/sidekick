import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { withUserLock } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../entities/api/entity';
import {
   getEntity,
   requireLiveEntity,
   writeEntityStatus,
   type EntityIndexRow,
} from '../entities/repository/entities';
import { identifyActor } from '../shared/api/actor';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import type { Actor } from '../shared/repository/actor';
import { SynergyError } from '../shared/repository/errors';
import {
   setEntityStatusRequestSchema,
   type ExplicitEntityStatus,
} from './commons/contracts/entity';
import {
   createEntityETag,
   createEntityHeaders,
   readEntityWithDetails,
} from './commons/entity-response';

/**
 * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
 * or `"active"`: answers the entity after the change, as
 * `GET /api/synergy/entities/:id` would (roll-up and tags included), with the same new
 * ETag. Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324).
 */
export function createChangeEntityStatusHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function changeEntityStatus({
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

      const parsed = await parseRequestBody(req, setEntityStatusRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         await requireLiveEntity(tx, id, linkableTypes, enabledFeatures);

         const row = await setEntityStatus(tx, {
            id,
            status: parsed.data.status,
            actor: identifyActor(caller),
         });
         const entity = await readEntityWithDetails(
            tx,
            row,
            linkableTypes,
            enabledFeatures,
         );

         return Response.json(entity, {
            headers: createEntityHeaders(createEntityETag(entity)),
         });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/** What setEntityStatus needs to change an entity's status */
interface SetEntityStatusPayload {
   /** The id of the entity */
   id: string;
   /** The status it moves to */
   status: ExplicitEntityStatus;
   /** Who is changing it */
   actor: Actor;
}

/**
 * Sets an entity's status to active or deprecated, and records the change.
 * Setting the status it already has changes nothing and records nothing.
 * Throws SynergyError `not_found` if the entity is deleted or never existed,
 * and `entity_superseded` while it is superseded: only its `superseded-by`
 * links decide its status then.
 */
export const setEntityStatus = withUserLock(
   async function setEntityStatusMutation(
      tx,
      payload: SetEntityStatusPayload,
   ): Promise<EntityIndexRow> {
      const { id, status, actor } = payload;
      const current = await getEntity(tx, id, { includeDeleted: false });
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      if (current.status === 'superseded') {
         throw new SynergyError(SYNERGY_ERROR_CODE.ENTITY_SUPERSEDED);
      }

      return writeEntityStatus(tx, { current, status, actor });
   },
);
