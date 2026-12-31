import { and, desc, eq, lt, type InferSelectModel } from 'drizzle-orm';
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../entities/api/entity';
import { requireLiveEntity } from '../entities/repository/entities';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   toFetchLimit,
} from '../shared/api/paging';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import type { Version, VersionsPage } from './commons/contracts/version';
import { versionLog } from './db-schema/version-log';

/**
 * `GET /api/synergy/entities/:id/versions[?cursor=…]`: one page of the
 * entity's versions, newest first, with the cursor for the next page.
 * Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324); a cursor this API didn't make answers 400.
 */
export function createListEntityVersionsHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function listEntityVersions({
      tx,
      req,
      params,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const cursor = new URL(req.url).searchParams.get('cursor');
      const before =
         cursor === null
            ? undefined
            : decodeCursor(cursor, versionCursorSchema)?.before;
      if (cursor !== null && before === undefined) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.INVALID_CURSOR,
            HTTP_STATUS.BAD_REQUEST,
         );
      }

      try {
         await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            await readEnabledFeatures(),
         );

         const rows = await listVersions(tx, {
            entityId: id,
            before,
            limit: toFetchLimit(PAGE_SIZE),
         });
         const page = createPage(rows, PAGE_SIZE, (last) =>
            encodeCursor({ before: last.version }),
         );

         const body: VersionsPage = {
            versions: page.items.map(toVersion),
            nextCursor: page.nextCursor,
         };
         return Response.json(body);
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

// What a versions cursor holds: the version number the previous page ended on
const versionCursorSchema = z.object({ before: z.int().positive() });

/** Which page of an entity's version log to read */
interface ListVersionsOptions {
   /** The entity whose versions to list */
   entityId: string;
   /** Only versions below this one; leave it out for the first page */
   before?: number;
   /** At most this many rows */
   limit: number;
}

/** A row of version_log, exactly as Drizzle returns it */
interface VersionLogRow extends InferSelectModel<typeof versionLog> {}

/**
 * One page of an entity's version log, newest first. RLS limits it to the
 * user's own rows; the unique (entity_id, version) index serves the query.
 */
async function listVersions(
   tx: RlsTx,
   options: ListVersionsOptions,
): Promise<VersionLogRow[]> {
   const { entityId, before, limit } = options;

   return tx
      .select()
      .from(versionLog)
      .where(
         and(
            eq(versionLog.entityId, entityId),
            before === undefined ? undefined : lt(versionLog.version, before),
         ),
      )
      .orderBy(desc(versionLog.version))
      .limit(limit);
}

/** How many versions one page holds */
const PAGE_SIZE = 20;

/** Maps a version_log row to the Version the API returns */
function toVersion(row: VersionLogRow): Version {
   return {
      version: row.version,
      changeNote: row.changeNote ?? undefined,
      createdAt: row.createdAt.toISOString(),
   };
}
