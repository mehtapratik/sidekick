import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import { withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import { markEntityUpdated } from './commons/tags';
import { tagApplications } from './db-schema/tag-applications';
import { tags } from './db-schema/tags';

/** The dynamic segments of `/api/synergy/entities/[id]/tags/[tagId]` */
const entityTagParamsSchema = idParamsSchema.extend({ tagId: z.uuid() });

/**
 * `DELETE /api/synergy/entities/:id/tags/:tagId`: takes the tag off the entity
 * and answers 200 with no body, also when the tag is not on it (D272). An id
 * that is not a tag of the user answers 404. Unlike an unlink (D281), it needs
 * the entity's entitlement: a tag shows only on the entity itself (D324).
 */
export const removeTagEndpoint = defineEntityEndpoint({
   params: entityTagParamsSchema,
   async handle({ context, params: { id, tagId } }): Promise<void> {
      await requireLiveEntity(context, id);

      await removeTag(context, { entityId: id, tagId });
   },
});

/** What removeTag needs to take a tag off an entity */
interface RemoveTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The id of the tag */
   tagId: string;
}

/**
 * Takes a tag off an entity. The tag itself stays. A tag that is not on the
 * entity changes nothing and records nothing. Throws SynergyError `not_found`
 * for an id the user has no tag with.
 */
const removeTag = withUserLock(async function removeTag(
   context: SynergyContext,
   { entityId, tagId }: RemoveTagPayload,
): Promise<void> {
   const { tx, actor } = context;
   // Tombstones too: a rename can delete an unused tag, and a repeated remove
   // of that tag must still answer 200.
   const [tag] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.id, tagId));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const [removed] = await tx
      .update(tagApplications)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
         ),
      )
      .returning({ id: tagApplications.id });

   if (removed) {
      await markEntityUpdated(context, entityId);
      await recordEvent(context, {
         kind: 'entity.untagged',
         subjectId: entityId,
         payload: { tagId },
      });
   }
});
