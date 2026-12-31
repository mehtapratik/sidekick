import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import {
   requireLiveEntity,
   type EntityIndexRow,
} from '../entities/repository/entities';
import {
   recordEvents,
   RELATIONSHIP_UPDATED_FIELDS,
   type OutboxEvent,
   type RelationshipEnds,
   type RelationshipUpdatedField,
} from '../outbox/repository/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
   type RelationshipRow,
} from '../relationships/repository/relationship-row';
import { createTombstone } from '../relationships/repository/remove-relationships';
import { identifyActor } from '../shared/api/actor';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import { toActorColumns, type Actor } from '../shared/repository/actor';
import { SynergyError } from '../shared/repository/errors';
import {
   updateRelationshipRequestSchema,
   type UpdateRelationshipRequest,
} from './commons/contracts/relationship';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './commons/contracts/relationship-type';
import { wouldCloseCycle } from './commons/cycle-check';
import {
   requireActiveRelationshipType,
   requireLiveEnds,
} from './commons/relationship-checks';
import {
   createRelationshipPositionBetween,
   findRelationshipNeighbourPositions,
   type RelationshipMemberPosition,
} from './commons/relationship-positions';
import {
   completeRelationshipRemoval,
   isRelationshipUnheld,
} from './commons/relationship-removal';
import {
   readRelationshipBody,
   type RelationshipRouteParams,
} from './commons/relationship-response';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './commons/relationship-types';
import {
   listMembers,
   readRelationshipDetail,
   requireLiveRelationship,
   type RelationshipDetailRows,
} from './commons/relationships';
import { relationships } from './db-schema/relationships';

/**
 * `PATCH /api/synergy/relationships/:id` with the end state of `label`, `type` or
 * `attached` (D272): answers 200 with the relationship after the change, a list
 * with its live members. A repeat that changes nothing answers the same
 * relationship and writes nothing. Another user's id, a deleted relationship and
 * an id that never existed all answer 404. The route gives it the registry's map
 * of linkable types.
 */
