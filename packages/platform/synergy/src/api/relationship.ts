import type { RlsTx } from '@sidekick/core/db';

import type {
   Relationship,
   RelationshipListItem,
} from '../contracts/relationship';
import type { RelationshipState } from '../contracts/relationship-state';
import type { LinkableTypes } from '../registration/linkable-type';
import { listEntitiesByIds, type EntityIndexRow } from '../repository/entities';
import type {
   OutgoingReferenceRow,
   RelationshipListRow,
   RelationshipRow,
} from '../repository/relationships';
import {
   decideRelationshipStaleness,
   type RelationshipRollUpItem,
} from './relationship-staleness';
import { decideRelationshipState } from './relationship-state';

/**
 * Maps a relationships row to the Relationship the API returns. `anchoredText`
 * is content of the target, so a `locked` or `unknown` target leaves it out:
 * those show name, type and status only (D113, D324).
 * @param targetState Left out for a list, which has no target
 */
function toRelationship(
   row: RelationshipRow,
   targetState?: RelationshipState,
): Relationship {
   const showsTargetContent =
      targetState === 'live' || targetState === 'deleted';

   return {
      id: row.id,
      role: row.role,
      fromId: row.fromId,
      toId: row.toId ?? undefined,
      parentId: row.parentId ?? undefined,
      position: row.position ?? undefined,
      type: row.type,
      label: row.label ?? undefined,
      toVersion: row.toVersion ?? undefined,
      toRevision: row.toRevision ?? undefined,
      anchoredText: showsTargetContent
         ? (row.anchoredText ?? undefined)
         : undefined,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Reads the targets of these rows in one query, and answers a function that
 * maps each row to the Relationship this caller may see. For one row, use
 * readRelationshipBody.
 */
export async function createRelationshipMapper(
   tx: RlsTx,
   rows: ReadonlyArray<RelationshipRow>,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<(row: RelationshipRow) => Relationship> {
   const targets = await listEntitiesByIds(
      tx,
      rows.flatMap(({ toId }) => toId ?? []),
   );
   const targetsById = new Map(targets.map((target) => [target.id, target]));

   return (row) =>
      toRelationship(
         row,
         row.toId === null
            ? undefined
            : decideRelationshipState(
                 targetsById.get(row.toId),
                 linkableTypes,
                 enabledFeatures,
              ),
      );
}

/** Reads one row's target and maps the row to the Relationship this caller may see */
export async function readRelationshipBody(
   tx: RlsTx,
   row: RelationshipRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<Relationship> {
   const mapRelationship = await createRelationshipMapper(
      tx,
      [row],
      linkableTypes,
      enabledFeatures,
   );

   return mapRelationship(row);
}

/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its related entity for this caller, that entity's name, type
 * and status (never its content), and the relationship's staleness.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
export function toRelationshipListItem(
   { relationship, relatedEntity, kind }: RelationshipListRow,
   target: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipListItem {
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
      ...toRelationship(relationship, targetState),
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
