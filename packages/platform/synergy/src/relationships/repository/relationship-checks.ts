import type { RlsTx } from '@sidekick/core/db';

import {
   requireLiveEntity,
   type EntityIndexRow,
} from '../../entities/repository/entities';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import { SynergyError } from '../../shared/repository/errors';
import { wouldCloseCycle, type ReferenceEnds } from './cycle-check';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';

export async function requireLiveEnds(
   tx: RlsTx,
   fromId: string,
   toId: string,
   types: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<{ source: EntityIndexRow; target: EntityIndexRow }> {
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
