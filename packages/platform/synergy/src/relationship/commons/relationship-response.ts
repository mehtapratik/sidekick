import type { SynergyContext } from '../../commons/context';
import { decideEntityAvailability } from '../../commons/entities';
import type {
   MemberRelationshipRow,
   RelationshipRow,
   SoloRelationshipRow,
   TargetedRelationshipRow,
} from '../../commons/relationship-row';
import type { EntityAvailability } from '../../entity/commons/contracts/entity-availability';
import type {
   ListRelationship,
   MemberRelationship,
   Relationship,
   SoloRelationship,
} from './contracts/relationship';
import { listEntitiesByIds } from './entities';
import type {
   ListRelationshipDetailRows,
   RelationshipDetailRows,
} from './relationships';

/** Decides the availability of a row's target for one caller */
type TargetAvailabilityDecider = (
   row: TargetedRelationshipRow,
) => EntityAvailability;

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

function toListRelationship(
   row: ListRelationshipDetailRows,
   decideTargetAvailability: TargetAvailabilityDecider,
): ListRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      members: row.members.map((member) =>
         toMemberRelationship(member, decideTargetAvailability(member)),
      ),
   };
}

export function toTargetedRelationship(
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
   context: SynergyContext,
   rows: ReadonlyArray<TargetedRelationshipRow>,
): Promise<TargetAvailabilityDecider> {
   const targets = await listEntitiesByIds(
      context.tx,
      rows.map(({ toId }) => toId),
   );
   const targetsById = new Map(targets.map((target) => [target.id, target]));

   return ({ toId }) =>
      decideEntityAvailability(targetsById.get(toId), context);
}

/**
 * Maps a relationship to the Relationship this caller may see. One query reads
 * its target, or the targets of all members of a list.
 */
export async function readRelationshipBody(
   context: SynergyContext,
   detail: RelationshipDetailRows,
): Promise<Relationship> {
   const decideTargetAvailability = await createTargetAvailabilityDecider(
      context,
      detail.role === 'list' ? detail.members : [detail],
   );

   return detail.role === 'list'
      ? toListRelationship(detail, decideTargetAvailability)
      : toTargetedRelationship(detail, decideTargetAvailability(detail));
}
