import { idParamsSchema } from '@sidekick/core/api';

import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import type { EntityRead } from './commons/contracts/entity';
import { readEntityWithDetails } from './commons/entity-response';

/**
 * `GET /api/synergy/entities/:id`: an entity's index fields, the roll-up of
 * its outgoing references and its tags, with its ETag, or 304 with no body
 * when the caller's `If-None-Match` already names it (D210). The ETag hashes
 * the whole body, so a change that moves only the roll-up or a tag's name
 * gives a new one (D271). Another user's id, a deleted entity and an id that
 * never existed all answer 404 (D209); an entity of a module the caller lacks
 * answers 403 `locked` (D324).
 */
export const readEntityEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   etag: true,
   async handle({ context, params: { id } }): Promise<EntityRead> {
      const { tx, linkableTypes, enabledFeatures } = context;
      const row = await requireLiveEntity(
         tx,
         id,
         linkableTypes,
         enabledFeatures,
      );

      return readEntityWithDetails(tx, row, linkableTypes, enabledFeatures);
   },
});
