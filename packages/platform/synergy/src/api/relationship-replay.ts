import type { CreateRelationshipRequest } from '../contracts/relationship';
import type { RelationshipRow } from '../repository/relationships';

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
>;

/** A stored list and its live members in position order */
export interface StoredList {
   list: StoredRelationship;
   members: Pick<RelationshipRow, 'id' | 'toId'>[];
}

/** What a repeated solo create asks for, with the type resolved */
export interface SoloCreate {
   fromId: string;
   toId: string;
   type: string;
   label?: string;
}

/**
 * Whether the row stored under a new link's id is what a repeated save of the
 * same content would create (D272): a live solo with the same ends, type and
 * label. `attached` is not compared: the save creates the link with only its
 * mark holding it, and the user may have attached it since. Anything else is
 * `id_in_use`.
 */
export function matchesSoloCreateFromContent(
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

/**
 * Whether the row stored under the request's id is what a repeated solo
 * create would make (D272): the same live solo as from content, and attached.
 * Anything else is `id_in_use`.
 */
export function matchesSoloCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return existing.attached && matchesSoloCreateFromContent(existing, request);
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
   const { list, members } = existing;

   return (
      list.role === 'list' &&
      list.deletedAt === null &&
      list.attached &&
      list.fromId === request.fromId &&
      list.type === request.type &&
      list.label === (request.label ?? null) &&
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
 * target. Its place is the server's choice and it may have moved since, so
 * the place is not compared.
 */
export function matchesMemberCreate(
   existing: StoredRelationship,
   request: Extract<CreateRelationshipRequest, { role: 'member' }>,
): boolean {
   return (
      existing.role === 'member' &&
      existing.deletedAt === null &&
      existing.attached &&
      existing.parentId === request.parentId &&
      existing.toId === request.toId
   );
}
