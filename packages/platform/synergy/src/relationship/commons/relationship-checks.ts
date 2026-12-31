import type { RlsTx } from '@sidekick/core/db';

import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { requireLiveEntity, type EntityIndexRow } from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import { wouldCloseCycle, type ReferenceEnds } from './cycle-check';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';

/**
 * Reads both ends of a relationship, which must be live and linkable by the
 * caller. Throws SynergyError `not_found` or `locked` (requireLiveEntity).
 */
export async function requireLiveEnds(
   context: SynergyContext,
   fromId: string,
   toId: string,
): Promise<{ source: EntityIndexRow; target: EntityIndexRow }> {
   const source = await requireLiveEntity(context, fromId);
   const target = await requireLiveEntity(context, toId);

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
export async function requireActiveRelationshipType(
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
export function requireDifferentEnds({ fromId, toId }: ReferenceEnds): void {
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
export async function requireLinkableTarget(
   context: SynergyContext,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
): Promise<EntityIndexRow> {
   requireDifferentEnds(ends);

   const target = await requireLiveEntity(context, ends.toId);

   // Associations may cycle; only a reference can close a loop.
   if (
      relationshipType.kind === 'reference' &&
      (await wouldCloseCycle(context.tx, ends, relationshipType.sourceKey))
   ) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return target;
}
