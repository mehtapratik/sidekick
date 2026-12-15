import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * A position key that sorts between `before` and `after`. Leave `before` out
 * for the start of a list and `after` for the end. Keys sort in byte order,
 * as the `COLLATE "C"` column does.
 */
export function createRelationshipPositionBetween(
   before?: string | undefined,
   after?: string | undefined,
): string {
   // The library returns a key for swapped neighbours without an error, which
   // would put a member in the wrong place
   if (before !== undefined && after !== undefined && before >= after) {
      throw new Error(`Position ${before} does not sort before ${after}`);
   }

   return generateKeyBetween(before, after);
}

/** `count` increasing position keys for the members of a new list */
export function createRelationshipPositions(count: number): string[] {
   return generateNKeysBetween(undefined, undefined, count);
}
