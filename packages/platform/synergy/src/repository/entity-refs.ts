import { and, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';

import { createOrReplay } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { matchesSoloCreateFromContent } from '../api/relationship-replay';
import type { EntityRefs } from '../contracts/entity-refs';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { CreateRelationshipFromContent } from '../contracts/relationship';
import { entityMentions } from '../db/schema/entity-mentions';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { toActorColumns, type Actor } from './actor';
import {
   decideEntityMentionFlags,
   decideEntityMentionRefusal,
} from './entity-mention-plan';
import { SynergyError } from './errors';
import {
   createRelationship,
   getRelationship,
   removeUnheldRelationships,
} from './relationships';

/** What saveEntityRefs needs to bring an entity's refs up to date */
export interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** Everything the content refers to now, from extractRefs */
   refs: EntityRefs;
   /** The links this save creates; each one's id is also in `refs` */
   newRelationships: ReadonlyArray<CreateRelationshipFromContent>;
   /** Who saved */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Creates the links a save declares, each from the saved entity and held only by
 * its mark. A link an earlier save already created is a replay and writes
 * nothing (matchesSoloCreateFromContent).
 *
 * Throws SynergyError `relationship_not_mentioned` for a link with no mark,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * throws.
 */
async function createRelationshipsFromContent(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const {
      entityId,
      refs,
      newRelationships,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const mentionedIds = new Set(
      refs.mentions.map(({ relationshipId }) => relationshipId),
   );
   if (!newRelationships.every(({ id }) => mentionedIds.has(id))) {
      throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED);
   }

   // One at a time: an id sent twice must find the row its first copy created
   for (const newRelationship of newRelationships) {
      const request = { ...newRelationship, fromId: entityId };
      const result = await createOrReplay({
         find: () => getRelationship(tx, request.id),
         matches: (existing) => matchesSoloCreateFromContent(existing, request),
         create: () =>
            createRelationship(tx, {
               ...request,
               holder: 'mentioned',
               actor,
               linkableTypes,
               enabledFeatures,
            }),
      });

      if (!result.ok) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }
   }
}

/**
 * Brings Synergy in line with what an entity's content mentions, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Creates the links the save declares (createRelationshipsFromContent), so
 *    that their marks name rows that exist.
 * 2. Refuses marks it must refuse (decideEntityMentionRefusal). The error
 *    response rolls back the links of step 1 (D268).
 * 3. Makes `entity_mentions` equal the marks: inserts the new, deletes the gone.
 * 4. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone is kept in `entity_mentions` and changes nothing on it.
 *
 * Throws SynergyError `mention_not_allowed`, `member_not_mentionable`, or what
 * createRelationshipsFromContent throws.
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs, actor } = payload;
   const mentionedRelationshipIds = refs.mentions.map(
      ({ relationshipId }) => relationshipId,
   );

   await createRelationshipsFromContent(tx, payload);

   const mentionedRelationships = await tx
      .select({
         id: relationships.id,
         fromId: relationships.fromId,
         toId: relationships.toId,
         role: relationships.role,
      })
      .from(relationships)
      .where(inArray(relationships.id, mentionedRelationshipIds));

   const refusalErrorCode = decideEntityMentionRefusal(
      entityId,
      mentionedRelationshipIds,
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
            .where(inArray(relationships.id, mentionedRelationshipIds)),
      )
      .onConflictDoNothing();

   // stored − reported
   await tx
      .delete(entityMentions)
      .where(
         and(
            eq(entityMentions.entityId, entityId),
            notInArray(entityMentions.relationshipId, mentionedRelationshipIds),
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
            sql`${relationships.mentioned} <> ${inArray(relationships.id, mentionedRelationshipIds)}`,
         ),
      );

   const plan = decideEntityMentionFlags(
      sourceRelationships,
      mentionedRelationshipIds,
   );

   await tx
      .update(relationships)
      .set({
         mentioned: inArray(relationships.id, mentionedRelationshipIds),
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
