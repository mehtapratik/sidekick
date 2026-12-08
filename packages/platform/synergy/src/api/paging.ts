import type { z } from 'zod';

/** One page of a list. `nextCursor` is null on the last page. */
export interface Page<Row> {
   items: Row[];
   nextCursor: string | null;
}

/**
 * A cursor for the next page: the position the previous page ended on. Opaque
 * on purpose (base64url JSON), so clients pass it back as it is and never
 * build one; what it holds can change without breaking them.
 */
export function encodeCursor(position: object): string {
   return Buffer.from(JSON.stringify(position)).toString('base64url');
}

/**
 * The position a cursor holds, or `undefined` if the cursor is not one this
 * API made, or one of another list: the schema is the list's own.
 */
export function decodeCursor<Position>(
   cursor: string,
   schema: z.ZodType<Position>,
): Position | undefined {
   try {
      const json: unknown = JSON.parse(
         Buffer.from(cursor, 'base64url').toString('utf8'),
      );

      return schema.safeParse(json).data;
   } catch {
      return undefined;
   }
}

/**
 * How many rows to read for a page: one more than the page holds. If that
 * extra row comes back, there is a next page.
 */
export function toFetchLimit(pageSize: number): number {
   return pageSize + 1;
}

/**
 * Cuts the rows read with `toFetchLimit` down to one page. The cursor comes
 * from the last row kept, and only when the extra row proved there is more.
 */
export function createPage<Row>(
   rows: readonly Row[],
   pageSize: number,
   toCursor: (lastRow: Row) => string,
): Page<Row> {
   const items = rows.slice(0, pageSize);
   const last = items.at(-1);
   const hasMore = rows.length > pageSize;

   return {
      items,
      nextCursor: hasMore && last !== undefined ? toCursor(last) : null,
   };
}
