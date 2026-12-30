import type { RlsTx } from '@sidekick/core/db';

import type { EntityAvailability } from '../contracts/entity-availability';
import type {
   EntityRelationship,
   ListRelationship,
   MemberRelationship,
   Relationship,
   RelationshipWithMembers,
   SoloRelationship,
} from '../contracts/relationship';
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
import { decideEntityAvailability } from './entity-availability';
import {
   decideRelationshipStaleness,
   type RelationshipRollUpItem,
} from './relationship-staleness';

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
   targetAvailability: EntityAvailability,
) {
   const showsTargetContent =
      targetAvailability === 'live' || targetAvailability === 'deleted';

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
   targetAvailability: EntityAvailability,
): SoloRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      ...toTargetFields(row, targetAvailability),
   };
}

function toMemberRelationship(
   row: MemberRelationshipRow,
   targetAvailability: EntityAvailability,
): MemberRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      ...toTargetFields(row, targetAvailability),
      parentId: row.parentId,
      position: row.position,
   };
}

function toListRelationship(row: ListRelationshipRow): ListRelationship {
   return { role: row.role, ...toBaseFields(row) };
}

function toTargetedRelationship(
   row: TargetedRelationshipRow,
   targetAvailability: EntityAvailability,
): SoloRelationship | MemberRelationship {
   return row.role === 'member'
      ? toMemberRelationship(row, targetAvailability)
      : toSoloRelationship(row, targetAvailability);
}

/**
 * Reads the targets of these rows in one query, and answers a function that
 * decides the availability of a row's target to this caller.
 */
async function createTargetAvailabilityDecider(
   tx: RlsTx,
   rows: ReadonlyArray<TargetedRelationshipRow>,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<(row: TargetedRelationshipRow) => EntityAvailability> {
   const targets = await listEntitiesByIds(
      tx,
      rows.map(({ toId }) => toId),
   );
   const targetsById = new Map(targets.map((target) => [target.id, target]));

   return ({ toId }) =>
      decideEntityAvailability(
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

   const decideTargetAvailability = await createTargetAvailabilityDecider(
      tx,
      [row],
      linkableTypes,
      enabledFeatures,
   );

   return toTargetedRelationship(row, decideTargetAvailability(row));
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
   const decideTargetAvailability = await createTargetAvailabilityDecider(
      tx,
      detail.role === 'list' ? detail.members : [detail],
      linkableTypes,
      enabledFeatures,
   );

   return detail.role === 'list'
      ? {
           ...toListRelationship(detail),
           members: detail.members.map((member) =>
              toMemberRelationship(member, decideTargetAvailability(member)),
           ),
        }
      : toTargetedRelationship(detail, decideTargetAvailability(detail));
}

/**
 * Maps a listed relationship to the item the API returns: the relationship, its
 * staleness, and its related entity: name, type, status and availability to
 * this caller, never its content.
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
   const targetAvailability = decideEntityAvailability(
      target,
      linkableTypes,
      enabledFeatures,
   );
   const staleness = decideRelationshipStaleness({
      kind,
      targetAvailability,
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
      target,
   });
   return {
      ...toTargetedRelationship(relationship, targetAvailability),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
         availability: decideEntityAvailability(
            relatedEntity,
            linkableTypes,
            enabledFeatures,
         ),
      },
   };
}

/** The dynamic segments of `/api/synergy/relationships/[id]` */
export interface RelationshipRouteParams {
   id: string;
}

/**
 * Maps an outgoing reference to what `decideRollUp` reads: its id and its
 * staleness, decided in the same order as a list item (availability, then marks).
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
         targetAvailability: decideEntityAvailability(
            target,
            linkableTypes,
            enabledFeatures,
         ),
         snapshot: {
            version: relationship.toVersion,
            revision: relationship.toRevision,
         },
         isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
         target,
      }),
   };
}
