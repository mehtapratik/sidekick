import { z } from 'zod';

import {
   createErrorResponse,
   parseQueryParams,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../../entities/api/entity';
import { requireLiveEntity } from '../../entities/repository/entities';
import { createSynergyErrorResponse } from '../../shared/api/error-response';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   toFetchLimit,
} from '../../shared/api/paging';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import {
   RELATIONSHIP_DIRECTIONS,
   type RelationshipsPage,
} from '../contracts/relationship';
import { getEntityRelationships } from '../repository/relationships';
import { toEntityRelationship } from './relationship';

/** How many relationships one page holds */
const PAGE_SIZE = 20;

/** The query of `GET /api/synergy/entities/:id/relationships` */
const listQuerySchema = z.object({
   direction: z.enum(RELATIONSHIP_DIRECTIONS).default('out'),
   type: z.string().min(1).optional(),
   cursor: z.string().optional(),
});

// What a relationships cursor holds: where the previous page ended
const relationshipCursorSchema = z.object({
   createdAt: z.iso.datetime().transform((value) => new Date(value)),
   id: z.uuid(),
});

/**
 * `GET /api/synergy/entities/:id/relationships[?direction=out|in&type=…&cursor=…]`:
 * one page of the entity's live relationships, newest first. `out` lists what
 * the entity points to (the default), `in` lists what points at it. Each item
 * carries its related entity: name, type, status and availability to this
 * caller, never its content. Another user's id, a deleted entity and
 * an id that never existed all answer 404 (D209); an entity of a module the
 * caller lacks answers 403 `locked` (D324); a cursor this API didn't make
 * answers 400.
 */
export function createListRelationshipsHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function handleListEntityRelationships({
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

      const query = parseQueryParams(req, listQuerySchema);
      if (!query.ok) {
         return query.response;
      }
      const { direction, type, cursor } = query.data;

      const after =
         cursor === undefined
            ? undefined
            : decodeCursor(cursor, relationshipCursorSchema);
      if (cursor !== undefined && after === undefined) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.INVALID_CURSOR,
            HTTP_STATUS.BAD_REQUEST,
         );
      }

      try {
         const enabledFeatures = await readEnabledFeatures();
         const entity = await requireLiveEntity(
            tx,
            id,
            linkableTypes,
            enabledFeatures,
         );

         const rows = await getEntityRelationships(tx, {
            entityId: id,
            direction,
            type,
            after,
            limit: toFetchLimit(PAGE_SIZE),
         });
         const page = createPage(rows, PAGE_SIZE, ({ relationship }) =>
            encodeCursor({
               createdAt: relationship.createdAt.toISOString(),
               id: relationship.id,
            }),
         );

         const body: RelationshipsPage = {
            relationships: page.items.map((row) => {
               // The marks describe the target: the listed entity for backlinks
               const target = direction === 'out' ? row.relatedEntity : entity;
               return toEntityRelationship(
                  row,
                  target,
                  linkableTypes,
                  enabledFeatures,
               );
            }),
            nextCursor: page.nextCursor,
         };
         return Response.json(body);
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
