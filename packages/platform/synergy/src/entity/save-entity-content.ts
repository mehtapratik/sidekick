import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { withUserLock } from '@sidekick/core/db';

import { currentUserId, toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import type { EntityIndexRow } from '../commons/entities';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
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
}

/**
 * Saves an edit to an entity: bumps its revision or version, and logs a version
 * bump. A feature calls it from its save endpoint, with the endpoint's context,
 * in the same transaction that updates its own row:
 *
 * ```ts
 * await saveEntityContent(context, { id, baselineContentSeq, bump: 'revision', displayName });
 * ```
 *
 * The context gives the transaction and the actor that the rows name as the
 * writer (D335). Throws SynergyError `stale_content` if someone saved since the
 * editor's baseline, or `not_found` if the entity is deleted or never existed.
 * @param context The endpoint's SynergyContext
 * @param payload The entity's id, the editor's baseline and the edit
 */
export const saveEntityContent = withUserLock(
   async function saveEntityContentMutation(
      context: SynergyContext,
      payload: SaveEntityContentPayload,
   ): Promise<EntityIndexRow> {
      const { tx, actor } = context;
      const { id, baselineContentSeq, bump, changeNote, displayName, title } =
         payload;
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

      await recordEvent(context, {
         kind: 'entity.content_saved',
         subjectId: id,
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
         await recordEvent(context, {
            kind: 'entity.version_bumped',
            subjectId: id,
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
