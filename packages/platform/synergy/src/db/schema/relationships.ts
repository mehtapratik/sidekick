import { sql } from 'drizzle-orm';
import {
   boolean,
   check,
   index,
   integer,
   pgTable,
   text,
   uuid,
} from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { createProvenanceChecks, provenance } from './columns';
import { entityIndex } from './entity-index';
import { createOwnRowsPolicy } from './policies';
import { relationshipTypes } from './relationship-types';

/**
 * One row per relationship between two entities. A relationship is polymorphic: both ends are
 * entity_index ids, whichever provider owns the entity. Only solo relationships
 * exist so far; lesson 8 adds lists and their members.
 *
 * Delete model: soft delete, tombstones visible (D66). The mentions panel must
 * explain why a relationship is gone, and a restore brings back one delete's batch.
 * RLS compares only user_id; the repository filters deleted_at in each query
 * that wants live relationships.
 */
export const relationships = pgTable(
   'relationships',
   {
      // Client-generated: the editor writes it into the mark before the save.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      // Widened to list and member in lesson 8.
      role: text('role').notNull().default('solo'),
      // Never changes after creation.
      fromId: uuid('from_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      toId: uuid('to_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      // Optional, user content, stored as written.
      label: text('label'),
      // Never empty (so the foreign key can't be skipped): an untyped relationship
      // uses the system type 'untyped'.
      type: text('type')
         .notNull()
         .default('untyped')
         .references(() => relationshipTypes.sourceKey),
      // The target's version and revision when the relationship was made or last
      // confirmed: what "the target changed since" compares against.
      toVersion: integer('to_version').notNull(),
      toRevision: integer('to_revision').notNull(),
      // Held by a field, the relationships panel or the API.
      attached: boolean('attached').notNull().default(false),
      // Held by a direct or alias mention in the source's content.
      mentioned: boolean('mentioned').notNull().default(false),
      ...timestamps,
      ...provenance,
      ...tombstone,
      // Groups the tombstones one delete wrote, so a restore brings back
      // exactly that batch.
      deletionBatchId: uuid('deletion_batch_id'),
   },
   (self) => [
      index('relationships_to_id_idx').on(self.toId),
      index('relationships_from_id_idx').on(self.fromId),
      index('relationships_user_id_type_idx').on(self.userId, self.type),
      check('relationships_role_check', sql`${self.role} = 'solo'`),
      check(
         'relationships_snapshot_check',
         sql`${self.toVersion} > 0 AND ${self.toRevision} >= 0`,
      ),
      // A live relationship needs a reason to live: a mention of one of the two kinds.
      check(
         'relationships_live_check',
         sql`${self.deletedAt} IS NOT NULL OR ${self.attached} OR ${self.mentioned}`,
      ),
      ...createProvenanceChecks('relationships', self),
      createOwnRowsPolicy('relationships', self),
   ],
);
