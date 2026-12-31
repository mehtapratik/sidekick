import { and, desc, eq, lt, type InferSelectModel } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';

import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   pageQuerySchema,
   toFetchLimit,
} from '../commons/paging';
import type { Version, VersionsPage } from './commons/contracts/version';
import { versionLog } from './db-schema/version-log';

/** How many versions one page holds */
const PAGE_SIZE = 20;

// What a versions cursor holds: the version number the previous page ended on
const versionCursorSchema = z.object({ before: z.int().positive() });

/**
 * `GET /api/synergy/entities/:id/versions[?cursor=…]`: one page of the
 * entity's versions, newest first, with the cursor for the next page.
 * Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324); a cursor this API didn't make answers 400.
 */
export const listEntityVersionsEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   query: pageQuerySchema,
   async handle({
      context,
      params: { id },
      query: { cursor },
   }): Promise<VersionsPage> {
      const { tx, linkableTypes, enabledFeatures } = context;
      const position = decodeCursor(cursor, versionCursorSchema);

      await requireLiveEntity(tx, id, linkableTypes, enabledFeatures);
      const rows = await listVersions(tx, {
         entityId: id,
         before: position?.before,
         limit: toFetchLimit(PAGE_SIZE),
      });
      const page = createPage(rows, PAGE_SIZE, (last) =>
         encodeCursor({ before: last.version }),
      );

      return {
         versions: page.items.map(toVersion),
         nextCursor: page.nextCursor,
      };
   },
});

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

/** Maps a version_log row to the Version the API returns */
function toVersion(row: VersionLogRow): Version {
   return {
      version: row.version,
      changeNote: row.changeNote ?? undefined,
      createdAt: row.createdAt.toISOString(),
   };
}
