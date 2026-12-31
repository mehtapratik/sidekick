import { idParamsSchema } from '@sidekick/core/api';
import { withUserLock } from '@sidekick/core/db';

import type { Actor } from '../commons/actor';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import {
   getEntity,
   requireLiveEntity,
   writeEntityStatus,
   type EntityIndexRow,
} from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import {
   setEntityStatusRequestSchema,
   type EntityRead,
   type ExplicitEntityStatus,
} from './commons/contracts/entity';
import { readEntityWithDetails } from './commons/entity-response';

/**
 * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
 * or `"active"`: answers the entity after the change, as
 * `GET /api/synergy/entities/:id` would (roll-up and tags included), with the same new
 * ETag. Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324).
 */
export const changeEntityStatusEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: setEntityStatusRequestSchema,
   etag: true,
   async handle({
      context,
      params: { id },
      body: { status },
   }): Promise<EntityRead> {
      const { tx, linkableTypes, enabledFeatures, actor } = context;
      await requireLiveEntity(tx, id, linkableTypes, enabledFeatures);

      const row = await setEntityStatus(tx, { id, status, actor });

      return readEntityWithDetails(tx, row, linkableTypes, enabledFeatures);
   },
});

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
