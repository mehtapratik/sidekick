import { and, asc, eq, getTableColumns, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { EntityIndexRow } from '../../commons/entities';
import type { LinkableTypes } from '../../commons/linkable-type';
import { toTag, type TagRow } from '../../commons/tags';
import { tagApplications } from '../../tag/db-schema/tag-applications';
import { tags } from '../../tag/db-schema/tags';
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
