import { and, eq, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { EntityIndexRow } from '../../entities/repository/entities';
import { decideEntityAvailability } from '../../entities/repository/entity-availability';
import type {
   RelationshipAttentionLevel,
   RelationshipRollUp,
} from '../../relationship/commons/contracts/relationship-marks';
import { relationshipTypes } from '../../relationship/db-schema/relationship-types';
import { relationships } from '../../relationship/db-schema/relationships';
import {
   decideRelationshipStaleness,
   type RelationshipStaleness,
} from '../../relationships/api/relationship-staleness';
import {
   requireRelationshipRole,
   type TargetedRelationshipRow,
} from '../../relationships/repository/relationship-row';
import type { LinkableTypes } from '../../shared/linkable-type';
import { entityIndex } from '../db-schema/entity-index';

/** A live outgoing reference with its target's index row */
interface OutgoingReferenceRow {
   relationship: TargetedRelationshipRow;
   /** The target's index row; it may be a tombstone */
   target: EntityIndexRow;
}

/**
 * Every live reference from an entity, each with its target's index row, in
 * one statement on `relationships_from_id_idx`. Associations are left out:
 * only a reference can be stale. A deleted target still comes back (its
 * tombstone), because a deleted target calls for attention. Oldest first.
 * RLS limits all three tables to the user's own rows.
 */
export async function listOutgoingReferences(
   tx: RlsTx,
   entityId: string,
): Promise<OutgoingReferenceRow[]> {
   const rows = await tx
      .select({ relationship: relationships, target: entityIndex })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relationships.toId))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(relationships.fromId, entityId),
            isNull(relationships.deletedAt),
            eq(relationshipTypes.kind, 'reference'),
         ),
      )
      // A stable order keeps the roll-up's ids, and so the ETag, the same
      // from one read to the next
      .orderBy(relationships.createdAt, relationships.id);

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireRelationshipRole(row.relationship, 'solo', 'member'),
   }));
}

/** One outgoing reference as the roll-up reads it */
interface RelationshipRollUpItem extends RelationshipStaleness {
   id: string;
}

/** Attention levels, strongest first: the roll-up takes the first one any reference has */
const ATTENTION_STRONGEST_FIRST: ReadonlyArray<RelationshipAttentionLevel> = [
   'urgent',
   'standard',
];

/**
 * Rolls the staleness of an entity's outgoing references up into one answer:
 * the strongest attention among them, and the references at that level. Pure.
 * @param items The entity's live outgoing references, each already decided
 */
export function decideRollUp(
   items: ReadonlyArray<RelationshipRollUpItem>,
): RelationshipRollUp {
   const attention = ATTENTION_STRONGEST_FIRST.find((level) =>
      items.some((item) => item.attention === level),
   );

   if (!attention) {
      return { relationshipIds: [] };
   }

   const relationshipIds = items
      .filter((item) => item.attention === attention)
      .map((item) => item.id);

   return { attention, relationshipIds };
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
