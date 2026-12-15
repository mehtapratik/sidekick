import { randomUUID } from 'node:crypto';

import { and, desc, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { decideRelationshipState } from '../api/relationship-state';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type {
   MoveRelationshipSnapshotRequest,
   RelationshipDirection,
   UpdateRelationshipRequest,
} from '../contracts/relationship';
import type { RelationshipKind } from '../contracts/relationship-type';
import { entityIndex } from '../db/schema/entity-index';
import { relationshipTypes } from '../db/schema/relationship-types';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { currentUserId, toActorColumns, type Actor } from './actor';
import { wouldCloseCycle } from './cycle-check';
import { getEntity, type EntityIndexRow } from './entities';
import { SynergyError } from './errors';
import { recordEvent, recordEvents, type RelationshipEnds } from './outbox';
import { decideSnapshotMove } from './relationship-snapshot-plan';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';
import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
   type RelationshipUpdatePlan,
} from './relationship-update-plan';

/** A row of relationships, exactly as Drizzle returns it */
export interface RelationshipRow extends InferSelectModel<
   typeof relationships
> {}

/** A row that has a target: a solo or a member. A list row has none. */
export interface TargetedRelationshipRow extends RelationshipRow {
   toId: string;
   toVersion: number;
   toRevision: number;
}

/**
 * Tells whether a row has a target. `relationships_target_check` keeps the
 * three target columns null together, so testing one covers all three.
 */
export function hasTarget(
   row: RelationshipRow,
): row is TargetedRelationshipRow {
   return row.toId !== null;
}

/**
 * Narrows a row to one with a target, for a caller that knows it has one (a
 * query that joined on `to_id`). A row without one is a bug in the caller.
 */
function requireTarget(row: RelationshipRow): TargetedRelationshipRow {
   if (!hasTarget(row)) {
      throw new Error(`Relationship ${row.id} is a list and has no target`);
   }

   return row;
}

/** The entities a row joins, for an outbox payload */
function toRelationshipEnds(row: RelationshipRow): RelationshipEnds {
   return { fromId: row.fromId, toId: row.toId ?? undefined };
}

/**
 * Reads one relationship by id, live or tombstone, or `undefined` if the user has
 * none with that id. Row-level security hides other users' relationships, so a
 * foreign id and a missing id look the same.
 */
export async function getRelationship(
   tx: RlsTx,
   id: string,
): Promise<RelationshipRow | undefined> {
   const [relationship] = await tx
      .select()
      .from(relationships)
      .where(eq(relationships.id, id));

   return relationship;
}

async function requireLiveEnds(
   tx: RlsTx,
   fromId: string,
   toId: string,
   types: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
) {
   const source = await requireLiveEnd(tx, fromId, types, enabledFeatures);
   const target = await requireLiveEnd(tx, toId, types, enabledFeatures);

   return {
      source,
      target,
   };
}

/**
 * Reads one end of a relationship and checks the caller may link it. Throws
 * SynergyError `locked` when the caller lacks the end's entitlement, and
 * `not_found` for an end that is missing, someone else's, deleted or of a
 * type nobody registered.
 */
async function requireLiveEnd(
   tx: RlsTx,
   id: string,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   const entity = await getEntity(tx, id, { includeDeleted: true });
   const relationshipState = decideRelationshipState(
      entity,
      linkableTypes,
      enabledFeatures,
   );

   if (relationshipState === 'locked') {
      throw new SynergyError(SYNERGY_ERROR_CODE.LOCKED);
   }

   if (relationshipState !== 'live' || !entity) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return entity;
}

/**
 * Reads a relationship type a relationship may use. Throws SynergyError `not_found` for a
 * key that is not in the vocabulary and `deprecated_vocabulary` for one that
 * is deprecated.
 */
async function requireActiveRelationshipType(
   tx: RlsTx,
   sourceKey: string,
): Promise<RelationshipTypeRow> {
   const relationshipType = await getRelationshipType(tx, sourceKey);

   if (!relationshipType) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (relationshipType.status === 'deprecated') {
      throw new SynergyError(SYNERGY_ERROR_CODE.DEPRECATED_VOCABULARY);
   }

   return relationshipType;
}

