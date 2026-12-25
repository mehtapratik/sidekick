import { randomUUID } from 'node:crypto';

import {
   and,
   countDistinct,
   desc,
   eq,
   inArray,
   isNull,
   sql,
   type InferSelectModel,
} from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type {
   MoveRelationshipSnapshotRequest,
   RelationshipDirection,
   UpdateRelationshipRequest,
} from '../contracts/relationship';
import {
   SUPERSEDED_BY_RELATIONSHIP_TYPE,
   type RelationshipKind,
} from '../contracts/relationship-type';
import { entityIndex } from '../db/schema/entity-index';
import { relationshipTypes } from '../db/schema/relationship-types';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { currentUserId, toActorColumns, type Actor } from './actor';
import { wouldCloseCycle, type ReferenceEnds } from './cycle-check';
import {
   markEntityActive,
   markEntitySuperseded,
   requireLiveEntity,
   type EntityIndexRow,
} from './entities';
import { SynergyError } from './errors';
import {
   recordEvent,
   recordEvents,
   type OutboxEvent,
   type RelationshipEnds,
} from './outbox';
import {
   createMovedRelationshipPosition,
   findRelationshipNeighbourPositions,
} from './relationship-list-neighbours';
import {
   createRelationshipPositionBetween,
   createRelationshipPositions,
} from './relationship-positions';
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
   role: Exclude<RelationshipRow['role'], 'list'>;
   toId: string;
   toVersion: number;
   toRevision: number;
}

/** A member of a list: a row with a target that also has its list and its place in it */
export interface MemberRelationshipRow extends TargetedRelationshipRow {
   parentId: string;
   position: string;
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

/**
 * Narrows a row to a member, for a caller that knows it has one (a query on
 * `parent_id`). `relationships_member_check` gives every member a list and a
 * position, so a row without them is a bug in the caller.
 */
function requireMember(row: RelationshipRow): MemberRelationshipRow {
   const { parentId, position } = row;
   if (parentId === null || position === null) {
      throw new Error(`Relationship ${row.id} is not a member of a list`);
   }

   return { ...requireTarget(row), parentId, position };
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

   return rows.map(requireMember);
}

/** A live relationship, with its live members when it is a list */
export interface RelationshipDetailRows {
   relationship: RelationshipRow;
   /** In position order; left out for a solo and for a member */
   members?: MemberRelationshipRow[];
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
   const relationship = await getRelationship(tx, id);
   if (!relationship || relationship.deletedAt) {
      return undefined;
   }

