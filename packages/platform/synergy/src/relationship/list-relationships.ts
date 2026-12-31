import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
   createErrorResponse,
   parseQueryParams,
   type ApiHandler,
} from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRouteParams } from '../entities/api/entity';
import {
   requireLiveEntity,
   type EntityIndexRow,
} from '../entities/repository/entities';
import { decideEntityAvailability } from '../entities/repository/entity-availability';
import { entityIndex } from '../entity/db-schema/entity-index';
import { decideRelationshipStaleness } from '../relationships/api/relationship-staleness';
import {
   requireRelationshipRole,
   type TargetedRelationshipRow,
} from '../relationships/repository/relationship-row';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   toFetchLimit,
} from '../shared/api/paging';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import type { LinkableTypes } from '../shared/linkable-type';
import {
   RELATIONSHIP_DIRECTIONS,
   type EntityRelationship,
   type RelationshipDirection,
   type RelationshipsPage,
} from './commons/contracts/relationship';
import type { RelationshipKind } from './commons/contracts/relationship-type';
import { toTargetedRelationship } from './commons/relationship-response';
import { relationshipTypes } from './db-schema/relationship-types';
import { relationships } from './db-schema/relationships';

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

/** Where a page starts: just after the relationship the previous page ended on */
interface RelationshipCursor {
   createdAt: Date;
   id: string;
}

/** Which page of an entity's relationships to read */
interface GetEntityRelationshipsOptions {
   /** The entity whose relationships to list */
   entityId: string;
   /** `out`: the entity is the source. `in`: the entity is the target. */
   direction: RelationshipDirection;
   /** Only relationships of this relationship type; leave it out for all */
   type?: string;
   /** Only relationships after this one; leave it out for the first page */
   after?: RelationshipCursor;
   /** At most this many rows */
   limit: number;
}

/** A listed relationship with the entity it relates to */
interface EntityRelationshipRow {
   relationship: TargetedRelationshipRow;
   /** The end that is not the listed entity; its row may be a tombstone */
   relatedEntity: EntityIndexRow;
   /** The kind of the relationship's type: only a reference can be stale */
   kind: RelationshipKind;
}

/**
 * One page of an entity's live relationships, newest first, each with the
 * index row of the related entity and the kind of its type. A deleted related entity
 * still comes back: its row is a tombstone, and the handler shows the relationship
 * as `deleted`. RLS limits both tables to the user's own rows.
 */
async function getEntityRelationships(
   tx: RlsTx,
   options: GetEntityRelationshipsOptions,
): Promise<EntityRelationshipRow[]> {
   const { entityId, direction, type, after, limit } = options;

   const [ownColumn, relatedColumn] =
      direction === 'out'
         ? [relationships.fromId, relationships.toId]
         : [relationships.toId, relationships.fromId];

   const rows = await tx
      .select({
         relationship: relationships,
         relatedEntity: entityIndex,
         kind: relationshipTypes.kind,
      })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relatedColumn))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(ownColumn, entityId),
            isNull(relationships.deletedAt),
            type === undefined ? undefined : eq(relationships.type, type),
            after === undefined
               ? undefined
               : sql`(${createdAtMillisecs}, ${relationships.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
         ),
      )
      .orderBy(desc(createdAtMillisecs), desc(relationships.id))
      .limit(limit);

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireRelationshipRole(row.relationship, 'solo', 'member'),
   }));
}

/**
 * `created_at` cut to milliseconds. Postgres keeps microseconds and a JS
 * `Date` only milliseconds, so a cursor holding a `Date` would otherwise sort
 * a row before itself and show it on two pages.
 */
const createdAtMillisecs = sql`date_trunc('milliseconds', ${relationships.createdAt})`;

/** How many relationships one page holds */
const PAGE_SIZE = 20;

/**
 * Maps a listed relationship to the item the API returns: the relationship, its
 * staleness, and its related entity: name, type, status and availability to
 * this caller, never its content.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
function toEntityRelationship(
   { relationship, relatedEntity, kind }: EntityRelationshipRow,
   target: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): EntityRelationship {
   // Decided for the target, which for `direction=in` is not the related entity
   const targetAvailability = decideEntityAvailability(
      target,
      linkableTypes,
      enabledFeatures,
   );
   const staleness = decideRelationshipStaleness({
      kind,
      targetAvailability,
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
      target,
   });
   return {
      ...toTargetedRelationship(relationship, targetAvailability),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
         availability: decideEntityAvailability(
            relatedEntity,
            linkableTypes,
            enabledFeatures,
         ),
      },
   };
}
