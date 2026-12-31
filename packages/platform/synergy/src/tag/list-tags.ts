import { and, asc, exists, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import {
   createPage,
   decodeCursor,
   encodeCursor,
   toFetchLimit,
} from '../shared/api/paging';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import { toTag } from '../tags/api/tag';
import type { TagRow } from '../tags/repository/tags';
import type { TagsPage } from './commons/contracts/tag';
import { selectLiveTagUses } from './commons/tags';
import { tags } from './db-schema/tags';

/**
 * `GET /api/synergy/tags[?cursor=…]`: one page of the tags in use, sorted by
 * name, with the cursor for the next page. It names no entity, so it needs no
 * entitlement: a tag belongs to the user, not to a module (D324). A cursor
 * this API didn't make answers 400.
 */
export const listTagsHandler: ApiHandler = async function handleListTags({
   tx,
   req,
}) {
   const cursor = new URL(req.url).searchParams.get('cursor');
   const after =
      cursor === null
         ? undefined
         : decodeCursor(cursor, tagCursorSchema)?.after;
   if (cursor !== null && after === undefined) {
      return createErrorResponse(
         SYNERGY_ERROR_CODE.INVALID_CURSOR,
         HTTP_STATUS.BAD_REQUEST,
      );
   }

   const rows = await listTagsInUse(tx, {
      after,
      limit: toFetchLimit(PAGE_SIZE),
   });
   const page = createPage(rows, PAGE_SIZE, (last) =>
      encodeCursor({ after: last.name }),
   );

   const body: TagsPage = {
      tags: page.items.map(toTag),
      nextCursor: page.nextCursor,
   };
   return Response.json(body);
};

// What a tags cursor holds: the name the previous page ended on
const tagCursorSchema = z.object({ after: z.string() });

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

/** How many tags one page holds */
const PAGE_SIZE = 100;