/** What createRelationship needs to create a relationship */
export interface CreateRelationshipPayload {
   /** The relationship's id, generated by the client */
   id: string;
   /** The entity the relationship starts at */
   fromId: string;
   /** The entity the relationship points to */
   toId: string;
   /** A relationship type's source key, such as `violates` */
   type: string;
   /** Optional text that says what the target answers from the source's view */
   label?: string;
   /** Who is creating the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Creates a relationship, held outside the text (`attached`). Under the user lock it
 * checks, in this order: both ends are live and the caller may link them,
 * the type exists and is active, and a reference does not close a loop. It
 * then snapshots the target's version and revision and records the event.
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`
 * or `id_in_use` (the id is taken, by any relationship of any user): the
 * handler decides beforehand whether a repeated create is a replay.
 */
export const createRelationship = withUserLock(
   async function createRelationship(
      tx: RlsTx,
      payload: CreateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const {
         id,
         fromId,
         toId,
         type,
         label,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      const { target } = await requireLiveEnds(
         tx,
         fromId,
         toId,
         linkableTypes,
         enabledFeatures,
      );

      const relationshipType = await requireActiveRelationshipType(tx, type);

      // Associations may cycle; only a reference can close a loop.
      if (
         relationshipType.kind === 'reference' &&
         (await wouldCloseCycle(tx, { fromId, toId }))
      ) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
      }

      const [createdRow] = await tx
         .insert(relationships)
         .values({
            id,
            fromId,
            toId,
            type,
            label,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
            userId: currentUserId,
            attached: true,
            ...toActorColumns(actor),
         })
         .onConflictDoNothing({ target: relationships.id })
         .returning();

      if (!createdRow) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      await recordEvent(tx, {
         subjectId: id,
         actor,
         kind: 'relationship.created',
         payload: {
            ...toRelationshipEnds(createdRow),
            type: createdRow.type,
         },
      });

      return createdRow;
   },
);

/**
 * Reads one live relationship. Throws SynergyError `not_found` for a relationship that is
 * missing, someone else's or a tombstone: a deleted relationship can't change until
 * lesson 11 restores it.
 */
async function requireLiveRelationship(
   tx: RlsTx,
   relationshipId: string,
): Promise<RelationshipRow> {
   const relationship = await getRelationship(tx, relationshipId);

   if (!relationship || relationship.deletedAt) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return relationship;
}

/** The target's counters a reference compares against (lesson 7) */
type SnapshotColumns = Pick<RelationshipRow, 'toVersion' | 'toRevision'>;

/** What requireAllowedChange confirmed about a change */
interface AllowedChange {
   /** The relationship's target, live and unlocked */
   target: EntityIndexRow;
   /** The new relationship type, when the type changes */
   newType: RelationshipTypeRow | undefined;
}

/**
 * Checks a change that adds or changes something:
 * 1) the new type is active,
 * 2) both ends are live and unlocked, and
 * 3) a new reference closes no loop.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
async function requireAllowedChange(
   tx: RlsTx,
   current: RelationshipRow,
   plan: RelationshipUpdatePlan,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<AllowedChange> {
   // Lists can't change until lesson 8's move and delete segment
   const { fromId, toId } = requireTarget(current);
   const typeChanges = plan.changedFields.includes('type');
   const newType = typeChanges
      ? await requireActiveRelationshipType(tx, plan.next.type)
      : undefined;
   const { target } = await requireLiveEnds(
      tx,
      fromId,
      toId,
      linkableTypes,
      enabledFeatures,
   );

   const closesCycle =
      newType?.kind === 'reference' &&
      (await wouldCloseCycle(tx, {
         fromId,
         toId,
      }));
   if (closesCycle) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return { target, newType };
}

/**
 * Reads the snapshot a change moves the relationship to: the target's current
 * version and revision when the relationship turns from an association into a
 * reference, and `undefined` when the snapshot stays. An association never
 * promised the target stays the same; a reference does, so it starts from
 * the target as it is now.
 */
async function readMovedSnapshot(
   tx: RlsTx,
   current: RelationshipRow,
   allowedChange: AllowedChange | undefined,
): Promise<SnapshotColumns | undefined> {
   if (allowedChange?.newType?.kind !== 'reference') {
      return undefined;
   }

   const oldType = await getRelationshipType(tx, current.type);
   const wasAssociation = oldType?.kind === 'association';

   return wasAssociation
      ? {
           toVersion: allowedChange.target.version,
           toRevision: allowedChange.target.revision,
        }
      : undefined;
}

/**
 * The columns that turn a live relationship into a tombstone: when it was deleted,
 * and the batch it belongs to (a restore brings back one whole batch).
 */
function createTombstone() {
   return {
      deletedAt: sql`now()`,
      deletionBatchId: randomUUID(),
   };
}

/** The columns one update writes, from its plan */
function createUpdateColumns(
   plan: RelationshipUpdatePlan,
   snapshot: SnapshotColumns | undefined,
   actor: Actor,
) {
   return {
      ...plan.next,
      ...snapshot,
      ...(plan.becomesTombstone ? createTombstone() : {}),
      updatedAt: sql`now()`,
      ...toActorColumns(actor),
      reason: null,
   };
}

/** What updateRelationship needs to change a relationship */
export interface UpdateRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** The end state of the fields to change; a field left out stays as it is */
   changes: UpdateRelationshipRequest;
   /** Who is changing the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Changes a relationship's label, type or `attached` flag to the end state in
 * `changes` (D272). The plan decides what happens; this function only reads,
 * checks, writes and records:
 *
 * 1. A change that matches the row writes nothing.
 * 2. A change that only removes (`attached: false`) needs no entitlement.
 * 3. Any other change is checked by requireAllowedChange, and a relationship that
 *    becomes a reference may move its snapshot (readMovedSnapshot).
 * 4. A relationship left with neither `attached` nor `mentioned` becomes a tombstone.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, changes, actor, linkableTypes, enabledFeatures } =
         payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const plan = createRelationshipUpdatePlan(current, changes);

      if (plan.changesNothing) {
         return current;
      }

      const allowedChange = plan.onlyRemoves
         ? undefined
         : await requireAllowedChange(
              tx,
              current,
              plan,
              linkableTypes,
              enabledFeatures,
           );
      const snapshot = await readMovedSnapshot(tx, current, allowedChange);

      const updated = requireRow(
         await tx
            .update(relationships)
            .set(createUpdateColumns(plan, snapshot, actor))
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvents(
         tx,
         createRelationshipUpdateEvents(plan, {
            subjectId: relationshipId,
            actor,
            ends: toRelationshipEnds(updated),
         }),
      );

      return updated;
   },
);

/** What moveRelationshipSnapshot needs to move a reference's snapshot */
export interface MoveRelationshipSnapshotPayload {
   /** The id of the reference */
   relationshipId: string;
   /** The target's version and revision the author has seen and confirms */
   requested: MoveRelationshipSnapshotRequest;
   /** Who is confirming */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Moves a reference's snapshot to the target's counters the author confirmed
 * ("the link still holds"). Only the snapshot columns change: no counter moves on
 * either end. decideSnapshotMove decides; this function reads, checks, writes and
 * records:
 *
 * 1. An association has no snapshot to move.
 * 2. Both ends must be live and unlocked, because the write changes a relationship (D281).
 * 3. A request that matches the snapshot writes nothing and records nothing (D272).
 *
 * Throws SynergyError `not_found`, `locked`, `not_a_reference` or `snapshot_outdated`.
 */
export const moveRelationshipSnapshot = withUserLock(
   async function moveRelationshipSnapshot(
      tx: RlsTx,
      payload: MoveRelationshipSnapshotPayload,
   ): Promise<RelationshipRow> {
      const {
         relationshipId,
         requested,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const type = await getRelationshipType(tx, current.type);
      // A list has no target to compare against, so no snapshot
      if (type?.kind !== 'reference' || !hasTarget(current)) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_REFERENCE);
      }

      const { target } = await requireLiveEnds(
         tx,
         current.fromId,
         current.toId,
         linkableTypes,
         enabledFeatures,
      );

      const move = decideSnapshotMove({ requested, current, target });
      if (move === 'outdated') {
         throw new SynergyError(SYNERGY_ERROR_CODE.SNAPSHOT_OUTDATED);
      }
      if (move === 'unchanged') {
         return current;
      }

      const moved = requireRow(
         await tx
            .update(relationships)
            .set({
               toVersion: requested.toVersion,
               toRevision: requested.toRevision,
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.snapshot_moved',
         actor,
         payload: {
            ...toRelationshipEnds(moved),
            from: { version: current.toVersion, revision: current.toRevision },
            to: {
               version: requested.toVersion,
               revision: requested.toRevision,
            },
         },
      });

      return moved;
   },
);

/** What deleteRelationship needs to delete a relationship */
export interface DeleteRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** Who is deleting the relationship */
   actor: Actor;
}

/**
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as
 * they were, so lesson 11 can restore it as it was. Removing needs no
 * entitlement, so neither end is checked. A relationship that is already a tombstone
 * stays as it is and records nothing (D272).
 * Throws SynergyError `not_found` for a relationship that is missing or someone else's.
 */
export const deleteRelationship = withUserLock(
   async function deleteRelationship(
      tx: RlsTx,
      payload: DeleteRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, actor } = payload;

      const current = await getRelationship(tx, relationshipId);
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      const alreadyDeleted = current.deletedAt !== null;
      if (alreadyDeleted) {
         return current;
      }

      const deleted = requireRow(
         await tx
            .update(relationships)
            .set({
               ...createTombstone(),
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.deleted',
         actor,
         payload: toRelationshipEnds(deleted),
      });

      return deleted;
   },
);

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
export interface ListRelationshipsOptions {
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
export interface RelationshipListRow {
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
export async function listRelationships(
   tx: RlsTx,
   options: ListRelationshipsOptions,
): Promise<RelationshipListRow[]> {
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
      relationship: requireTarget(row.relationship),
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
      relationship: requireTarget(row.relationship),
   }));
}
