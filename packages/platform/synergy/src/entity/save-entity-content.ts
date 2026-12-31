import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { withUserLock } from '@sidekick/core/db';

import type { EntityIndexRow } from '../entities/repository/entities';
import { recordEvent } from '../outbox/repository/outbox';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import {
   currentUserId,
   toActorColumns,
   type Actor,
} from '../shared/repository/actor';
import { SynergyError } from '../shared/repository/errors';
import { versionLog } from '../version-history/db-schema/version-log';
import { entityIndex } from './db-schema/entity-index';

/** What saveEntityContent needs to save an edit */
export interface SaveEntityContentPayload {
   /** The id of the entity being saved */
   id: string;
   /** The content_seq the editor started from */
   baselineContentSeq: number;
   /** The author flags a version; every other save is a revision */
   bump: 'revision' | 'version';
   /** An optional note logged with a version bump */
   changeNote?: string;
   /** The entity's display name after the edit */
   displayName: string;
   /** The entity's title after the edit; leaving it out clears it */
   title?: string;
   /** Who is saving */
   actor: Actor;
}

/**
 * Saves an edit to an entity: bumps its revision or version, and logs a version bump.
 * Throws SynergyError `stale_content` if someone saved since the editor's baseline,
 * or `not_found` if the entity is deleted or never existed.
 */
export const saveEntityContent = withUserLock(
   async function saveEntityContentMutation(
      tx,
      payload: SaveEntityContentPayload,
   ): Promise<EntityIndexRow> {
      const {
         id,
         baselineContentSeq,
         bump,
         changeNote,
         displayName,
         title,
         actor,
      } = payload;
      const revision =
         bump === 'revision'
            ? increment(entityIndex.revision)
            : entityIndex.revision;
      const version =
         bump === 'version'
            ? increment(entityIndex.version)
            : entityIndex.version;
      const contentSeq = increment(entityIndex.contentSeq);

      const [updatedEntityRow] = await tx
         .update(entityIndex)
         .set({
            version,
            revision,
            contentSeq,
            displayName,
            title: title ?? null,
            editedAt: sql`now()`,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(
            and(
               eq(entityIndex.id, id),
               eq(entityIndex.contentSeq, baselineContentSeq),
               isNull(entityIndex.deletedAt),
            ),
         )
         .returning();

      if (!updatedEntityRow) {
         // No match: either
         // 1. the baseline from which edit was initiated has shifted (updated by another tab or device),
         // 2. entity has been deleted, or
         // 3. it never existed in first place.
         // We hold the lock, so this answer can't change before we return it.
         const [live] = await tx
            .select({ id: entityIndex.id })
            .from(entityIndex)
            .where(and(eq(entityIndex.id, id), isNull(entityIndex.deletedAt)));

         throw new SynergyError(
            live
               ? SYNERGY_ERROR_CODE.STALE_CONTENT
               : SYNERGY_ERROR_CODE.NOT_FOUND,
         );
      }

      await recordEvent(tx, {
         kind: 'entity.content_saved',
         subjectId: id,
         actor: payload.actor,
         payload: { contentSeq: updatedEntityRow.contentSeq },
      });

      if (bump === 'version') {
         await tx.insert(versionLog).values({
            userId: currentUserId,
            entityId: id,
            version: updatedEntityRow.version,
            changeNote,
            ...toActorColumns(actor),
         });
         await recordEvent(tx, {
            kind: 'entity.version_bumped',
            subjectId: id,
            actor: payload.actor,
            payload: { version: updatedEntityRow.version },
         });
      }

      return updatedEntityRow;
   },
);

/** SQL that adds one to a numeric column, for use in an UPDATE's set */
function increment(column: AnyPgColumn<{ dataType: 'number' }>): SQL<unknown> {
   return sql`${column} + 1`;
}
