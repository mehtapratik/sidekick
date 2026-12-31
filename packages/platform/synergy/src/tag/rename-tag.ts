import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { recordEvent } from '../outbox/repository/outbox';
import { identifyActor } from '../shared/api/actor';
import { createSynergyErrorResponse } from '../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../shared/contracts/errors';
import { toActorColumns, type Actor } from '../shared/repository/actor';
import { SynergyError } from '../shared/repository/errors';
import { toTag } from '../tags/api/tag';
import type { TagRow } from '../tags/repository/tags';
import { tagNameRequestSchema } from './commons/contracts/tag';
import { findLiveTagByName, selectLiveTagUses } from './commons/tags';
import { tags } from './db-schema/tags';

/** The dynamic segments of `/api/synergy/tags/[id]` */
interface TagRouteParams {
   id: string;
}

/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagHandler: ApiHandler<TagRouteParams> =
   async function handleRenameTag({ tx, req, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, tagNameRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const tag = await renameTag(tx, {
            id,
            name: parsed.data.name,
            actor: identifyActor(caller),
         });

         return Response.json(toTag(tag));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };

/** What renameTag needs to give a tag a new name */
interface RenameTagPayload {
   /** The id of the tag */
   id: string;
   /** The new name, already parsed by tagNameSchema */
   name: string;
   /** Who is renaming the tag */
   actor: Actor;
}

/**
 * Gives a tag a new name, on every entity that has it. Under the user lock:
 *
 * 1. The name it already has changes nothing and records nothing.
 * 2. A name that another tag in use has is refused: to make them one tag is a
 *    merge (backlog B38).
 * 3. A name that only an unused tag has is free. That tag becomes a tombstone.
 *
 * Throws SynergyError `not_found`, or `tag_name_in_use`.
 */
const renameTag = withUserLock(async function renameTag(
   tx: RlsTx,
   { id, name, actor }: RenameTagPayload,
): Promise<TagRow> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.id, id), isNull(tags.deletedAt)));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (tag.name === name) {
      return tag;
   }

   const nameHolder = await findLiveTagByName(tx, name);
   if (nameHolder) {
      if (await isTagInUse(tx, nameHolder.id)) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TAG_NAME_IN_USE);
      }

      // Before the rename: the unique index permits one live tag with a name.
      await tx
         .update(tags)
         .set({
            deletedAt: sql`now()`,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, nameHolder.id));
   }

   const renamed = requireRow(
      await tx
         .update(tags)
         .set({
            name,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(tags.id, id))
         .returning(),
   );

   await recordEvent(tx, {
      kind: 'tag.renamed',
      subjectId: id,
      actor,
      payload: {},
   });

   return renamed;
});

/** Whether a tag is on at least one entity that is not deleted (D329) */
async function isTagInUse(tx: RlsTx, tagId: string): Promise<boolean> {
   const uses = await selectLiveTagUses(tx, tagId).limit(1);

   return uses.length > 0;
}
