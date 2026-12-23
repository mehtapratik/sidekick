import { and, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';

import { createOrReplay } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';

import {
   matchesAnchoredCreate,
   matchesSoloCreateFromContent,
} from '../api/relationship-replay';
import type { EntityRefs } from '../contracts/entity-refs';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type {
   CreateAnchoredRelationship,
   CreateRelationshipFromContent,
} from '../contracts/relationship';
import { entityMentions } from '../db/schema/entity-mentions';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { toActorColumns, type Actor } from './actor';
import { decideEntityAnchorRefusal } from './entity-anchor-plan';
import {
   decideEntityMentionFlags,
   decideEntityMentionRefusal,
} from './entity-mention-plan';
import { SynergyError } from './errors';
import {
   addListMember,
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
   /** The links this save creates from the entity; each one's id is also in `refs.mentions` */
   newRelationships: ReadonlyArray<CreateRelationshipFromContent>;
   /** The links this save creates to the entity's words; each one's id is also in `refs.anchors` */
   newAnchoredRelationships: ReadonlyArray<CreateAnchoredRelationship>;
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
 * Creates the links to the entity's words that a save declares (D301): a solo,
 * or one more member of a list, attached by its source, with the text under
 * its anchor. A link an earlier save already created is a replay and writes
 * nothing (matchesAnchoredCreate).
 *
 * Throws SynergyError `relationship_not_anchored` for a link with no anchor,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * and addListMember throw.
 */
async function createAnchoredRelationships(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const {
      entityId,
      refs,
      newAnchoredRelationships,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const anchoredTexts = new Map(
      refs.anchors.map(({ relationshipId, anchoredText }) => [
         relationshipId,
         anchoredText,
      ]),
   );

   // One at a time: an id sent twice must find the row its first copy created
   for (const request of newAnchoredRelationships) {
      const anchoredText = anchoredTexts.get(request.id);
      if (anchoredText === undefined) {
         throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_ANCHORED);
      }

      const target = {
         toId: entityId,
         anchoredText,
         actor,
         linkableTypes,
         enabledFeatures,
      };
      const result = await createOrReplay({
         find: () => getRelationship(tx, request.id),
         matches: (existing) =>
            matchesAnchoredCreate(existing, entityId, request),
         create: () =>
            request.role === 'solo'
               ? createRelationship(tx, {
                    ...request,
                    ...target,
                    holder: 'attached',
                 })
               : addListMember(tx, { ...request, ...target }),
      });

      if (!result.ok) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }
   }
}

/**
 * Refuses a save whose content has an anchor that no link to this entity's
 * words stands behind. Throws SynergyError `anchor_not_allowed`.
 */
async function requireAllowedAnchors(
   tx: RlsTx,
   { entityId, refs }: SaveEntityRefsPayload,
): Promise<void> {
   const anchorRelationshipIds = refs.anchors.map(
      ({ relationshipId }) => relationshipId,
   );
   const found = await tx
      .select({
         id: relationships.id,
         toId: relationships.toId,
         anchoredText: relationships.anchoredText,
      })
      .from(relationships)
      .where(inArray(relationships.id, anchorRelationshipIds));

   const refusalErrorCode = decideEntityAnchorRefusal(
      entityId,
      anchorRelationshipIds,
      found,
   );
   if (refusalErrorCode) {
      throw new SynergyError(refusalErrorCode);
   }
}

/**
 * Brings Synergy in line with what an entity's content refers to, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Creates the links the save declares, from the entity
 *    (createRelationshipsFromContent) and to its words
 *    (createAnchoredRelationships), so that their marks name rows that exist.
 * 2. Refuses marks it must refuse (requireAllowedAnchors,
 *    decideEntityMentionRefusal). The error response rolls back the links of
 *    step 1 (D268).
 * 3. Makes `entity_mentions` equal the marks: inserts the new, deletes the gone.
 * 4. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone is kept in `entity_mentions` and changes nothing on it.
 *
 * Throws SynergyError `anchor_not_allowed`, `mention_not_allowed`,
 * `member_not_mentionable`, or what the two create functions throw.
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
   await createAnchoredRelationships(tx, payload);
   await requireAllowedAnchors(tx, payload);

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