   return relationship.role === 'list'
      ? { relationship, members: await listMembers(tx, id) }
      : { relationship };
}

async function requireLiveEnds(
   tx: RlsTx,
   fromId: string,
   toId: string,
   types: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
) {
   const source = await requireLiveEntity(tx, fromId, types, enabledFeatures);
   const target = await requireLiveEntity(tx, toId, types, enabledFeatures);

   return {
      source,
      target,
   };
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

/** Throws SynergyError `self_relationship` for a link from an entity to itself (D303) */
function requireDifferentEnds({ fromId, toId }: ReferenceEnds): void {
   if (fromId === toId) {
      throw new SynergyError(SYNERGY_ERROR_CODE.SELF_RELATIONSHIP);
   }
}

/**
 * Checks the target of a member about to be created: it is not the list's own
 * source, the entity is live and the caller may link it, and a member of a
 * reference list closes no loop. Returns the target's index row, which the
 * member snapshots.
 * Throws SynergyError `self_relationship`, `not_found`, `locked` or `cycle`.
 */
async function requireLinkableTarget(
   tx: RlsTx,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   requireDifferentEnds(ends);

   const target = await requireLiveEntity(
      tx,
      ends.toId,
      linkableTypes,
      enabledFeatures,
   );

   // Associations may cycle; only a reference can close a loop.
   if (
      relationshipType.kind === 'reference' &&
      (await wouldCloseCycle(tx, ends, relationshipType.sourceKey))
   ) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return target;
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
   /** The words of the target the relationship points at; left out, it points at the whole target */
   anchoredText?: string;
   /** For `superseded-by`: the user has seen how many entities reference the source */
   confirm?: boolean;
   /** What keeps the new relationship live: attached by the user, or mentioned in the source's content */
   holder: 'attached' | 'mentioned';
   /** Who is creating the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Creates a relationship with one holder, `attached` or `mentioned`. Under the user
 * lock it checks, in this order: the ends are two entities, both are live and the
 * caller may link them, the type exists and is active, and a reference does not
 * close a loop. It then snapshots the target's version and revision and records
 * the event.
 *
 * The first `superseded-by` from an entity that is not superseded yet waits for
 * `confirm`, then marks that entity superseded in the same transaction.
 *
 * Throws SynergyError `self_relationship`, `not_found`, `locked`,
 * `deprecated_vocabulary`, `cycle`, `confirmation_required` (with
 * `referencedBy`) or `id_in_use` (the id is taken, by any relationship of any
 * user): the handler decides beforehand whether a repeated create is a replay.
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
         anchoredText,
         confirm,
         holder,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      requireDifferentEnds({ fromId, toId });

      const { source, target } = await requireLiveEnds(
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
         (await wouldCloseCycle(tx, { fromId, toId }, type))
      ) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
      }

      const startsSupersede =
         type === SUPERSEDED_BY_RELATIONSHIP_TYPE &&
         source.status !== 'superseded';
      if (startsSupersede && !confirm) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
            referencedBy: await countReferencers(tx, fromId),
         });
      }

      const [createdRow] = await tx
         .insert(relationships)
         .values({
            id,
            fromId,
            toId,
            type,
            label,
            anchoredText,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
            userId: currentUserId,
            attached: holder === 'attached',
            mentioned: holder === 'mentioned',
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

      if (startsSupersede) {
         await markEntitySuperseded(tx, { id: fromId, actor });
      }

      return createdRow;
   },
);

/** One member of a new list: the member's id and the entity it points to */
export interface NewRelationshipMember {
   /** The member's id, generated by the client */
   id: string;
   /** The entity the member points to */
   toId: string;
}

/** What createRelationshipList needs to create a list with its members */
export interface CreateRelationshipListPayload {
   /** The list's id, generated by the client */
   id: string;
   /** The entity every member starts at */
   fromId: string;
   /** A relationship type's source key; every member gets it too */
   type: string;
   /** Optional text that says what the list answers from the source's view */
   label?: string;
   /** The members, in the order the list keeps them */
   members: ReadonlyArray<NewRelationshipMember>;
   /** Who is creating the list */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/** A list row and its live members in position order */
export interface RelationshipListRows {
   list: RelationshipRow;
   members: MemberRelationshipRow[];
}

/**
 * Creates a list and its members in one transaction. Under the user lock it
 * checks, in this order: the source is live and the caller may link it, the
 * type exists and is active, and then each member's target in request order
 * (requireLinkableTarget). The first failure throws and D268 rolls back
 * every row. It then inserts:
 *
 * 1. The list row: `attached`, no target.
 * 2. The members, each a complete edge with the list's `fromId` and `type`,
 *    its own target and snapshot, and a key from createRelationshipPositions.
 *
 * and records one `relationship.created` per row, the list first.
 * Throws SynergyError `self_relationship`, `not_found`, `locked`,
 * `deprecated_vocabulary`, `cycle` or `id_in_use` (any id of the request is
 * taken): the handler decides beforehand whether a repeated create is a replay.
 */
export const createRelationshipList = withUserLock(
   async function createRelationshipList(
      tx: RlsTx,
      payload: CreateRelationshipListPayload,
   ): Promise<RelationshipListRows> {
      const {
         id,
         fromId,
         type,
         label,
         members,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      await requireLiveEntity(tx, fromId, linkableTypes, enabledFeatures);
      const relationshipType = await requireActiveRelationshipType(tx, type);

      // Each member with the target counters it snapshots
      const checkedMembers: Pick<
         typeof relationships.$inferInsert,
         'id' | 'toId' | 'toVersion' | 'toRevision'
      >[] = [];
      for (const { id: memberId, toId } of members) {
         const target = await requireLinkableTarget(
            tx,
            { fromId, toId },
            relationshipType,
            linkableTypes,
            enabledFeatures,
         );
         checkedMembers.push({
            id: memberId,
            toId,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
         });
      }

      const [list] = await tx
         .insert(relationships)
         .values({
            id,
            role: 'list',
            fromId,
            type,
            label,
            userId: currentUserId,
            attached: true,
            ...toActorColumns(actor),
         })
         .onConflictDoNothing({ target: relationships.id })
         .returning();

      // TIL - `onConflictDoNothing` part in above query will fail silently on conflict of primary key/unique key.
      // all other errors are thrown. this makes the assumption safe that !list is only possible
      // if there was key conflict
      if (!list) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      const positions = createRelationshipPositions(members.length);
      const insertedMembers = await tx
         .insert(relationships)
         .values(
            checkedMembers.map((member, index) => ({
               ...member,
               role: 'member' as const,
               fromId,
               parentId: id,
               // A missing key would fail relationships_member_check
               position: positions[index],
               type,
               userId: currentUserId,
               attached: true,
               ...toActorColumns(actor),
            })),
         )
         .onConflictDoNothing({ target: relationships.id })
         .returning({ id: relationships.id });

      if (insertedMembers.length !== members.length) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      // NOTE: we could have the same data from `insertedMembers` but in principle,
      // INSERT query will follow VALUES but SQL does not promise it. Additional,
      // overhead of SELECT query will ensure that values were stored and we read
      // stored values as opposed to supplied values.
      const storedMembers = await listMembers(tx, id);
      const events: OutboxEvent[] = [list, ...storedMembers].map((row) => ({
         subjectId: row.id,
         actor,
         kind: 'relationship.created',
         payload: { ...toRelationshipEnds(row), type: row.type },
      }));
      await recordEvents(tx, events);

      return { list, members: storedMembers };
   },
);

/** What addListMember needs to add one member to a list */
export interface AddListMemberPayload {
   /** The member's id, generated by the client */
   id: string;
   /** The list to add to */
   parentId: string;
   /** The entity the member points to */
   toId: string;
   /** The words of the target the member points at; left out, it points at the whole target */
   anchoredText?: string;
   /** Where to put it: left out, last; `null`, first; a member's id, right after it */
   after?: string | null;
   /** Who is adding the member */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Adds one member to a live list, as a complete edge with the list's `fromId`
 * and `type`. Under the user lock it checks, in this order: the list is live,
 * and a list; the source may be linked; the type is still active; the target
 * (requireLinkableTarget); and `after` is one of the list's live members.
 * It then writes one row, with a key between its two neighbours, and records
 * `relationship.created`. No other member changes.
 * Throws SynergyError `not_found` (also for a deleted list or someone else's),
 * `not_a_list`, `self_relationship`, `locked`, `deprecated_vocabulary`,
 * `cycle`, `not_a_member` or `id_in_use`: the handler decides beforehand
 * whether a repeated create is a replay.
 */
export const addListMember = withUserLock(async function addListMember(
   tx: RlsTx,
   payload: AddListMemberPayload,
): Promise<MemberRelationshipRow> {
   const {
      id,
      parentId,
      toId,
      anchoredText,
      after,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const list = await requireLiveRelationship(tx, parentId);
   if (list.role !== 'list') {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_LIST);
   }

   const { fromId, type } = list;
   await requireLiveEntity(tx, fromId, linkableTypes, enabledFeatures);
   const relationshipType = await requireActiveRelationshipType(tx, type);
   const target = await requireLinkableTarget(
      tx,
      { fromId, toId },
      relationshipType,
      linkableTypes,
      enabledFeatures,
   );

   const neighbours = findRelationshipNeighbourPositions(
      await listMembers(tx, parentId),
      after,
   );
   if (!neighbours) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   const [row] = await tx
      .insert(relationships)
      .values({
         id,
         role: 'member',
         fromId,
         toId,
         parentId,
         position: createRelationshipPositionBetween(
            neighbours.before,
            neighbours.after,
         ),
         type,
         anchoredText,
         // What "the target changed since" compares against
         toVersion: target.version,
         toRevision: target.revision,
         userId: currentUserId,
         attached: true,
         ...toActorColumns(actor),
      })
      .onConflictDoNothing({ target: relationships.id })
      .returning();

   if (!row) {
      throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
   }

   await recordEvent(tx, {
      subjectId: id,
      actor,
      kind: 'relationship.created',
      payload: { ...toRelationshipEnds(row), type },
   });

   return requireMember(row);
});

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
   /** The relationship's target, live and unlocked; a list has none */
   target: EntityIndexRow | undefined;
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
   // A list has no target: only its source can be checked
   if (!hasTarget(current)) {
      await requireLiveEntity(
         tx,
         current.fromId,
         linkableTypes,
         enabledFeatures,
      );
      return { target: undefined, newType: undefined };
   }

   const { fromId, toId } = current;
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
      (await wouldCloseCycle(
         tx,
         {
            fromId,
            toId,
         },
         newType.sourceKey,
      ));
   if (closesCycle) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return { target, newType };
}

/**
 * Reads the key a member has after the move in `changes`, or `undefined` when
 * the request moves nothing. Throws SynergyError `not_a_member` when the row is
 * not a member of a list, or when `after` is not one of that list's live members.
 */
async function readMovedPosition(
   tx: RlsTx,
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
): Promise<string | undefined> {
   if (changes.after === undefined) {
      return undefined;
   }

   const moved =
      current.parentId === null
         ? undefined
         : createMovedRelationshipPosition(
              await listMembers(tx, current.parentId),
              current.id,
              changes.after,
           );
   if (moved === undefined) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   return moved;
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
   if (allowedChange?.newType?.kind !== 'reference' || !allowedChange.target) {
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
function createTombstone(deletionBatchId: string) {
   return {
      deletedAt: sql`now()`,
      deletionBatchId,
   };
}

/** What deleteListMembers needs to delete the members of a deleted list */
interface DeleteListMembersPayload {
   /** The list, already a tombstone */
   list: RelationshipRow;
   /** Who deleted the list */
   actor: Actor;
}

/**
 * Tombstones the live members of a deleted list, under the list's own deletion
 * batch (a restore brings back one whole batch), and records one
 * `relationship.deleted` for each. A list with no live members writes nothing.
 * It takes the user lock like every write; the caller holds it already, so
 * taking it again waits for nothing.
 */
const deleteListMembers = withUserLock(async function deleteListMembers(
   tx: RlsTx,
   payload: DeleteListMembersPayload,
): Promise<void> {
   const { list, actor } = payload;
   const deletedMembers = await tx
      .update(relationships)
      .set({
         deletedAt: list.deletedAt,
         deletionBatchId: list.deletionBatchId,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(relationships.parentId, list.id),
            isNull(relationships.deletedAt),
         ),
      )
      .returning();

   await recordEvents(
      tx,
      deletedMembers.map((member) => ({
         subjectId: member.id,
         actor,
         kind: 'relationship.deleted',
         payload: toRelationshipEnds(member),
      })),
   );
});

/**
 * Runs after a relationship becomes a tombstone. When it was its source's last
 * live `superseded-by`, marks the source active again (decision 8); anything
 * else changes nothing.
 */
async function markSourceActiveIfLastSupersedeRemoved(
   tx: RlsTx,
   removed: RelationshipRow,
   actor: Actor,
): Promise<void> {
   if (removed.type !== SUPERSEDED_BY_RELATIONSHIP_TYPE) {
      return;
   }

   const [liveSupersede] = await tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, removed.fromId),
            eq(relationships.type, SUPERSEDED_BY_RELATIONSHIP_TYPE),
            isNull(relationships.deletedAt),
         ),
      )
      .limit(1);

   if (!liveSupersede) {
      await markEntityActive(tx, { id: removed.fromId, actor });
   }
}

/** What completeRelationshipRemoval needs to finish one removal */
interface CompleteRelationshipRemovalPayload {
   /** The relationship, already a tombstone */
   removed: RelationshipRow;
   /** Who removed it */
   actor: Actor;
}

/**
 * Finishes every removal the same way, whichever write made the tombstone
 * (a DELETE, a PATCH that detaches, a save that drops the last mark):
 *
 * 1. A list takes its live members with it, in its deletion batch.
 * 2. The source's last live `superseded-by` gone marks the source active again.
 *
 * It takes the user lock like every write; the caller holds it already.
 */
const completeRelationshipRemoval = withUserLock(
   async function completeRelationshipRemoval(
      tx: RlsTx,
      payload: CompleteRelationshipRemovalPayload,
   ): Promise<void> {
      const { removed, actor } = payload;

      if (removed.role === 'list') {
         await deleteListMembers(tx, { list: removed, actor });
      }

      await markSourceActiveIfLastSupersedeRemoved(tx, removed, actor);
   },
);

/** What removeUnheldRelationships needs */
export interface RemoveUnheldRelationshipsPayload {
   /** The live relationships a save left with neither `attached` nor `mentioned` */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
   /** Who saved */
   actor: Actor;
}

/**
 * Tombstones the relationships a save of their source left unheld: the content
 * no longer mentions them and nothing attaches them. One statement writes the
 * flag and the tombstone together, because `relationships_live_check` refuses a
 * live row with neither holder. They share the save's deletion batch (decision
 * 8), a list's members join it, and each removal finishes like a DELETE's.
 */
export const removeUnheldRelationships = withUserLock(
   async function removeUnheldRelationships(
      tx: RlsTx,
      payload: RemoveUnheldRelationshipsPayload,
   ): Promise<void> {
      const { relationshipIds, deletionBatchId, actor } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            mentioned: false,
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(tx, {
            removed: relationship,
            actor,
         });
      }
   },
);

/** What removeAnchoredAssociations needs */
export interface RemoveAnchoredAssociationsPayload {
   /** The live associations whose anchor the target's save dropped */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
}

/** The system removes these: the target's author changed words, and deleted no link */
const ANCHOR_REMOVED_ACTOR: Actor = { kind: 'system' };

/**
 * Tombstones the associations whose anchored words a save of their target
 * dropped (D302). `attached` and `mentioned` stay as they were, because the
 * source did not change. Each source's `updated_at` moves, and nothing else of
 * the source, so that its readers see that a link is gone.
 */
export const removeAnchoredAssociations = withUserLock(
   async function removeAnchoredAssociations(
      tx: RlsTx,
      payload: RemoveAnchoredAssociationsPayload,
   ): Promise<void> {
      const { relationshipIds, deletionBatchId } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(ANCHOR_REMOVED_ACTOR),
            reason: 'anchor_removed',
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();

      await tx
         .update(entityIndex)
         .set({ updatedAt: sql`now()` })
         .where(
            and(
               inArray(
                  entityIndex.id,
                  removed.map(({ fromId }) => fromId),
               ),
               isNull(entityIndex.deletedAt),
            ),
         );

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor: ANCHOR_REMOVED_ACTOR,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(tx, {
            removed: relationship,
            actor: ANCHOR_REMOVED_ACTOR,
         });
      }
   },
);

/** What removeOutgoingRelationships needs */
export interface RemoveOutgoingRelationshipsPayload {
   /** The deleted entity */
   entityId: string;
   /** Who deleted the entity */
   actor: Actor;
}

/**
 * Tombstones every live relationship from a deleted entity in one batch. A
 * list and its members share the source, so one UPDATE covers them all.
 * `attached` and `mentioned` stay as they were, because the content did not
 * change. The entity's status stays too, so this does not finish each removal
 * with completeRelationshipRemoval: a deleted entity never becomes active again.
 */
export const removeOutgoingRelationships = withUserLock(
   async function removeOutgoingRelationships(
      tx: RlsTx,
      payload: RemoveOutgoingRelationshipsPayload,
   ): Promise<void> {
      const { entityId, actor } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            ...createTombstone(randomUUID()),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: 'entity_deleted',
         })
         .where(
            and(
               eq(relationships.fromId, entityId),
               isNull(relationships.deletedAt),
            ),
         )
         .returning();

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );
   },
);

