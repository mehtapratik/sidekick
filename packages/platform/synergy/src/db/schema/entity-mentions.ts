import { index, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';

import { toUtcTimestamp } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { entityIndex } from './entity-index';
import { createOwnRowsPolicy } from './policies';
import { relationships } from './relationships';

/**
 * One row per relationship an entity's content mentions, as its provider last
 * reported on save. Derived from the content: each save inserts and deletes rows
 * so the table matches the marks, and `relationships.mentioned` stays true while
 * the relationship's source has a row here.
 *
 * A row may name a tombstone: the mark stays in the content, the target shows
 * "No longer linked", and the mark never brings the relationship back.
 *
 * Delete model: hard delete. Non-syncable: the marks sync inside the content,
 * and the server rebuilds this index from every save, so no device reads or
 * writes it. Rows are only inserted and deleted, so no updated_at or provenance.
 */
export const entityMentions = pgTable(
   'entity_mentions',
   {
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      entityId: uuid('entity_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      relationshipId: uuid('relationship_id')
         .notNull()
         .references(() => relationships.id, { onDelete: 'cascade' }),
      createdAt: toUtcTimestamp('created_at').notNull().defaultNow(),
   },
   (self) => [
      primaryKey({ columns: [self.entityId, self.relationshipId] }),
      index('entity_mentions_relationship_id_idx').on(self.relationshipId),
      createOwnRowsPolicy('entity_mentions', self),
   ],
);
