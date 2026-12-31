import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { toActorColumns, type Actor } from '../commons/actor';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import type { LinkableTypes } from '../commons/linkable-type';
import { recordEvent } from '../commons/outbox';
import {
   requireRelationshipRole,
   toRelationshipEnds,
   type TargetedRelationshipRow,
} from '../commons/relationship-row';
import type { Relationship } from './commons/contracts/relationship';
import { requireLiveEnds } from './commons/relationship-checks';
import { readRelationshipBody } from './commons/relationship-response';
import { getRelationshipType } from './commons/relationship-types';
import { requireLiveRelationship } from './commons/relationships';
import { relationships } from './db-schema/relationships';

const moveRelationshipSnapshotRequestSchema = z.object({
   toVersion: z.int().min(1),
   toRevision: z.int().min(0),
});

/** The body of `PATCH /api/synergy/relationships/:id/snapshot` */
interface MoveRelationshipSnapshotRequest extends z.infer<
   typeof moveRelationshipSnapshotRequestSchema
> {}

/**
 * `PATCH /api/synergy/relationships/:id/snapshot` with the target's `toVersion` and
 * `toRevision` the author has seen: moves the reference's snapshot there and answers
 * 200 with the relationship. A repeat that matches the snapshot answers the same
 * relationship and writes nothing (D272). An association answers 422
 * `not_a_reference`, and a target that has moved past the counters answers 409
 * `snapshot_outdated`.
 */
export const moveRelationshipSnapshotEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: moveRelationshipSnapshotRequestSchema,
   async handle({
      context,
      params: { id },
      body: requested,
   }): Promise<Relationship> {
      const { tx, linkableTypes, enabledFeatures, actor } = context;
      const row = await moveRelationshipSnapshot(tx, {
         relationshipId: id,
         requested,
         actor,
         linkableTypes,
         enabledFeatures,
      });

      return readRelationshipBody(tx, row, linkableTypes, enabledFeatures);
   },
});

/** What moveRelationshipSnapshot needs to move a reference's snapshot */
interface MoveRelationshipSnapshotPayload {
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
const moveRelationshipSnapshot = withUserLock(
   async function moveRelationshipSnapshot(
      tx: RlsTx,
      payload: MoveRelationshipSnapshotPayload,
   ): Promise<TargetedRelationshipRow> {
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
      if (type?.kind !== 'reference' || current.role === 'list') {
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

      return requireRelationshipRole(moved, 'solo', 'member');
   },
);

/** A reference's snapshot: the target's counters it was last confirmed against */
interface SnapshotCounters {
   toVersion: number;
   toRevision: number;
}

/** What decideSnapshotMove reads */
interface SnapshotMoveInput {
   /** The counters the author confirmed, from the request */
   requested: SnapshotCounters;
   /** The relationship's snapshot now */
   current: SnapshotCounters;
   /** The target's counters now */
   target: { version: number; revision: number };
}

/** What `PATCH .../snapshot` does with one request */
type SnapshotMove = 'move' | 'unchanged' | 'outdated';

/**
 * Decides what a snapshot request does, with no database access:
 * 1. `outdated`: the target is no longer at the counters the author saw.
 * 2. `unchanged`: the snapshot already holds them, so a repeat writes nothing (D272).
 * 3. `move`: the snapshot moves to them.
 */
export function decideSnapshotMove({
   requested,
   current,
   target,
}: SnapshotMoveInput): SnapshotMove {
   const targetMoved =
      requested.toVersion !== target.version ||
      requested.toRevision !== target.revision;
   if (targetMoved) {
      return 'outdated';
   }

   const alreadyThere =
      requested.toVersion === current.toVersion &&
      requested.toRevision === current.toRevision;

   return alreadyThere ? 'unchanged' : 'move';
}
