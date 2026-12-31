import { sql } from 'drizzle-orm';
import { index, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import {
   createProvenanceChecks,
   provenance,
} from '../../commons/db-schema/columns';
import { createOwnRowsPolicy } from '../../commons/db-schema/policies';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { tags } from './tags';

/**
 * One row per tag on an entity: the many-to-many table between tags and
 * entity_index.
 *
 * Delete model: soft delete, tombstones visible (D66). Removing a tag writes a
 * tombstone, and adding it again writes a new row.
 */
export const tagApplications = pgTable(
   'tag_applications',
   {
      // Made by the server: the entity and the tag already identify the row (D328).
      id: uuid('id').primaryKey().defaultRandom(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      entityId: uuid('entity_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      tagId: uuid('tag_id')
         .notNull()
         .references(() => tags.id, { onDelete: 'cascade' }),
      ...timestamps,
      ...provenance,
      ...tombstone,
   },
   (self) => [
      uniqueIndex('tag_applications_entity_id_tag_id_key')
         .on(self.entityId, self.tagId)
         .where(sql`${self.deletedAt} IS NULL`),
      // The tags in use, and the entities that have a tag.
      index('tag_applications_tag_id_idx')
         .on(self.tagId)
         .where(sql`${self.deletedAt} IS NULL`),
      ...createProvenanceChecks('tag_applications', self),
      createOwnRowsPolicy('tag_applications', self),
   ],
);
