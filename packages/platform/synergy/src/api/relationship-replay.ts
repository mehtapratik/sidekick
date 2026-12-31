import type {
   CreateAnchoredRelationship,
   CreateRelationshipRequest,
} from '../contracts/relationship';
import type {
   MemberRelationshipRow,
   RelationshipRow,
} from '../repository/relationship-row';
import type { ListRelationshipDetailRows } from '../repository/relationships';

/** The fields of a stored row that decide whether a repeated create replays */
type StoredRelationship = Pick<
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

/** The fields of a stored list, and of its live members in position order, that decide the same */
export interface StoredList extends Pick<
   ListRelationshipDetailRows,
   'deletedAt' | 'attached' | 'fromId' | 'type' | 'label'
> {
   members: Pick<MemberRelationshipRow, 'id' | 'toId'>[];
}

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
function matchesSolo(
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
function matchesMember(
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

function pointsAtWholeTarget(existing: StoredRelationship): boolean {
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

/**
 * Whether the row stored under an anchored link's id is what a repeated save
 * of its target would create (D272): the same live solo or member, pointing at
 * words of the target. The words are not compared: they follow the anchor, so
 * they may have changed since (D304).
 * @param toId The saved entity: the target of every link the save declares
 */
export function matchesAnchoredCreate(
   existing: StoredRelationship,
   toId: string,
   request: CreateAnchoredRelationship,
): boolean {
   const matchesRequest =
      request.role === 'solo'
         ? matchesSolo(existing, { ...request, toId })
         : matchesMember(existing, { ...request, toId });

   return matchesRequest && !pointsAtWholeTarget(existing);
}

/**
 * Whether the row stored under the request's id is what a repeated solo
 * create would make (D272): the same live solo as a mentioned create, and attached.
 * Anything else is `id_in_use`.
 */
export function matchesSoloCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return existing.attached && matchesMentionedCreate(existing, request);
}

/**
 * Whether the stored list is what a repeated list create would make (D272):
 * a live, attached list with the same source, type and label, and live
 * members that are the request's members, in the request's order. A list
 * whose members changed since is not a replay.
 */
export function matchesListCreate(
   existing: StoredList,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): boolean {
   const { members } = existing;

   return (
      existing.deletedAt === null &&
      existing.attached &&
      existing.fromId === request.fromId &&
      existing.type === request.type &&
      existing.label === (request.label ?? null) &&
      members.length === request.members.length &&
      members.every(
         (member, index) =>
            member.id === request.members[index]?.id &&
            member.toId === request.members[index]?.toId,
      )
   );
}

/**
 * Whether the row stored under the request's id is what a repeated member
 * create would make (D272): a live member of the same list with the same
 * whole target. Its place is the server's choice and it may have moved since,
 * so the place is not compared.
 */
export function matchesMemberCreate(
   existing: StoredRelationship,
   request: MemberCreate,
): boolean {
   return matchesMember(existing, request) && pointsAtWholeTarget(existing);
}
