import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
   type RelationshipRow,
} from '../commons/relationship-row';
import { createTombstone } from '../commons/relationships';
import { completeRelationshipRemoval } from './commons/relationship-removal';
import { getRelationship } from './commons/relationships';
import { relationships } from './db-schema/relationships';

/**
 * `DELETE /api/synergy/relationships/:id`: makes the relationship a tombstone and answers 200
 * with no body. Deleting a relationship that is already deleted answers 200 again and
 * changes nothing (D272). Removing needs no entitlement. Another user's id and
 * an id that never existed answer 404.
 */
export const deleteRelationshipEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<void> {
      await deleteRelationship(context, id);
   },
});

/**
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as they were,
 * so a later restore (backlog B36) can bring it back as it was. A list takes its live members with it, under
 * the same deletion batch (deleteListMembers). Removing needs no entitlement, so neither
 * end is checked. The last live `superseded-by` from an entity marks that entity active
 * again. A relationship that is already a tombstone stays as it is and records
 * nothing (D272).
 *
 * Throws SynergyError `not_found` for a relationship that is missing or someone else's.
 */
export const deleteRelationship = withUserLock(
   async function deleteRelationship(
      context: SynergyContext,
      relationshipId: string,
   ): Promise<RelationshipRow> {
      const { tx, actor } = context;

      const current = await getRelationship(tx, relationshipId);
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      const alreadyDeleted = current.deletedAt !== null;
      if (alreadyDeleted) {
         return current;
      }

      const deletedRow = requireRow(
         await tx
            .update(relationships)
            .set({
               ...createTombstone(randomUUID()),
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );
      const deleted = toRelationshipRow(deletedRow);

      await recordEvent(context, {
         subjectId: relationshipId,
         kind: 'relationship.deleted',
         payload: toRelationshipEnds(deleted),
      });

      await completeRelationshipRemoval(context, deleted);

      return deleted;
   },
);
