import { describe, expect, it } from 'vitest';

import { createRelationshipPositions } from '../create-relationship/create-relationship-list';
import {
   createRelationshipPositionBetween,
   findRelationshipNeighbourPositions,
} from './relationship-positions';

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

const byteOrder = (a: string, b: string) =>
   Buffer.compare(Buffer.from(a), Buffer.from(b));

describe('createRelationshipPositionBetween', () => {
   it('makes the first key of an empty list', () => {
      expect(createRelationshipPositionBetween(undefined, undefined)).toBe(
         'a0',
      );
   });

   it('makes a key before the first', () => {
      const key = createRelationshipPositionBetween(undefined, 'a0');
      expect(key < 'a0').toBe(true);
   });

   it('makes a key after the last', () => {
      const key = createRelationshipPositionBetween('a0', undefined);
      expect(key > 'a0').toBe(true);
   });

   it('makes a key between two neighbours', () => {
      const key = createRelationshipPositionBetween('a0', 'a1');
      expect('a0' < key && key < 'a1').toBe(true);
   });

   it('keeps 50 inserts at the same place in order, each key new', () => {
      const keys = ['a0', 'a1'];
      for (let i = 0; i < 50; i += 1) {
         // Always right after the first member, before the one added last
         keys.splice(1, 0, createRelationshipPositionBetween(keys[0], keys[1]));
      }
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(keys.length);
   });

   it('sorts every key the same with `<` as in byte order', () => {
      const keys = [
         createRelationshipPositionBetween(undefined, 'a0'),
         ...createRelationshipPositions(100),
         createRelationshipPositionBetween('a0', 'a1'),
      ];
      for (const a of keys) {
         for (const b of keys) {
            expect(a < b).toBe(byteOrder(a, b) < 0);
         }
      }
   });

   it('throws when before is not smaller than after', () => {
      expect(() => createRelationshipPositionBetween('a0', 'a0')).toThrow();
      expect(() => createRelationshipPositionBetween('a1', 'a0')).toThrow();
   });
});