/** The columns one update writes, from its plan */
function createUpdateColumns(
   plan: RelationshipUpdatePlan,
   snapshot: SnapshotColumns | undefined,
   actor: Actor,
) {
   return {
      ...plan.next,
      ...snapshot,
      ...(plan.becomesTombstone ? createTombstone(randomUUID()) : {}),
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
 * Changes a relationship's label, type, `attached` flag or, for a member, its
 * place in its list to the end state in `changes` (D272). The plan decides what
 * happens; this function only reads, checks, writes and records:
 *
 * 1. A change that matches the row writes nothing.
 * 2. A change that only removes (`attached: false`) or only moves a member needs
 *    no entitlement: neither changes an end.
 * 3. Any other change is checked by requireAllowedChange, and a relationship that
 *    becomes a reference may move its snapshot (readMovedSnapshot).
 * 4. A relationship left with neither `attached` nor `mentioned` becomes a tombstone.
 * 5. When it was its source's last live `superseded-by`, the source is active again.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `not_a_member` or `type_fixed`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, changes, actor, linkableTypes, enabledFeatures } =
         payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const plan = createRelationshipUpdatePlan(
         current,
         changes,
         await readMovedPosition(tx, current, changes),
      );

      if (plan.retypesFixedType) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TYPE_FIXED);
      }
      if (plan.changesNothing) {
         return current;
      }

      const allowedChange =
         plan.onlyRemoves || plan.onlyMoves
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

      if (plan.becomesTombstone) {
         await completeRelationshipRemoval(tx, { removed: updated, actor });
      }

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
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as they were,
 * so lesson 11 can restore it as it was. A list takes its live members with it, under
 * the same deletion batch (deleteListMembers). Removing needs no entitlement, so neither
 * end is checked. The last live `superseded-by` from an entity marks that entity active
 * again. A relationship that is already a tombstone stays as it is and records
 * nothing (D272).
 *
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
               ...createTombstone(randomUUID()),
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

      await completeRelationshipRemoval(tx, { removed: deleted, actor });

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
