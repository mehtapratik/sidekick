import { and, eq, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import {
   requireRelationshipRole,
   toRelationshipRow,
   type ListRelationshipRow,
   type MemberRelationshipRow,
   type RelationshipRow,
   type TargetedRelationshipRow,
} from '../../relationships/repository/relationship-row';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import { SynergyError } from '../../shared/repository/errors';
import { relationships } from '../db-schema/relationships';

/**
 * Reads one relationship by id, live or tombstone, or `undefined` if the user has
 * none with that id. Row-level security hides other users' relationships, so a
 * foreign id and a missing id look the same.
 */
export async function getRelationship(
   tx: RlsTx,
   id: string,
): Promise<RelationshipRow | undefined> {
   const [row] = await tx
      .select()
      .from(relationships)
      .where(eq(relationships.id, id));

   return row && toRelationshipRow(row);
}

/**
 * Reads the live members of a list in position order. `position` is
 * `COLLATE "C"`, so `ORDER BY` sorts the keys in byte order, the order
 * `createRelationshipPositionBetween` makes them in. A list with no live
 * members answers an empty array, and so does an id that is not a list.
 */
export async function listMembers(
   tx: RlsTx,
   listId: string,
): Promise<MemberRelationshipRow[]> {
   const rows = await tx
      .select()
      .from(relationships)
      .where(
         and(
            eq(relationships.parentId, listId),
            isNull(relationships.deletedAt),
         ),
      )
      .orderBy(relationships.position);

   return rows.map((row) => requireRelationshipRole(row, 'member'));
}

/** A list and its live members in position order */
export interface ListRelationshipDetailRows extends ListRelationshipRow {
   members: MemberRelationshipRow[];
}

/** A relationship as the API answers it: a list comes with its live members */
export type RelationshipDetailRows =
   TargetedRelationshipRow | ListRelationshipDetailRows;

/** Reads what a list adds to its row: its live members in position order */
export async function readRelationshipDetail(
   tx: RlsTx,
   relationship: RelationshipRow,
): Promise<RelationshipDetailRows> {
   return relationship.role === 'list'
      ? { ...relationship, members: await listMembers(tx, relationship.id) }
      : relationship;
}

/**
 * Reads one relationship by id, live or tombstone, and for a list its live
 * members in position order. Answers `undefined` like getRelationship.
 */
export async function getRelationshipDetail(
   tx: RlsTx,
   id: string,
): Promise<RelationshipDetailRows | undefined> {
   const relationship = await getRelationship(tx, id);

   return relationship && readRelationshipDetail(tx, relationship);
}

/**
 * Reads one live relationship. Throws SynergyError `not_found` for a relationship that is
 * missing, someone else's or a tombstone: a deleted relationship can't change.
 */
export async function requireLiveRelationship(
   tx: RlsTx,
   relationshipId: string,
): Promise<RelationshipRow> {
   const relationship = await getRelationship(tx, relationshipId);

   if (!relationship || relationship.deletedAt) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return relationship;
}
