import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import {
   requireLiveEntity,
   type EntityIndexRow,
} from '../../entities/repository/entities';
import { recordEvents } from '../../outbox/repository/outbox';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { toActorColumns, type Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import type { UpdateRelationshipRequest } from '../contracts/relationship';
import { relationships } from '../db/relationships';
import { wouldCloseCycle } from './cycle-check';
import {
   requireActiveRelationshipType,
   requireLiveEnds,
} from './relationship-checks';
import { createMovedRelationshipPosition } from './relationship-list-neighbours';
import {
   toRelationshipEnds,
   toRelationshipRow,
   type RelationshipRow,
} from './relationship-row';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';
import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
   type RelationshipUpdatePlan,
} from './relationship-update-plan';
import {
   listMembers,
   readRelationshipDetail,
   requireLiveRelationship,
   type RelationshipDetailRows,
} from './relationships';
import {
   completeRelationshipRemoval,
   createTombstone,
} from './remove-relationships';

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
   if (current.role === 'list') {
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
      current.role === 'member'
         ? createMovedRelationshipPosition(
              await listMembers(tx, current.parentId),
              current.id,
              changes.after,
           )
         : undefined;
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
 * Answers the relationship after the change, and a list with its live members.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `not_a_member` or `type_fixed`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipDetailRows> {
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
         return readRelationshipDetail(tx, current);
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

      const updatedRow = requireRow(
         await tx
            .update(relationships)
            .set(createUpdateColumns(plan, snapshot, actor))
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );
      const updated = toRelationshipRow(updatedRow);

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

      return readRelationshipDetail(tx, updated);
   },
);
