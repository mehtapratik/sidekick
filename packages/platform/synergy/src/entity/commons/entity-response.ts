import { createHash } from 'node:crypto';

import { and, asc, eq, getTableColumns, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { EntityIndexRow } from '../../entities/repository/entities';
import type { LinkableTypes } from '../../shared/linkable-type';
import { tagApplications } from '../../tag/db-schema/tag-applications';
import { tags } from '../../tag/db-schema/tags';
import { toTag } from '../../tags/api/tag';
import type { TagRow } from '../../tags/repository/tags';
import type { Entity, EntityRead } from './contracts/entity';
import { decideRollUp, listOutgoingReferences, toRollUpItem } from './roll-up';

/** Reads the tags on an entity, sorted by name */
async function listEntityTags(tx: RlsTx, entityId: string): Promise<TagRow[]> {
   return tx
      .select(getTableColumns(tags))
      .from(tagApplications)
      .innerJoin(tags, eq(tags.id, tagApplications.tagId))
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            isNull(tagApplications.deletedAt),
            isNull(tags.deletedAt),
         ),
      )
      .orderBy(asc(tags.name));
}

/** Maps an entity_index row to the Entity the API returns */
export function toEntity(row: EntityIndexRow): Entity {
   return {
      id: row.id,
      provider: row.provider,
      type: row.type,
      displayName: row.displayName,
      title: row.title ?? undefined,
      status: row.status,
      version: row.version,
      revision: row.revision,
      contentSeq: row.contentSeq,
      editedAt: row.editedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * The ETag of an entity's response: a hash of the exact JSON the API sends, so
 * it changes whenever any field does (status included) and never otherwise.
 * HTTP requires an ETag to cover the whole response (RFC 9110).
 */
export function createEntityETag(entity: Entity): string {
   const hash = createHash('sha256')
      .update(JSON.stringify(entity))
      .digest('base64url');

   return `"${hash}"`;
}

/** The cache headers every entity response carries: its ETag, revalidated each time */
export function createEntityHeaders(etag: string): Record<string, string> {
   // private: only the caller's browser may store it; no-cache: it must ask
   // (cheaply, with If-None-Match) before reusing it
   return { 'ETag': etag, 'Cache-Control': 'private, no-cache' };
}

/**
 * Reads what the API answers for an entity: its index fields, the roll-up of
 * its outgoing references and its tags. The read and the status change both
 * answer this, so their ETags agree.
 */
export async function readEntityWithDetails(
   tx: RlsTx,
   row: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityRead> {
   const references = await listOutgoingReferences(tx, row.id);
   const tags = await listEntityTags(tx, row.id);

   return {
      ...toEntity(row),
      rollUp: decideRollUp(
         references.map((reference) =>
            toRollUpItem(reference, linkableTypes, enabledFeatures),
         ),
      ),
      tags: tags.map(toTag),
   };
}
