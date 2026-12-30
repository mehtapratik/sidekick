import type { RlsTx } from '@sidekick/core/db';

import type {
   EntityRelationship,
   ListRelationship,
   MemberRelationship,
   Relationship,
   RelationshipWithMembers,
   SoloRelationship,
} from '../contracts/relationship';
import type { RelationshipState } from '../contracts/relationship-state';
import type { LinkableTypes } from '../registration/linkable-type';
import { listEntitiesByIds, type EntityIndexRow } from '../repository/entities';
import type {
   ListRelationshipRow,
   MemberRelationshipRow,
   RelationshipRow,
   SoloRelationshipRow,
   TargetedRelationshipRow,
} from '../repository/relationship-row';
import type {
   EntityRelationshipRow,
   OutgoingReferenceRow,
   RelationshipDetailRows,
} from '../repository/relationships';
import {
   decideRelationshipStaleness,
   type RelationshipRollUpItem,
} from './relationship-staleness';
import { decideRelationshipState } from './relationship-state';

/** The fields that every role has */
function toBaseFields(row: RelationshipRow) {
   return {
      id: row.id,
      fromId: row.fromId,
      type: row.type,
      label: row.label ?? undefined,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * The fields of a relationship that has a target. `anchoredText` is content of
 * the target, so a `locked` or `unknown` target leaves it out: those show name,
 * type and status only (D113, D324).
 */
function toTargetFields(
   row: TargetedRelationshipRow,
   targetState: RelationshipState,
) {
   const showsTargetContent =
      targetState === 'live' || targetState === 'deleted';

   return {
      toId: row.toId,
      toVersion: row.toVersion,
      toRevision: row.toRevision,
      anchoredText: showsTargetContent
         ? (row.anchoredText ?? undefined)
         : undefined,
   };
}

function toSoloRelationship(
   row: SoloRelationshipRow,
   targetState: RelationshipState,
): SoloRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      ...toTargetFields(row, targetState),
   };
}

function toMemberRelationship(
   row: MemberRelationshipRow,
   targetState: RelationshipState,
): MemberRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      ...toTargetFields(row, targetState),
      parentId: row.parentId,
      position: row.position,
   };
}

function toListRelationship(row: ListRelationshipRow): ListRelationship {
   return { role: row.role, ...toBaseFields(row) };
}

function toTargetedRelationship(
   row: TargetedRelationshipRow,
   targetState: RelationshipState,
): SoloRelationship | MemberRelationship {
   return row.role === 'member'
      ? toMemberRelationship(row, targetState)
      : toSoloRelationship(row, targetState);
}

/**
 * Reads the targets of these rows in one query, and answers a function that
 * decides the state of a row's target for this caller.
 */
async function createTargetStateDecider(
   tx: RlsTx,
   rows: ReadonlyArray<TargetedRelationshipRow>,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<(row: TargetedRelationshipRow) => RelationshipState> {
   const targets = await listEntitiesByIds(
      tx,
      rows.map(({ toId }) => toId),
   );
   const targetsById = new Map(targets.map((target) => [target.id, target]));

   return ({ toId }) =>
      decideRelationshipState(
         targetsById.get(toId),
         linkableTypes,
         enabledFeatures,
      );
}

/**
 * Reads one row's target and maps the row to the Relationship this caller may
 * see. A list comes without its members: for those, use
 * readRelationshipDetailBody.
 */
export async function readRelationshipBody(
   tx: RlsTx,
   row: RelationshipRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<Relationship> {
   if (row.role === 'list') {
      return toListRelationship(row);
   }

   const decideTargetState = await createTargetStateDecider(
      tx,
      [row],
      linkableTypes,
      enabledFeatures,
   );

   return toTargetedRelationship(row, decideTargetState(row));
}

/**
 * Like readRelationshipBody, and a list comes with its members in position
 * order. One query reads the targets of all of them.
 */
export async function readRelationshipDetailBody(
   tx: RlsTx,
   detail: RelationshipDetailRows,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<RelationshipWithMembers> {
   const decideTargetState = await createTargetStateDecider(
      tx,
      detail.role === 'list' ? detail.members : [detail],
      linkableTypes,
      enabledFeatures,
   );

   return detail.role === 'list'
      ? {
           ...toListRelationship(detail),
           members: detail.members.map((member) =>
              toMemberRelationship(member, decideTargetState(member)),
           ),
        }
      : toTargetedRelationship(detail, decideTargetState(detail));
}

/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its related entity for this caller, that entity's name, type
 * and status (never its content), and the relationship's staleness.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
export function toEntityRelationship(
   { relationship, relatedEntity, kind }: EntityRelationshipRow,
   target: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): EntityRelationship {
   // Decided for the target, which for `direction=in` is not the related entity
   const targetState = decideRelationshipState(
      target,
      linkableTypes,
      enabledFeatures,
   );
   const staleness = decideRelationshipStaleness({
      kind,
      state: targetState,
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
      target,
   });
   return {
      ...toTargetedRelationship(relationship, targetState),
      state: decideRelationshipState(
         relatedEntity,
         linkableTypes,
         enabledFeatures,
      ),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
      },
   };
}

/** The dynamic segments of `/api/synergy/relationships/[id]` */
export interface RelationshipRouteParams {
   id: string;
}

/**
 * Maps an outgoing reference to what `decideRollUp` reads: its id and its
 * staleness, decided in the same order as a list item (state, then marks).
 */
export function toRollUpItem(
   { relationship, target }: OutgoingReferenceRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipRollUpItem {
   return {
      id: relationship.id,
      ...decideRelationshipStaleness({
         // listOutgoingReferences returns references only
         kind: 'reference',
         state: decideRelationshipState(target, linkableTypes, enabledFeatures),
         snapshot: {
            version: relationship.toVersion,
            revision: relationship.toRevision,
         },
         isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
         target,
      }),
   };
}
