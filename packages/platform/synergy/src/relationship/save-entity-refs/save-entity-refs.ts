import { randomUUID } from 'node:crypto';

import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import { createOrReplay } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { decideEntityAvailability } from '../../entities/repository/entity-availability';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { recordEvents, type OutboxEvent } from '../../outbox/repository/outbox';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import { addListMember } from '../commons/add-list-member';
import type { EntityRefs } from '../commons/contracts/entity-refs';
import type {
   CreateAnchoredRelationship,
   CreateMentionedRelationship,
} from '../commons/contracts/relationship';
import { createRelationship } from '../commons/create-solo-relationship';
import { listEntitiesByIds } from '../commons/entities';
import {
   matchesMember,
   matchesMentionedCreate,
   matchesSolo,
   pointsAtWholeTarget,
   type StoredRelationship,
} from '../commons/relationship-replay';
import { getRelationship } from '../commons/relationships';
import { relationshipTypes } from '../db-schema/relationship-types';
import { relationships } from '../db-schema/relationships';
import {
   decideEntityAnchorChanges,
   decideEntityAnchorRefusal,
} from './entity-anchor-plan';
import {
   decideEntityMentionChanges,
   decideEntityMentionRefusal,
} from './entity-mention-plan';
import {
   removeAnchoredAssociations,
   removeUnheldRelationships,
} from './remove-relationships';
import { decideSaveConflicts } from './save-conflict-plan';

/** What saveEntityRefs needs to bring an entity's refs up to date */
export interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** Everything the content refers to now, from extractRefs */
   refs: EntityRefs;
   /** Whether the save is a new version: only that may remove an anchor a reference relies on */
   isNewVersion: boolean;
   /** The links this save creates from the entity; each one's id is also in `refs.mentions` */
   newMentionedRelationships: ReadonlyArray<CreateMentionedRelationship>;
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
 * Brings Synergy in line with what an entity's content refers to, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Refuses the save when it declares links to a locked or deleted entity
 *    (requireCreatableRelationships).
 * 2. Brings the live links to the entity's words in line with its anchors, or
 *    refuses the save (updateAnchoredRelationships).
 * 3. Creates the links the save declares, from the entity
 *    (createMentionedRelationships) and to its words
 *    (createAnchoredRelationships), so that their marks name rows that exist.
 * 4. Refuses marks it must refuse (requireAllowedAnchors,
 *    decideEntityMentionRefusal). The error response rolls back the links of
 *    step 3 (D268).
 * 5. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone stays in the content and changes nothing on the tombstone.
 *
 * Throws SynergyError `save_conflict`, `anchor_referenced`,
 * `anchor_not_allowed`, `mention_not_allowed`, `member_not_mentionable`, or what
 * the two create functions throw.
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs, actor } = payload;
   const mentionedRelationshipIds = refs.mentions.map(
      ({ relationshipId }) => relationshipId,
   );
   // Everything this save removes shares one batch, whichever step removes it
   const deletionBatchId = randomUUID();

   await requireCreatableRelationships(tx, payload);
   await updateAnchoredRelationships(tx, { ...payload, deletionBatchId });
   await createMentionedRelationships(tx, payload);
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

   const plan = decideEntityMentionChanges(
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
      deletionBatchId,
      actor,
   });
});

/**
 * Refuses a save that declares links to a locked or deleted entity, and names
 * them all at once (decideSaveConflicts). A link that exists already is left
 * out: it is a replay, which writes nothing, or an id in use.
 *
 * Throws SynergyError `save_conflict`, with one item for each such link.
 */
async function requireCreatableRelationships(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { linkableTypes, enabledFeatures } = payload;

   const declaredEnds = await listDeclaredEnds(tx, payload);
   if (declaredEnds.length === 0) {
      return;
   }

   const existing = await tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         inArray(
            relationships.id,
            declaredEnds.map(({ relationshipId }) => relationshipId),
         ),
      );
   const existingIds = new Set(existing.map(({ id }) => id));
   const newEnds = declaredEnds.filter(
      ({ relationshipId }) => !existingIds.has(relationshipId),
   );

   const entities = await listEntitiesByIds(
      tx,
      newEnds.flatMap(({ otherEntityId }) => otherEntityId ?? []),
   );
   const entitiesById = new Map(entities.map((entity) => [entity.id, entity]));

   const conflicts = decideSaveConflicts(
      newEnds.map(({ relationshipId, otherEnd, otherEntityId }) => ({
         relationshipId,
         otherEnd,
         otherEndAvailability: decideEntityAvailability(
            otherEntityId ? entitiesById.get(otherEntityId) : undefined,
            linkableTypes,
            enabledFeatures,
         ),
      })),
   );

   if (conflicts.length > 0) {
      throw new SynergyError(SYNERGY_ERROR_CODE.SAVE_CONFLICT, { conflicts });
   }
}

/** A declared link and the entity at its other end */
interface DeclaredEnd {
   relationshipId: string;
   otherEnd: 'source' | 'target';
   /** Undefined for a member whose list the caller can't see */
   otherEntityId: string | undefined;
}

/**
 * Lists the links a save declares, each with the entity at its other end. A
 * member names only its list, so its source is read from the list's row.
 */
