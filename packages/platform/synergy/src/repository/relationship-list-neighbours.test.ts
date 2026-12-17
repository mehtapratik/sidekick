import { describe, expect, it } from 'vitest';

import { findRelationshipNeighbourPositions } from './relationship-list-neighbours';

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