export function createUpdateRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleUpdateRelationship({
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
         updateRelationshipRequestSchema,
      );
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const row = await updateRelationship(tx, {
            relationshipId: id,
            changes: parsed.data,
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

/** What updateRelationship needs to change a relationship */
interface UpdateRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** The end state of the fields to change; a field left out stays as it is */
   changes: UpdateRelationshipRequest;
   /** Who is changing the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Changes a relationship's label, type, `attached` flag or, for a member, its
 * place in its list to the end state in `changes` (D272). The plan decides what
 * happens; this function only reads, checks, writes and records:
 *
 * 1. A change that matches the row writes nothing.
 * 2. A change that only removes (`attached: false`) or only moves a member needs
 *    no entitlement: neither changes an end.
 * 3. Any other change is checked by requireAllowedChange, and a relationship that
 *    becomes a reference may move its snapshot (readMovedSnapshot).
 * 4. A relationship left with neither `attached` nor `mentioned` becomes a tombstone.
 * 5. When it was its source's last live `superseded-by`, the source is active again.
 *
 * Answers the relationship after the change, and a list with its live members.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `not_a_member` or `type_fixed`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipDetailRows> {
      const { relationshipId, changes, actor, linkableTypes, enabledFeatures } =
         payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const plan = createRelationshipUpdatePlan(
         current,
         changes,
         await readMovedPosition(tx, current, changes),
      );

      if (plan.retypesFixedType) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TYPE_FIXED);
      }
      if (plan.changesNothing) {
         return readRelationshipDetail(tx, current);
      }

      const allowedChange =
         plan.onlyRemoves || plan.onlyMoves
            ? undefined
            : await requireAllowedChange(
                 tx,
                 current,
                 plan,
                 linkableTypes,
                 enabledFeatures,
              );
      const snapshot = await readMovedSnapshot(tx, current, allowedChange);

      const updatedRow = requireRow(
         await tx
            .update(relationships)
            .set(createUpdateColumns(plan, snapshot, actor))
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );
      const updated = toRelationshipRow(updatedRow);

      await recordEvents(
         tx,
         createRelationshipUpdateEvents(plan, {
            subjectId: relationshipId,
            actor,
            ends: toRelationshipEnds(updated),
         }),
      );

      if (plan.becomesTombstone) {
         await completeRelationshipRemoval(tx, { removed: updated, actor });
      }

      return readRelationshipDetail(tx, updated);
   },
);

/** What a PATCH will do to one relationship, decided from the row and the request alone */
interface RelationshipUpdatePlan {
   /** The relationship's fields after the update */
   next: Pick<
      RelationshipRow,
      'label' | 'type' | 'attached' | 'mentioned' | 'position'
   >;
   /** Fields that truly changed from its original value in database
    * triggering `relationship.updated` outbox event */
   changedFields: RelationshipUpdatedField[];
   /** `attached` really changes */
   attachedChanges: boolean;
   /** Nothing changes: write nothing, record nothing (D272) */
   changesNothing: boolean;
   /** The only change is a removal, which needs no entitlement */
   onlyRemoves: boolean;
   /** The only change is a member's place in its list, which changes no end */
   onlyMoves: boolean;
   /**
    * The request changes a type that must not change: a list's or a member's
    * (the members copy the list's type), or to or from `superseded-by` (only
    * creating and removing that link moves the source's status)
    */
   retypesFixedType: boolean;
   /** Relationship is soft-deleted (tombstoned) if update succeeds */
   becomesTombstone: boolean;
}

/**
 * Decides what a PATCH does, with no database access.
 *
 * @param movedPosition - The key the member has after the move, from
 * `createMovedRelationshipPosition`; `undefined` when the request does not move it.
 */
export function createRelationshipUpdatePlan(
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
   movedPosition?: string,
): RelationshipUpdatePlan {
   const next = {
      label: changes.label !== undefined ? changes.label : current.label,
      type: changes.type ?? current.type,
      attached: changes.attached ?? current.attached,
      // Only a save of the source's content writes `mentioned` (D291)
      mentioned: current.mentioned,
      position: movedPosition ?? current.position,
   };
   const changedFields = RELATIONSHIP_UPDATED_FIELDS.filter(
      (field) => next[field] !== current[field],
   );
   const attachedChanges = next.attached !== current.attached;
   const typeChanges = changedFields.includes('type');
   const touchesSupersede = [current.type, next.type].includes(
      SUPERSEDED_BY_RELATIONSHIP_TYPE,
   );
   const changesNothing = changedFields.length === 0 && !attachedChanges;

   return {
      next,
      changedFields,
      attachedChanges,
      changesNothing,
      onlyRemoves: changedFields.length === 0 && !next.attached,
      becomesTombstone: attachedChanges && isRelationshipUnheld(next),
      onlyMoves:
         changedFields.length === 1 &&
         changedFields[0] === 'position' &&
         !attachedChanges,
      retypesFixedType:
         typeChanges && (current.role !== 'solo' || touchesSupersede),
   };
}

/**
 * Reads the key a member has after the move in `changes`, or `undefined` when
 * the request moves nothing. Throws SynergyError `not_a_member` when the row is
 * not a member of a list, or when `after` is not one of that list's live members.
 */
async function readMovedPosition(
   tx: RlsTx,
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
): Promise<string | undefined> {
   if (changes.after === undefined) {
      return undefined;
   }

   const moved =
      current.role === 'member'
         ? createMovedRelationshipPosition(
              await listMembers(tx, current.parentId),
              current.id,
              changes.after,
           )
         : undefined;
   if (moved === undefined) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   return moved;
}

/**
 * Finds the key a member has after a move. The member goes right after `insertAfterId`
 * (`null`: first). A member that already sits there keeps its key, so a repeated
 * move writes nothing (D272). Answers `undefined` when `memberId` or
 * `insertAfterId` is not in `members`.
 *
 * @param members - The list's live members, in position order, the moved one included.
 */
export function createMovedRelationshipPosition(
   members: ReadonlyArray<RelationshipMemberPosition>,
   memberId: string,
   insertAfterId: string | null,
): string | undefined {
   const moved = members.find((member) => member.id === memberId);
   if (!moved) {
      return undefined;
   }

   const currentPosition = moved.position;
   // "After itself" is the place it already has
   if (insertAfterId === memberId) {
      return currentPosition;
   }

   const others = members.filter((member) => member.id !== memberId);
   const neighbours = findRelationshipNeighbourPositions(others, insertAfterId);
   if (!neighbours) {
      return undefined;
   }

   const { before, after } = neighbours;

   const [
      isFirstInPosition,
      isLastInPosition,
      isAlreadyPositionedBefore,
      isAlreadyPositionedAfter,
   ] = [
      !before,
      !after,
      !!before && before < currentPosition,
      !!after && after > currentPosition,
   ];
   const isAlreadyInRightPosition =
      (isFirstInPosition || isAlreadyPositionedBefore) &&
      (isLastInPosition || isAlreadyPositionedAfter);

   return isAlreadyInRightPosition
      ? currentPosition
      : createRelationshipPositionBetween(before, after);
}

/** What requireAllowedChange confirmed about a change */
interface AllowedChange {
   /** The relationship's target, live and unlocked; a list has none */
   target: EntityIndexRow | undefined;
   /** The new relationship type, when the type changes */
   newType: RelationshipTypeRow | undefined;
}

/**
 * Checks a change that adds or changes something:
 * 1) the new type is active,
 * 2) both ends are live and unlocked, and
 * 3) a new reference closes no loop.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
async function requireAllowedChange(
   tx: RlsTx,
   current: RelationshipRow,
   plan: RelationshipUpdatePlan,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<AllowedChange> {
   // A list has no target: only its source can be checked
   if (current.role === 'list') {
      await requireLiveEntity(
         tx,
         current.fromId,
         linkableTypes,
         enabledFeatures,
      );
      return { target: undefined, newType: undefined };
   }

   const { fromId, toId } = current;
   const typeChanges = plan.changedFields.includes('type');
   const newType = typeChanges
      ? await requireActiveRelationshipType(tx, plan.next.type)
      : undefined;
   const { target } = await requireLiveEnds(
      tx,
      fromId,
      toId,
      linkableTypes,
      enabledFeatures,
   );

   const closesCycle =
      newType?.kind === 'reference' &&
      (await wouldCloseCycle(
         tx,
         {
            fromId,
            toId,
         },
         newType.sourceKey,
      ));
   if (closesCycle) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return { target, newType };
}

/** The target's counters a reference compares against (lesson 7) */
type SnapshotColumns = Pick<RelationshipRow, 'toVersion' | 'toRevision'>;

/**
 * Reads the snapshot a change moves the relationship to: the target's current
 * version and revision when the relationship turns from an association into a
 * reference, and `undefined` when the snapshot stays. An association never
 * promised the target stays the same; a reference does, so it starts from
 * the target as it is now.
 */
async function readMovedSnapshot(
   tx: RlsTx,
   current: RelationshipRow,
   allowedChange: AllowedChange | undefined,
): Promise<SnapshotColumns | undefined> {
   if (allowedChange?.newType?.kind !== 'reference' || !allowedChange.target) {
      return undefined;
   }

   const oldType = await getRelationshipType(tx, current.type);
   const wasAssociation = oldType?.kind === 'association';

   return wasAssociation
      ? {
           toVersion: allowedChange.target.version,
           toRevision: allowedChange.target.revision,
        }
      : undefined;
}

/** The columns one update writes, from its plan */
function createUpdateColumns(
   plan: RelationshipUpdatePlan,
   snapshot: SnapshotColumns | undefined,
   actor: Actor,
) {
   return {
      ...plan.next,
      ...snapshot,
      ...(plan.becomesTombstone ? createTombstone(randomUUID()) : {}),
      updatedAt: sql`now()`,
      ...toActorColumns(actor),
      reason: null,
   };
}

/** Who and what the events of one update are about */
interface RelationshipEventSubject {
   /** The relationship's id */
   subjectId: string;
   /** Who made the change */
   actor: Actor;
   /** The two entities the relationship joins */
   ends: RelationshipEnds;
}

/**
 * The events one update records, in order: `updated` when the label or type
 * changes, `attached` or `detached` when the flag changes, and `deleted` when
 * the relationship becomes a tombstone.
 */
export function createRelationshipUpdateEvents(
   plan: RelationshipUpdatePlan,
   { subjectId, actor, ends }: RelationshipEventSubject,
): OutboxEvent[] {
   // Each candidate event with the rule that decides whether it happens
   const candidates: ReadonlyArray<[boolean, OutboxEvent]> = [
      [
         plan.changedFields.length > 0,
         {
            subjectId,
            actor,
            kind: 'relationship.updated',
            payload: { ...ends, fields: plan.changedFields },
         },
      ],
      [
         plan.attachedChanges,
         {
            subjectId,
            actor,
            kind: plan.next.attached
               ? 'relationship.attached'
               : 'relationship.detached',
            payload: ends,
         },
      ],
      [
         plan.becomesTombstone,
         { subjectId, actor, kind: 'relationship.deleted', payload: ends },
      ],
   ];

   return candidates.filter(([happens]) => happens).map(([, event]) => event);
}
