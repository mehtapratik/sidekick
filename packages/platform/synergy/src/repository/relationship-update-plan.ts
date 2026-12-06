import type { UpdateLinkRequest } from '../contracts/link';
import type { Actor } from './actor';
import type { OutboxEvent } from './outbox';
import type { RelationshipRow } from './relationships';

const UPDATABLE_FIELDS = ['label', 'type'] as const;

/** A field whose change records `relationship.updated` */
type UpdatableField = (typeof UPDATABLE_FIELDS)[number];

/** What a PATCH will do to one link, decided from the row and the request alone */
export interface RelationshipUpdatePlan {
   /** The link's fields after the update */
   next: Pick<RelationshipRow, 'label' | 'type' | 'attached'>;
   /** Fields that truly changed from its original value in database
    * triggering `relationship.updated` outbox event */
   changedFields: UpdatableField[];
   /** `attached` really changes */
   attachedChanges: boolean;
   /** Nothing changes: write nothing, record nothing (D272) */
   changesNothing: boolean;
   /** The only change is a removal, which needs no entitlement */
   onlyRemoves: boolean;
   /** Link is soft-deleted (tombstoned) if update succeeds */
   becomesTombstone: boolean;
}

/** Decides what a PATCH does, with no database access */
export function createRelationshipUpdatePlan(
   current: RelationshipRow,
   changes: UpdateLinkRequest,
): RelationshipUpdatePlan {
   const next = {
      label: changes.label !== undefined ? changes.label : current.label,
      type: changes.type ?? current.type,
      attached: changes.attached ?? current.attached,
   };
   const changedFields = UPDATABLE_FIELDS.filter(
      (field) => next[field] !== current[field],
   );
   const attachedChanges = next.attached !== current.attached;

   return {
      next,
      changedFields,
      attachedChanges,
      changesNothing: changedFields.length === 0 && !attachedChanges,
      onlyRemoves: changedFields.length === 0 && !next.attached,
      becomesTombstone: attachedChanges && !next.attached && !current.mentioned,
   };
}

/** Who and what the events of one update are about */
export interface RelationshipEventSubject {
   /** The link's id */
   subjectId: string;
   /** Who made the change */
   actor: Actor;
   /** The two entities the link joins */
   ends: { fromId: string; toId: string };
}

/**
 * The events one update records, in order: `updated` when the label or type
 * changes, `attached` or `detached` when the flag changes, and `deleted` when
 * the link becomes a tombstone.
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
