import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPage, decodeCursor, encodeCursor, toFetchLimit } from './paging';

const positionSchema = z.object({ before: z.int().positive() });

describe('cursor', () => {
   it('decodes what it encodes', () => {
      expect(decodeCursor(encodeCursor({ before: 7 }), positionSchema)).toEqual(
         { before: 7 },
      );
   });

   it.each([
      ['not base64url JSON', 'not-a-cursor'],
      ['JSON of the wrong shape', encodeCursor({ v: 7 })],
      ['a position below 1', encodeCursor({ before: 0 })],
      ['a fractional position', encodeCursor({ before: 2.5 })],
      ['an empty string', ''],
   ])('refuses %s with invalid_cursor', (_, cursor) => {
      expect(() => decodeCursor(cursor, positionSchema)).toThrow(
         expect.objectContaining({ code: 'invalid_cursor', status: 400 }),
      );
   });

   it('answers no position for no cursor: the first page', () => {
      expect(decodeCursor(undefined, positionSchema)).toBeUndefined();
   });
});

describe('page', () => {
   const toCursor = (row: number) => `after-${row}`;

   it('reads one row more than the page holds', () => {
      expect(toFetchLimit(20)).toBe(21);
   });

   it('has no next page when fewer rows than the page come back', () => {
      expect(createPage([1, 2], 3, toCursor)).toEqual({
         items: [1, 2],
         nextCursor: null,
      });
   });

   it('has no next page when exactly the page comes back', () => {
      expect(createPage([1, 2, 3], 3, toCursor)).toEqual({
         items: [1, 2, 3],
         nextCursor: null,
      });
   });

   it('cuts the extra row and points the cursor at the last row kept', () => {
      expect(createPage([1, 2, 3, 4], 3, toCursor)).toEqual({
         items: [1, 2, 3],
         nextCursor: 'after-3',
      });
   });

   it('answers an empty page for no rows', () => {
      expect(createPage([], 3, toCursor)).toEqual({
         items: [],
         nextCursor: null,
      });
   });
});
