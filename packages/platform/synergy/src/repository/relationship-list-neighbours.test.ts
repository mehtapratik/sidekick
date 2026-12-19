import { describe, expect, it } from 'vitest';

import {
   createMovedRelationshipPosition,
   findRelationshipNeighbourPositions,
} from './relationship-list-neighbours';

const MEMBERS = [
   { id: 'a', position: 'a0' },
   { id: 'b', position: 'a1' },
   { id: 'c', position: 'a2' },
];

describe('findRelationshipNeighbourPositions', () => {
   it('puts a member last when `after` is left out', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, undefined)).toEqual({
         before: 'a2',
         after: undefined,
      });
   });

   it('puts a member first when `after` is null', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, null)).toEqual({
         before: undefined,
         after: 'a0',
      });
   });

   it('puts a member between a member and the next one', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, 'a')).toEqual({
         before: 'a0',
         after: 'a1',
      });
   });

   it('has no next neighbour after the last member', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, 'c')).toEqual({
         before: 'a2',
         after: undefined,
      });
   });

   it('has no neighbours in an empty list', () => {
      const none = { before: undefined, after: undefined };

      expect(findRelationshipNeighbourPositions([], undefined)).toEqual(none);
      expect(findRelationshipNeighbourPositions([], null)).toEqual(none);
   });

   it('answers undefined when `after` is not a member', () => {
      expect(
         findRelationshipNeighbourPositions(MEMBERS, 'unknown'),
      ).toBeUndefined();
   });
});

describe('createMovedRelationshipPosition', () => {
   it('moves a member to the first place', () => {
      const position = createMovedRelationshipPosition(MEMBERS, 'c', null);

      expect(position).toBeDefined();
      expect(position! < 'a0').toBe(true);
   });

   it('moves a member to the last place', () => {
      const position = createMovedRelationshipPosition(MEMBERS, 'a', 'c');

      expect(position! > 'a2').toBe(true);
   });

   it('moves a member between two others', () => {
      const position = createMovedRelationshipPosition(MEMBERS, 'c', 'a');

      expect(position! > 'a0' && position! < 'a1').toBe(true);
   });

   it('keeps the key of a member that is first and moves to first', () => {
      expect(createMovedRelationshipPosition(MEMBERS, 'a', null)).toBe('a0');
   });

   it('keeps the key of a member that already follows `after`', () => {
      expect(createMovedRelationshipPosition(MEMBERS, 'b', 'a')).toBe('a1');
   });

   it('keeps the key of a member moved after itself', () => {
      expect(createMovedRelationshipPosition(MEMBERS, 'b', 'b')).toBe('a1');
   });

   it('answers undefined for a member or an `after` that is not in the list', () => {
      expect(
         createMovedRelationshipPosition(MEMBERS, 'x', null),
      ).toBeUndefined();
      expect(
         createMovedRelationshipPosition(MEMBERS, 'a', 'x'),
      ).toBeUndefined();
   });
});
