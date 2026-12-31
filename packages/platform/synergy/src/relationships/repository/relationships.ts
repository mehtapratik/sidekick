import { and, countDistinct, desc, eq, isNull, sql } from 'drizzle-orm';

import { requireRow, type RlsTx } from '@sidekick/core/db';

import { entityIndex } from '../../entities/db/entity-index';
import type { EntityIndexRow } from '../../entities/repository/entities';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import { SynergyError } from '../../shared/repository/errors';
import type { RelationshipDirection } from '../contracts/relationship';
import type { RelationshipKind } from '../contracts/relationship-type';
import { relationshipTypes } from '../db/relationship-types';
import { relationships } from '../db/relationships';
import {
   requireRelationshipRole,
   toRelationshipRow,
   type ListRelationshipRow,
   type MemberRelationshipRow,
   type RelationshipRow,
   type TargetedRelationshipRow,
} from './relationship-row';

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
 * Reads one live relationship, and for a list its live members in position
 * order. Answers `undefined` for a relationship that is missing, someone
 * else's or a tombstone, so the three look the same.
 */
export async function getLiveRelationshipDetail(
   tx: RlsTx,
   id: string,
): Promise<RelationshipDetailRows | undefined> {
   const relationship = await getRelationshipDetail(tx, id);

   return relationship?.deletedAt ? undefined : relationship;
}

/**
 * How many entities hold a live reference to an entity: the entities that
 * superseding it would mark `urgent` (lesson 7), and that block its delete.
 * Associations are left out, and an entity with several references to it
 * counts once.
 */
export async function countReferencers(
   tx: RlsTx,
   entityId: string,
): Promise<number> {
   const { referencers } = requireRow(
      await tx
         .select({ referencers: countDistinct(relationships.fromId) })
         .from(relationships)
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.toId, entityId),
               isNull(relationships.deletedAt),
               eq(relationshipTypes.kind, 'reference'),
            ),
         ),
   );

   return referencers;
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

/**
 * `created_at` cut to milliseconds. Postgres keeps microseconds and a JS
 * `Date` only milliseconds, so a cursor holding a `Date` would otherwise sort
 * a row before itself and show it on two pages.
 */
const createdAtMillisecs = sql`date_trunc('milliseconds', ${relationships.createdAt})`;

/** Where a page starts: just after the relationship the previous page ended on */
export interface RelationshipCursor {
   createdAt: Date;
   id: string;
}

/** Which page of an entity's relationships to read */
export interface GetEntityRelationshipsOptions {
   /** The entity whose relationships to list */
   entityId: string;
   /** `out`: the entity is the source. `in`: the entity is the target. */
   direction: RelationshipDirection;
   /** Only relationships of this relationship type; leave it out for all */
   type?: string;
   /** Only relationships after this one; leave it out for the first page */
   after?: RelationshipCursor;
   /** At most this many rows */
   limit: number;
}

/** A listed relationship with the entity it relates to */
export interface EntityRelationshipRow {
   relationship: TargetedRelationshipRow;
   /** The end that is not the listed entity; its row may be a tombstone */
   relatedEntity: EntityIndexRow;
   /** The kind of the relationship's type: only a reference can be stale */
   kind: RelationshipKind;
}

/**
 * One page of an entity's live relationships, newest first, each with the
 * index row of the related entity and the kind of its type. A deleted related entity
 * still comes back: its row is a tombstone, and the handler shows the relationship
 * as `deleted`. RLS limits both tables to the user's own rows.
 */
export async function getEntityRelationships(
   tx: RlsTx,
   options: GetEntityRelationshipsOptions,
): Promise<EntityRelationshipRow[]> {
   const { entityId, direction, type, after, limit } = options;

   const [ownColumn, relatedColumn] =
      direction === 'out'
         ? [relationships.fromId, relationships.toId]
         : [relationships.toId, relationships.fromId];

   const rows = await tx
      .select({
         relationship: relationships,
         relatedEntity: entityIndex,
         kind: relationshipTypes.kind,
      })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relatedColumn))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(ownColumn, entityId),
            isNull(relationships.deletedAt),
            type === undefined ? undefined : eq(relationships.type, type),
            after === undefined
               ? undefined
               : sql`(${createdAtMillisecs}, ${relationships.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
         ),
      )
      .orderBy(desc(createdAtMillisecs), desc(relationships.id))
      .limit(limit);

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireRelationshipRole(row.relationship, 'solo', 'member'),
   }));
}

/** A live outgoing reference with its target's index row */
export interface OutgoingReferenceRow {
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