async function listDeclaredEnds(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<DeclaredEnd[]> {
   const { newMentionedRelationships, newAnchoredRelationships } = payload;

   const parentIds = newAnchoredRelationships.flatMap((request) =>
      request.role === 'member' ? [request.parentId] : [],
   );
   const lists = await tx
      .select({ id: relationships.id, fromId: relationships.fromId })
      .from(relationships)
      .where(inArray(relationships.id, parentIds));
   const listSourceIds = new Map(lists.map(({ id, fromId }) => [id, fromId]));

   return [
      ...newMentionedRelationships.map(({ id, toId }): DeclaredEnd => ({
         relationshipId: id,
         otherEnd: 'target',
         otherEntityId: toId,
      })),
      ...newAnchoredRelationships.map((request): DeclaredEnd => ({
         relationshipId: request.id,
         otherEnd: 'source',
         otherEntityId:
            request.role === 'solo'
               ? request.fromId
               : listSourceIds.get(request.parentId),
      })),
   ];
}

/** What updateAnchoredRelationships needs: the save, and the batch saveEntityRefs made for it */
interface UpdateAnchoredRelationshipsPayload extends SaveEntityRefsPayload {
   /** The save's one deletion batch */
   deletionBatchId: string;
}

/**
 * Brings the live links to the entity's words in line with the anchors its
 * content still has (decideEntityAnchorChanges). It runs before the save's own new
 * links exist, so it sees only links from earlier saves.
 *
 * Throws SynergyError `anchor_referenced`, with one item for each reference
 * the save would break.
 */
const updateAnchoredRelationships = withUserLock(
   async function updateAnchoredRelationships(
      tx: RlsTx,
      payload: UpdateAnchoredRelationshipsPayload,
   ): Promise<void> {
      const { entityId, refs, isNewVersion, actor, deletionBatchId } = payload;

      const anchoredRelationships = await tx
         .select({
            id: relationships.id,
            fromId: relationships.fromId,
            kind: relationshipTypes.kind,
            // Never null here: the WHERE keeps only rows that have it
            anchoredText: sql<string>`${relationships.anchoredText}`,
            anchorRemovedInVersion: relationships.anchorRemovedInVersion,
         })
         .from(relationships)
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.toId, entityId),
               isNotNull(relationships.anchoredText),
               isNull(relationships.deletedAt),
            ),
         );

      const plan = decideEntityAnchorChanges(
         anchoredRelationships,
         refs.anchors,
         isNewVersion,
      );

      if (plan.refusedAnchors.length > 0) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ANCHOR_REFERENCED, {
            anchors: plan.refusedAnchors,
         });
      }

      const changeColumns = {
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      };

      for (const { relationshipId, anchoredText } of plan.changedAnchors) {
         await tx
            .update(relationships)
            .set({ anchoredText, ...changeColumns })
            .where(eq(relationships.id, relationshipId));
      }

      const removed = await tx
         .update(relationships)
         .set({
            // The version this save just made
            anchorRemovedInVersion: sql`(
               SELECT ${entityIndex.version} FROM ${entityIndex}
               WHERE ${entityIndex.id} = ${entityId}
            )`,
            ...changeColumns,
         })
         .where(inArray(relationships.id, plan.anchorRemovedIds))
         .returning({ id: relationships.id, fromId: relationships.fromId });

      const restored = await tx
         .update(relationships)
         .set({ anchorRemovedInVersion: null, ...changeColumns })
         .where(inArray(relationships.id, plan.anchorRestoredIds))
         .returning({ id: relationships.id, fromId: relationships.fromId });

      await recordEvents(tx, [
         ...removed.map(({ id, fromId }): OutboxEvent => ({
            kind: 'relationship.anchor_removed',
            subjectId: id,
            actor,
            payload: { fromId, toId: entityId },
         })),
         ...restored.map(({ id, fromId }): OutboxEvent => ({
            kind: 'relationship.anchor_restored',
            subjectId: id,
            actor,
            payload: { fromId, toId: entityId },
         })),
      ]);

      await removeAnchoredAssociations(tx, {
         relationshipIds: plan.tombstoneIds,
         deletionBatchId,
      });
   },
);

/**
 * Creates the links a save declares, each from the saved entity and held only by
 * its mark. A link an earlier save already created is a replay and writes
 * nothing (matchesMentionedCreate).
 *
 * Throws SynergyError `relationship_not_mentioned` for a link with no mark,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * throws.
 */
async function createMentionedRelationships(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const {
      entityId,
      refs,
      newMentionedRelationships,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const mentionedIds = new Set(
      refs.mentions.map(({ relationshipId }) => relationshipId),
   );
   if (!newMentionedRelationships.every(({ id }) => mentionedIds.has(id))) {
      throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED);
   }

   // One at a time: an id sent twice must find the row its first copy created
   for (const newMentionedRelationship of newMentionedRelationships) {
      const request = { ...newMentionedRelationship, fromId: entityId };
      const result = await createOrReplay({
         find: () => getRelationship(tx, request.id),
         matches: (existing) => matchesMentionedCreate(existing, request),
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
 * Whether the row stored under an anchored link's id is what a repeated save
 * of its target would create (D272): the same live solo or member, pointing at
 * words of the target. The words are not compared: they follow the anchor, so
 * they may have changed since (D304).
 * @param toId The saved entity: the target of every link the save declares
 */
export function matchesAnchoredCreate(
   existing: StoredRelationship,
   toId: string,
   request: CreateAnchoredRelationship,
): boolean {
   const matchesRequest =
      request.role === 'solo'
         ? matchesSolo(existing, { ...request, toId })
         : matchesMember(existing, { ...request, toId });

   return matchesRequest && !pointsAtWholeTarget(existing);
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
