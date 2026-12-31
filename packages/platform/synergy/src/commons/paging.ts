import { z } from 'zod';

import { SYNERGY_ERROR_CODE } from './contracts/errors';
import { SynergyError } from './errors';

/** The query of a list with no filters: where the page starts, or nothing for the first page */
export const pageQuerySchema = z.object({ cursor: z.string().optional() });

/** One page of a list. `nextCursor` is null on the last page. */
interface Page<Row> {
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
 * The position a cursor holds, or `undefined` for no cursor: the first page.
 * Throws SynergyError `invalid_cursor` (400) for a cursor this API didn't
 * make, or one of another list: the schema is the list's own.
 */
export function decodeCursor<Position>(
   cursor: string | undefined,
   schema: z.ZodType<Position>,
): Position | undefined {
   if (cursor === undefined) {
      return undefined;
   }

   try {
      return schema.parse(
         JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')),
      );
   } catch {
      throw new SynergyError(SYNERGY_ERROR_CODE.INVALID_CURSOR);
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
