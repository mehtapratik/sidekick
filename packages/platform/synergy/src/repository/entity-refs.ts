import { and, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import type { EntityRefs } from '../contracts/entity-refs';
import { entityMentions } from '../db/schema/entity-mentions';
import { relationships } from '../db/schema/relationships';
import { toActorColumns, type Actor } from './actor';
import {
   decideEntityMentionFlags,
   decideEntityMentionRefusal,
} from './entity-mention-plan';
import { SynergyError } from './errors';
import { removeUnheldRelationships } from './relationships';

/** What saveEntityRefs needs to bring an entity's refs up to date */
export interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** Everything the content refers to now, from extractRefs */
   refs: EntityRefs;
   /** Who saved */
   actor: Actor;
}

/**
 * Brings Synergy in line with what an entity's content mentions, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Refuses marks it must refuse, before any write (decideEntityMentionRefusal).
 * 2. Makes `entity_mentions` equal the marks: inserts the new, deletes the gone.
 * 3. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone is kept in `entity_mentions` and changes nothing on it.
 *
 * Throws SynergyError `mention_not_allowed` or `member_not_mentionable`.
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs, actor } = payload;
   const reportedRelationshipIds = refs.relationshipIds;

   const mentionedRelationships = await tx
      .select({
         id: relationships.id,
         fromId: relationships.fromId,
         toId: relationships.toId,
         role: relationships.role,
      })
      .from(relationships)
      .where(inArray(relationships.id, reportedRelationshipIds));

   const refusalErrorCode = decideEntityMentionRefusal(
      entityId,
      reportedRelationshipIds,
      mentionedRelationships,
   );
   if (refusalErrorCode) {
      throw new SynergyError(refusalErrorCode);
   }

   // reported − stored: the primary key skips the ones already there
   await tx
      .insert(entityMentions)
      .select(
         tx
            .select({
               userId: relationships.userId,
               entityId: sql<string>`${entityId}::uuid`.as('entity_id'),
               relationshipId: relationships.id,
               createdAt: sql<Date>`now()`.as('created_at'),
            })
            .from(relationships)
            .where(inArray(relationships.id, reportedRelationshipIds)),
      )
      .onConflictDoNothing();

   // stored − reported
   await tx
      .delete(entityMentions)
      .where(
         and(
            eq(entityMentions.entityId, entityId),
            notInArray(entityMentions.relationshipId, reportedRelationshipIds),
         ),
      );

   // The entity's own live relationships whose flag disagrees with the marks
   const sourceRelationships = await tx
      .select({
         id: relationships.id,
         attached: relationships.attached,
         mentioned: relationships.mentioned,
      })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, entityId),
            isNull(relationships.deletedAt),
            sql`${relationships.mentioned} <> ${inArray(relationships.id, reportedRelationshipIds)}`,
         ),
      );

   const plan = decideEntityMentionFlags(
      sourceRelationships,
      reportedRelationshipIds,
   );

   await tx
      .update(relationships)
      .set({
         mentioned: inArray(relationships.id, reportedRelationshipIds),
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(inArray(relationships.id, plan.flipIds));

   await removeUnheldRelationships(tx, {
      relationshipIds: plan.tombstoneIds,
      actor,
   });
});
