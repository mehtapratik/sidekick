import { sql } from 'drizzle-orm';
import {
   check,
   integer,
   pgTable,
   text,
   uniqueIndex,
   uuid,
} from 'drizzle-orm/pg-core';

import { toUtcTimestamp } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import {
   createProvenanceChecks,
   provenance,
} from '../../commons/db-schema/columns';
import { createOwnRowsPolicy } from '../../commons/db-schema/policies';
import { entityIndex } from '../../entity/db-schema/entity-index';

/**
 * One row per version bump, written by saveEntityContent in the same transaction.
 *
 * Delete model: append-only. A row records one version bump and is never
 * updated; it's deleted only by erasure.
 */
export const versionLog = pgTable(
   'version_log',
   {
      // Written by Synergy on the server, never by an offline client.
      id: uuid('id').primaryKey().defaultRandom(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      entityId: uuid('entity_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      version: integer('version').notNull(),
      // Optional and stored as written: user content.
      changeNote: text('change_note'),
      createdAt: toUtcTimestamp('created_at').notNull().defaultNow(),
      ...provenance,
   },
   (self) => [
      uniqueIndex('version_log_entity_id_version_key').on(
         self.entityId,
         self.version,
      ),
      check('version_log_version_check', sql`${self.version} > 0`),
      ...createProvenanceChecks('version_log', self),
      createOwnRowsPolicy('version_log', self),
   ],
);
