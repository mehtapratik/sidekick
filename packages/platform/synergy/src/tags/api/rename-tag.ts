import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { identifyActor } from '../../shared/api/actor';
import { createSynergyErrorResponse } from '../../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import { tagNameRequestSchema } from '../contracts/tag';
import { renameTag } from '../repository/tags';
import { toTag } from './tag';

/** The dynamic segments of `/api/synergy/tags/[id]` */
export interface TagRouteParams {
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
