import {
   RELATIONSHIP_UPDATED_FIELDS,
   type OutboxEvent,
   type RelationshipEnds,
   type RelationshipUpdatedField,
} from '../../outbox/repository/outbox';
import type { Actor } from '../../shared/repository/actor';
import type { UpdateRelationshipRequest } from '../contracts/relationship';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from '../contracts/relationship-type';
import type { RelationshipRow } from './relationship-row';

/** What a PATCH will do to one relationship, decided from the row and the request alone */
export interface RelationshipUpdatePlan {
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
 * True when nothing holds the relationship any more: no field or panel attaches
 * it, and its source's content does not mention it. Such a row must become a
 * tombstone (`relationships_live_check`). Every write that can drop a holder
 * (a PATCH, a save) checks the row's state after the write with this one rule.
 */
export function isRelationshipUnheld(
   next: Pick<RelationshipRow, 'attached' | 'mentioned'>,
): boolean {
   return !next.attached && !next.mentioned;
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

/** Who and what the events of one update are about */
export interface RelationshipEventSubject {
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
