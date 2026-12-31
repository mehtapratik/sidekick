import { sql } from 'drizzle-orm';
import {
   boolean,
   check,
   foreignKey,
   index,
   integer,
   pgTable,
   text,
   unique,
   uniqueIndex,
   uuid,
} from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import {
   bytewiseText,
   createInListCheck,
   createProvenanceChecks,
   provenance,
} from '../../commons/db-schema/columns';
import { createOwnRowsPolicy } from '../../commons/db-schema/policies';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { RELATIONSHIP_ROLES } from '../commons/contracts/relationship';
import { relationshipTypes } from './relationship-types';

/**
 * One row per relationship between two entities. A relationship is polymorphic: both ends are
 * entity_index ids, whichever provider owns the entity. A row is a solo, a list
 * (no target; it groups its members) or a member (one target of a list).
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
      role: text('role', { enum: RELATIONSHIP_ROLES })
         .notNull()
         .default('solo'),
      // Never changes after creation.
      fromId: uuid('from_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      toId: uuid('to_id').references(() => entityIndex.id, {
         onDelete: 'cascade',
      }),
      // The list a member belongs to. Null for a list and for a solo.
      parentId: uuid('parent_id'),
      // Always 'list' for a member: the database fills it in, so the foreign key
      // below can only point at a list row.
      parentRole: text('parent_role').generatedAlwaysAs(
         sql`CASE WHEN parent_id IS NULL THEN NULL ELSE 'list' END`,
      ),
      // The member's place in its list: a fractional text key
      // that sorts between its neighbours' keys.
      position: bytewiseText('position'),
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
      toVersion: integer('to_version'),
      toRevision: integer('to_revision'),
      // The words of the target that the relationship points at. Null: it points
      // at the whole target. Kept here because the target's body no longer has
      // them once the anchor is removed.
      anchoredText: text('anchored_text'),
      // The target's version that removed the anchor. Null: it is still there.
      anchorRemovedInVersion: integer('anchor_removed_in_version'),
      // Held by a field, the relationships panel or the API.
      attached: boolean('attached').notNull().default(false),
      // Held by a mark in the source's content. Only a save of that content
      // writes it (D291).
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
      unique('relationships_list_key').on(
         self.id,
         self.fromId,
         self.type,
         self.role,
      ),
      // A member's list: same source, same type, and a row whose role is
      // 'list' (parent_role is always 'list'). NO ACTION on purpose, so a
      // member's type can't change, and a list row can't be hard-deleted
      // while members point at it.
      foreignKey({
         name: 'relationships_parent_fk',
         columns: [self.parentId, self.fromId, self.type, self.parentRole],
         foreignColumns: [self.id, self.fromId, self.type, self.role],
      }),
      check(
         'relationships_role_check',
         createInListCheck(self.role, RELATIONSHIP_ROLES),
      ),
      check(
         'relationships_target_check',
         sql`(
            (
               ${self.role} = 'list' AND 
               num_nulls(${self.toId}, ${self.toVersion}, ${self.toRevision}) = 3
            )
            OR 
            (
               ${self.role} != 'list' AND
               num_nulls(${self.toId}, ${self.toVersion}, ${self.toRevision}) = 0
            )
         )`,
      ),
      check(
         'relationships_member_check',
         sql`(
            (
               ${self.role} != 'member' AND
               num_nulls(${self.position}, ${self.parentId}, ${self.parentRole}) = 3
            )
            OR
            (
               ${self.role} = 'member' AND
               num_nulls(${self.position}, ${self.parentId}, ${self.parentRole}) = 0
            )
         )`,
      ),
      check(
         'relationships_snapshot_check',
         sql`${self.toVersion} > 0 AND ${self.toRevision} >= 0`,
      ),
      // Only a relationship with a target can have an anchor in it, and only
      // an anchor can be removed.
      check(
         'relationships_anchor_check',
         sql`(
            (${self.anchoredText} IS NULL OR ${self.toId} IS NOT NULL)
            AND
            (${self.anchorRemovedInVersion} IS NULL OR ${self.anchoredText} IS NOT NULL)
         )`,
      ),
      // A live relationship needs a holder: the source attaches it, or the
      // source's content mentions it.
      check(
         'relationships_live_check',
         sql`${self.deletedAt} IS NOT NULL OR ${self.attached} OR ${self.mentioned}`,
      ),
      uniqueIndex('relationships_parent_position_idx')
         .on(self.parentId, self.position)
         .where(sql`${self.deletedAt} IS NULL`),
      ...createProvenanceChecks('relationships', self),
      createOwnRowsPolicy('relationships', self),
   ],
);
