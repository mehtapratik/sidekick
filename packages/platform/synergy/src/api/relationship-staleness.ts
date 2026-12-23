import type { EntityStatus } from '../contracts/entity';
import type {
   RelationshipAttentionLevel,
   RelationshipMark,
   RelationshipRollUp,
} from '../contracts/relationship-marks';
import type { RelationshipState } from '../contracts/relationship-state';
import type { RelationshipKind } from '../contracts/relationship-type';

/** An entity's two content counters */
export interface Counter {
   version: number;
   revision: number;
}

/** What `decideRelationshipStaleness` reads */
export interface RelationshipStalenessInput {
   kind: RelationshipKind;
   // Already decided by `decideRelationshipState`
   state: RelationshipState;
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

/** The relationship states in which a reader may learn what happened to the target */
const RELATIONSHIP_STATES_TO_MARK: ReadonlyArray<RelationshipState> = [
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
   const { kind, state: relationshipState, target } = input;

   if (
      kind !== 'reference' ||
      !RELATIONSHIP_STATES_TO_MARK.includes(relationshipState)
   ) {
      return {};
   }

   const mark = decideMark(input);
   const attention = decideAttention(mark, target.status, relationshipState);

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
   relationshipState: RelationshipState,
): RelationshipAttentionLevel | undefined {
   if (
      mark === 'anchor_removed' ||
      mark === 'changed' ||
      relationshipState === 'deleted' ||
      ENTITY_STATUSES_TO_MARK_URGENT.includes(targetStatus)
   ) {
      return 'urgent';
   }

   return mark === 'edited' ? 'standard' : undefined;
}

/** One outgoing reference as the roll-up reads it */
export interface RelationshipRollUpItem extends RelationshipStaleness {
   id: string;
}

/** Attention levels, strongest first: the roll-up takes the first one any reference has */
const ATTENTION_STRONGEST_FIRST: ReadonlyArray<RelationshipAttentionLevel> = [
   'urgent',
   'standard',
];

/**
 * Rolls the staleness of an entity's outgoing references up into one answer:
 * the strongest attention among them, and the references at that level. Pure.
 * @param items The entity's live outgoing references, each already decided
 */
export function decideRollUp(
   items: ReadonlyArray<RelationshipRollUpItem>,
): RelationshipRollUp {
   const attention = ATTENTION_STRONGEST_FIRST.find((level) =>
      items.some((item) => item.attention === level),
   );

   if (!attention) {
      return { relationshipIds: [] };
   }

   const relationshipIds = items
      .filter((item) => item.attention === attention)
      .map((item) => item.id);

   return { attention, relationshipIds };
}
