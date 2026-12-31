import { idParamsSchema } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';

import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import type { Relationship } from './commons/contracts/relationship';
import { readRelationshipBody } from './commons/relationship-response';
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
export const readRelationshipEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<Relationship> {
      const { tx, linkableTypes, enabledFeatures } = context;
      const relationship = await getLiveRelationshipDetail(tx, id);
      if (!relationship) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      return readRelationshipBody(
         tx,
         relationship,
         linkableTypes,
         enabledFeatures,
      );
   },
});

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
