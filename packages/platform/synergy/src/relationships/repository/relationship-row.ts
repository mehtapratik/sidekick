import type { InferSelectModel } from 'drizzle-orm';

import type { RelationshipEnds } from '../../outbox/repository/outbox';
import type { RelationshipRole } from '../../relationship/commons/contracts/relationship';
import type { relationships } from '../../relationship/db-schema/relationships';

/** A row of relationships as Drizzle returns it: the columns of every role, so most can be null */
export interface FlatRelationshipRow extends InferSelectModel<
   typeof relationships
> {}

/** The row of a solo: one link from a source to a target */
export interface SoloRelationshipRow extends FlatRelationshipRow {
   role: 'solo';
   toId: string;
   toVersion: number;
   toRevision: number;
   parentId: null;
   position: null;
}

/** The row of a member: a link with a target, its list and its place in that list */
export interface MemberRelationshipRow extends FlatRelationshipRow {
   role: 'member';
   toId: string;
   toVersion: number;
   toRevision: number;
   parentId: string;
   position: string;
}

/** The row of a list: it has members, and no target of its own */
export interface ListRelationshipRow extends FlatRelationshipRow {
   role: 'list';
   toId: null;
   toVersion: null;
   toRevision: null;
   parentId: null;
   position: null;
}

/** A row that has a target: a solo or a member */
export type TargetedRelationshipRow =
   SoloRelationshipRow | MemberRelationshipRow;

/** A row of relationships. Its `role` says which columns it has (D331). */
export type RelationshipRow = TargetedRelationshipRow | ListRelationshipRow;

const areAllNull = (columns: unknown[]) =>
   columns.every((column) => column === null);

const isNoneNull = (columns: unknown[]) =>
   columns.every((column) => column !== null);

/**
 * Tells whether a row has the columns of its role and no column of another
 * role. The table enforces the same with `relationships_target_check` and
 * `relationships_member_check`.
 */
function hasColumnsOfRole(row: FlatRelationshipRow): row is RelationshipRow {
   const target = [row.toId, row.toVersion, row.toRevision];
   const placeInList = [row.parentId, row.position];

   switch (row.role) {
      case 'solo':
         return isNoneNull(target) && areAllNull(placeInList);
      case 'member':
         return isNoneNull(target) && isNoneNull(placeInList);
      case 'list':
         return areAllNull(target) && areAllNull(placeInList);
   }
}

/**
 * Narrows a row to the shape of its role, as it leaves the database. The
 * table's CHECK constraints guarantee that shape, so a row that does not have
 * it is a bug.
 */
export function toRelationshipRow(row: FlatRelationshipRow): RelationshipRow {
   if (!hasColumnsOfRole(row)) {
      throw new Error(
         `Relationship ${row.id} does not have the columns of a ${row.role}`,
      );
   }

   return row;
}

function hasRole<Role extends RelationshipRole>(
   row: RelationshipRow,
   roles: ReadonlyArray<Role>,
): row is Extract<RelationshipRow, { role: Role }> {
   return roles.some((role) => role === row.role);
}

/**
 * Narrows a row to the roles that the caller's query or insert can give it.
 * Any other role is a bug in the caller, so it throws.
 */
export function requireRelationshipRole<Role extends RelationshipRole>(
   row: FlatRelationshipRow,
   ...roles: Role[]
): Extract<RelationshipRow, { role: Role }> {
   const relationship = toRelationshipRow(row);
   if (!hasRole(relationship, roles)) {
      throw new Error(
         `Relationship ${row.id} is a ${row.role}, not a ${roles.join(' or a ')}`,
      );
   }

   return relationship;
}

/** The entities a row joins, for an outbox payload */
export function toRelationshipEnds(row: FlatRelationshipRow): RelationshipEnds {
   return { fromId: row.fromId, toId: row.toId ?? undefined };
}
