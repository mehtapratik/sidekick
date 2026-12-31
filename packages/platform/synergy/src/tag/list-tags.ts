import { and, asc, exists, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { RlsTx } from '@sidekick/core/db';

import { defineEntityEndpoint } from '../commons/entity-endpoint';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   pageQuerySchema,
   toFetchLimit,
} from '../commons/paging';
import { toTag, type TagRow } from '../commons/tags';
import type { TagsPage } from './commons/contracts/tag';
import { selectLiveTagUses } from './commons/tags';
import { tags } from './db-schema/tags';

/** How many tags one page holds */
const PAGE_SIZE = 100;

// What a tags cursor holds: the name the previous page ended on
const tagCursorSchema = z.object({ after: z.string() });

/**
 * `GET /api/synergy/tags[?cursor=…]`: one page of the tags in use, sorted by
 * name, with the cursor for the next page. It names no entity, so it needs no
 * entitlement: a tag belongs to the user, not to a module (D324). A cursor
 * this API didn't make answers 400.
 */
export const listTagsEndpoint = defineEntityEndpoint({
   query: pageQuerySchema,
   async handle({ context, query: { cursor } }): Promise<TagsPage> {
      const position = decodeCursor(cursor, tagCursorSchema);

      const rows = await listTagsInUse(context.tx, {
         after: position?.after,
         limit: toFetchLimit(PAGE_SIZE),
      });
      const page = createPage(rows, PAGE_SIZE, (last) =>
         encodeCursor({ after: last.name }),
      );

      return { tags: page.items.map(toTag), nextCursor: page.nextCursor };
   },
});

/** Which page of the tags in use to read */
interface ListTagsInUseOptions {
   /** Only tags whose name sorts after this one; leave it out for the first page */
   after?: string;
   /** At most this many rows */
   limit: number;
}

/** One page of the user's tags in use, sorted by name */
async function listTagsInUse(
   tx: RlsTx,
   { after, limit }: ListTagsInUseOptions,
): Promise<TagRow[]> {
   return tx
      .select()
      .from(tags)
      .where(
         and(
            isNull(tags.deletedAt),
            after === undefined ? undefined : gt(tags.name, after),
            exists(selectLiveTagUses(tx, tags.id)),
         ),
      )
      .orderBy(asc(tags.name))
      .limit(limit);
}
