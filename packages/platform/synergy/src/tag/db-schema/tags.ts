import { sql } from 'drizzle-orm';
import { check, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import {
   createProvenanceChecks,
   provenance,
} from '../../commons/db-schema/columns';
import { createOwnRowsPolicy } from '../../commons/db-schema/policies';
import {
   TAG_NAME_MAX_LENGTH,
   TAG_NAME_PATTERN,
} from '../commons/contracts/tag';

/**
 * One row per tag a user has made. The entities it is on are in
 * tag_applications, so a rename writes one row.
 *
 * Delete model: soft delete, tombstones visible (D66). A tag that is on no
 * entity stays live and is not listed (D329). It becomes a tombstone only when
 * another tag is renamed to its name.
 */
export const tags = pgTable(
   'tags',
   {
      // Made by the server: the name already identifies the tag, so a repeated
      // request finds it without a client id (D328).
      id: uuid('id').primaryKey().defaultRandom(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      // User content: 'deep-work' or 'area:health'.
      name: text('name').notNull(),
      ...timestamps,
      ...provenance,
      ...tombstone,
   },
   (self) => [
      uniqueIndex('tags_user_id_name_key')
         .on(self.userId, self.name)
         .where(sql`${self.deletedAt} IS NULL`),
      // sql.raw, because a CHECK can't hold a query parameter. Both values are
      // our own constants.
      check(
         'tags_name_check',
         sql`${self.name} ~ ${sql.raw(`'${TAG_NAME_PATTERN}'`)} AND char_length(${self.name}) <= ${sql.raw(String(TAG_NAME_MAX_LENGTH))}`,
      ),
      ...createProvenanceChecks('tags', self),
      createOwnRowsPolicy('tags', self),
   ],
);
