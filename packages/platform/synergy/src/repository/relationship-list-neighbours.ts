import { createRelationshipPositionBetween } from './relationship-positions';

/** A live member of a list: its id and its place in the list */
export interface RelationshipMemberPosition {
   id: string;
   position: string;
}

/** The two keys a new key goes between; an end of the list has no neighbour */
export interface RelationshipNeighbourPositions {
   before: string | undefined;
   after: string | undefined;
}

/**
 * Finds the keys of the two members a new member goes between when it is
 * inserted after the member `insertAfterId`: `..., [that member], NEW, [next member], ...`.
 * Answers `undefined` when `insertAfterId` is an id that is not in `members`.
 *
 * @param members - The list's live members, in position order.
 * @param insertAfterId - A member's id: insert right after it. `null`: insert
 * first. `undefined`: insert last.
 */
export function findRelationshipNeighbourPositions(
   members: ReadonlyArray<RelationshipMemberPosition>,
   insertAfterId: string | null | undefined,
): RelationshipNeighbourPositions | undefined {
   // `undefined` = insert new relationship member row as last item
   if (insertAfterId === undefined) {
      return { before: members.at(-1)?.position, after: undefined };
   }

   // `null` = insert new relationship member row as first item
   if (insertAfterId === null) {
      return { before: undefined, after: members.at(0)?.position };
   }

   const index = members.findIndex((member) => member.id === insertAfterId);
   if (index === -1) {
      return undefined;
   }

   return {
      before: members.at(index)?.position,
      after: members.at(index + 1)?.position,
   };
}

/**
 * Finds the key a member has after a move. The member goes right after `insertAfterId`
 * (`null`: first). A member that already sits there keeps its key, so a repeated
 * move writes nothing (D272). Answers `undefined` when `memberId` or
 * `insertAfterId` is not in `members`.
 *
 * @param members - The list's live members, in position order, the moved one included.
 */
export function createMovedRelationshipPosition(
   members: ReadonlyArray<RelationshipMemberPosition>,
   memberId: string,
   insertAfterId: string | null,
): string | undefined {
   const moved = members.find((member) => member.id === memberId);
   if (!moved) {
      return undefined;
   }

   const currentPosition = moved.position;
   // "After itself" is the place it already has
   if (insertAfterId === memberId) {
      return currentPosition;
   }

   const others = members.filter((member) => member.id !== memberId);
   const neighbours = findRelationshipNeighbourPositions(others, insertAfterId);
   if (!neighbours) {
      return undefined;
   }

   const { before, after } = neighbours;

   const [
      isFirstInPosition,
      isLastInPosition,
      isAlreadyPositionedBefore,
      isAlreadyPositionedAfter,
   ] = [
      !before,
      !after,
      !!before && before < currentPosition,
      !!after && after > currentPosition,
   ];
   const isAlreadyInRightPosition =
      (isFirstInPosition || isAlreadyPositionedBefore) &&
      (isLastInPosition || isAlreadyPositionedAfter);

   return isAlreadyInRightPosition
      ? currentPosition
      : createRelationshipPositionBetween(before, after);
}
