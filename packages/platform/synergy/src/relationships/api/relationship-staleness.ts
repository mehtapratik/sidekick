import type { EntityStatus } from '../../entity/commons/contracts/entity';
import type { EntityAvailability } from '../../entity/commons/contracts/entity-availability';
import type {
   RelationshipAttentionLevel,
   RelationshipMark,
} from '../../relationship/commons/contracts/relationship-marks';
import type { RelationshipKind } from '../../relationship/commons/contracts/relationship-type';

/** An entity's two content counters */
interface Counter {
   version: number;
   revision: number;
}

/** What `decideRelationshipStaleness` reads */
export interface RelationshipStalenessInput {
   kind: RelationshipKind;
   // Already decided by `decideEntityAvailability`
   targetAvailability: EntityAvailability;
   // The reference's `to_version` and `to_revision`
   snapshot: Counter;
   // Whether a new version of the target removed the words it points at
   isAnchorRemoved: boolean;
   // The target's index row
   target: Counter & { status: EntityStatus };
}

/** A relationship's marks: what moved, and how loudly to show it */
export interface RelationshipStaleness {
   mark?: RelationshipMark;
   attention?: RelationshipAttentionLevel;
}

/** The availabilities in which a reader may learn what happened to the target */
const ENTITY_AVAILABILITIES_TO_MARK: ReadonlyArray<EntityAvailability> = [
   'live',
   'deleted',
];

/** Target statuses that call for attention whatever the counters say */
const ENTITY_STATUSES_TO_MARK_URGENT: ReadonlyArray<EntityStatus> = [
   'deprecated',
   'superseded',
];

/**
 * Decides a relationship's mark and attention by comparing its snapshot with
 * the target's current counters. Pure: no database. A removed anchor wins over
 * both counters. The two counters are independent (a version save keeps
 * `revision`), so the version is checked first and `changed` wins over `edited`.
 *
 * An association, and a `locked` or `unknown` target, get no marks: an urgent dot
 * on a locked target would tell the caller it changed or was deleted.
 */
export function decideRelationshipStaleness(
   input: RelationshipStalenessInput,
): RelationshipStaleness {
   const { kind, targetAvailability, target } = input;

   if (
      kind !== 'reference' ||
      !ENTITY_AVAILABILITIES_TO_MARK.includes(targetAvailability)
   ) {
      return {};
   }

   const mark = decideMark(input);
   const attention = decideAttention(mark, target.status, targetAvailability);

   return {
      mark,
      attention,
   };
}

function decideMark({
   isAnchorRemoved,
   snapshot,
   target,
}: RelationshipStalenessInput): RelationshipMark | undefined {
   if (isAnchorRemoved) {
      return 'anchor_removed';
   }
   if (target.version > snapshot.version) {
      return 'changed';
   }

   return target.revision > snapshot.revision ? 'edited' : undefined;
}

function decideAttention(
   mark: RelationshipMark | undefined,
   targetStatus: EntityStatus,
   targetAvailability: EntityAvailability,
): RelationshipAttentionLevel | undefined {
   if (
      mark === 'anchor_removed' ||
      mark === 'changed' ||
      targetAvailability === 'deleted' ||
      ENTITY_STATUSES_TO_MARK_URGENT.includes(targetStatus)
   ) {
      return 'urgent';
   }

   return mark === 'edited' ? 'standard' : undefined;
}
