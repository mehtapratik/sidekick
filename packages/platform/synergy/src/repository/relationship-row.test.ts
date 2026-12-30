import { describe, expect, it } from 'vitest';

import {
   requireRelationshipRole,
   toRelationshipRow,
   type FlatRelationshipRow,
} from './relationship-row';

// Only the columns that depend on the role matter; the rest fill the row's type
const solo = {
   id: 'relationship-1',
   role: 'solo',
   toId: 'b',
   toVersion: 3,
   toRevision: 0,
   parentId: null,
   position: null,
} as FlatRelationshipRow;

const member: FlatRelationshipRow = {
   ...solo,
   role: 'member',
   parentId: 'list-1',
   position: 'a0',
};

const list: FlatRelationshipRow = {
   ...solo,
   role: 'list',
   toId: null,
   toVersion: null,
   toRevision: null,
};

describe('toRelationshipRow', () => {
   it.each([solo, member, list])('reads a $role', (row) => {
      expect(toRelationshipRow(row)).toBe(row);
   });

   it.each([
      ['a solo without its target version', { ...solo, toVersion: null }],
      ['a solo with a place in a list', { ...solo, position: 'a0' }],
      ['a member without its list', { ...member, parentId: null }],
      ['a member without a target', { ...member, toId: null }],
      ['a list with a target', { ...list, toId: 'b' }],
   ])('throws for %s', (_name, row) => {
      expect(() => toRelationshipRow(row)).toThrow(
         `Relationship relationship-1 does not have the columns of a ${row.role}`,
      );
   });
});

describe('requireRelationshipRole', () => {
   it('answers a row that has one of the roles', () => {
      expect(requireRelationshipRole(member, 'solo', 'member')).toBe(member);
   });

   it('throws for a row of another role', () => {
      expect(() => requireRelationshipRole(list, 'solo', 'member')).toThrow(
         'Relationship relationship-1 is a list, not a solo or a member',
      );
   });
});
