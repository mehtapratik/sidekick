import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import {
   createPage,
   decodeCursor,
   encodeCursor,
   toFetchLimit,
} from '../../shared/api/paging';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { TagsPage } from '../contracts/tag';
import { listTagsInUse } from '../repository/tags';
import { toTag } from './tag';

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
