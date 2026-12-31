import type { RelationshipRow } from '../../relationships/repository/relationship-row';

/** The fields of a stored row that decide whether a repeated create replays */
export type StoredRelationship = Pick<
   RelationshipRow,
   | 'role'
   | 'deletedAt'
   | 'attached'
   | 'fromId'
   | 'toId'
   | 'parentId'
   | 'type'
   | 'label'
   | 'anchoredText'
>;

/** What a repeated solo create asks for, with the type resolved */
export interface SoloCreate {
   fromId: string;
   toId: string;
   type: string;
   label?: string;
}

/** What a repeated member create asks for */
export interface MemberCreate {
   parentId: string;
   toId: string;
}

// A live solo with the same ends, type and label, whatever it points at in
// its target and whatever holds it
export function matchesSolo(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return (
      existing.role === 'solo' &&
      existing.deletedAt === null &&
      existing.fromId === request.fromId &&
      existing.toId === request.toId &&
      existing.type === request.type &&
      existing.label === (request.label ?? null)
   );
}

// A live member of the same list with the same target, whatever it points at
// in its target
export function matchesMember(
   existing: StoredRelationship,
   request: MemberCreate,
): boolean {
   return (
      existing.role === 'member' &&
      existing.deletedAt === null &&
      existing.attached &&
      existing.parentId === request.parentId &&
      existing.toId === request.toId
   );
}

export function pointsAtWholeTarget(existing: StoredRelationship): boolean {
   return existing.anchoredText === null;
}

/**
 * Whether the row stored under a new link's id is what a repeated save of the
 * same content would create (D272): a live solo to the whole target, with the
 * same ends, type and label. `attached` is not compared: the save creates the
 * link with only its mark holding it, and the user may have attached it since.
 * Anything else is `id_in_use`.
 */
export function matchesMentionedCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return matchesSolo(existing, request) && pointsAtWholeTarget(existing);
}
