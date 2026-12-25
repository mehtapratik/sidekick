import { sql } from 'drizzle-orm';
import { boolean, pgPolicy, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

/**
 * One row per sandbox task. Its id is its entity's id in Synergy's
 * entity_index, enforced by a deferrable foreign key (migration 0001).
 *
 * Delete model: soft delete, tombstones hidden. Every query asks for live rows,
 * and a trigger freezes a deleted task; nothing restores it.
 */
export const sandboxTasks = pgTable(
   'sandbox_tasks',
   {
      // Client-generated, and the same id as the task's entity_index row.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      title: text('title').notNull(),
      done: boolean('done').notNull().default(false),
      ...timestamps,
      ...tombstone,
   },
   (self) => [
      // Own rows, tombstones included. A deleted_at term here would refuse the
      // soft delete itself: when an UPDATE reads the table, Postgres applies
      // USING to the new row too. nullif: a pooled connection reads the setting
      // back as '', and ''::uuid would throw.
      pgPolicy('sandbox_tasks_own_rows', {
         for: 'all',
         using: sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`,
         withCheck: sql`${self.userId} = nullif(current_setting('app.current_user_id', true), '')::uuid`,
      }),
   ],
);
