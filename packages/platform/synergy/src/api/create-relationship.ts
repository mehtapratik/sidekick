import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import {
   createRelationshipRequestSchema,
   type CreateRelationshipRequest,
   type RelationshipWithMembers,
} from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import type { Actor } from '../repository/actor';
import { SynergyError } from '../repository/errors';
import {
   findStoredResponse,
   saveStoredResponse,
} from '../repository/idempotency';
import {
   addListMember,
   createRelationship,
   createRelationshipList,
   getRelationship,
   listMembers,
} from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { hashRequest, readIdempotencyKey } from './idempotency';
import { createRelationshipMapper, readRelationshipBody } from './relationship';
import {
   matchesListCreate,
   matchesMemberCreate,
   matchesSoloCreate,
} from './relationship-replay';

/** The type a relationship has when the client names none: the system's 'untyped' */
const DEFAULT_RELATIONSHIP_TYPE = 'untyped';

/**
 * `POST /api/synergy/relationships`: creates a relationship held outside the text and answers
 * 201 with it. `role` picks what is created: a solo relationship (the default), a
 * list with its first members (answered with its members), or one more member of
 * a list. The route gives it the registry's map of linkable types.
 *
 * With an `Idempotency-Key` header, a retry of the same request replays the
 * stored 201, and the same key with another body answers 422. Only a 201 is
 * stored: an error response rolls the transaction back (D268), key included.
 *
 * Repeat-safe by id too (D272): a repeated id whose relationship is still what
 * this request would create answers 201 with it and writes nothing; any other
 * repeated id answers 409 `id_in_use`. For a list, "still what the request would
 * create" includes its members, in the request's order.
 */
export function createCreateRelationshipHandler(
   linkableTypes: LinkableTypes,
): ApiHandler {
   return async function handleCreateRelationship({
      tx,
      req,
      caller,
      readEnabledFeatures,
   }) {
      // create typed request object
      const parsedReq = await parseRequestBody(
         req,
         createRelationshipRequestSchema,
      );
      if (!parsedReq.ok) {
         return parsedReq.response;
      }

      // identify idempotency key, if one is provided
      const idempotencyResult = readIdempotencyKey(req);
      if (!idempotencyResult.ok) {
         return idempotencyResult.response;
      }

      const { key: idempotencyKey } = idempotencyResult;

      // hash current request
      const requestHash = hashRequest(parsedReq.data);

      // `Idempotency-Key` header was found in request
      if (idempotencyKey) {
         const storedResponse = await findStoredResponse(tx, idempotencyKey);

         // found cached response for given idempotence key
         if (storedResponse) {
            // Request hash of cached response is different than current request's hash
            if (storedResponse.requestHash !== requestHash) {
               return createErrorResponse(
                  SYNERGY_ERROR_CODE.IDEMPOTENCY_KEY_REUSED,
                  HTTP_STATUS.UNPROCESSABLE_CONTENT,
               );
            }

            // cached and current request hash match, i.e. cached request was identical
            // to current request and therefore, sending cached response is reasonable decision
            return Response.json(storedResponse.body, {
               status: storedResponse.status,
            });
         }
      }

      // At this point, either `Idempotency-Key` header did not exist
      // OR
      // there was no cached response for given idempotence key.
      // Either way, process the request and save response for future roundtrips
      try {
         const result = await createOrReplayByRole(
            {
               tx,
               actor: identifyActor(caller),
               linkableTypes,
               readEnabledFeatures,
            },
            parsedReq.data,
         );

         if (!result.ok) {
            return createSynergyErrorResponse(
               new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
            );
         }

         if (idempotencyKey) {
            await saveStoredResponse(tx, idempotencyKey, {
               requestHash,
               status: HTTP_STATUS.CREATED,
               body: result.body,
            });
         }

         return Response.json(result.body, { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/** What the creates of every role need */
interface CreateContext {
   tx: RlsTx;
   actor: Actor;
   linkableTypes: LinkableTypes;
   readEnabledFeatures: () => Promise<string[]>;
}

/** What a create answers: the relationship (a list with its members), or a conflict */
type CreateResult = { ok: true; body: RelationshipWithMembers } | { ok: false };

/** Creates what the request's `role` names, or replays it when it was already created */
function createOrReplayByRole(
   context: CreateContext,
   request: CreateRelationshipRequest,
): Promise<CreateResult> {
   switch (request.role) {
      case 'solo':
         return createSoloOrReplay(context, request);
      case 'list':
         return createListOrReplay(context, request);
      case 'member':
         return createMemberOrReplay(context, request);
   }
}

async function createSoloOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'solo' }>,
): Promise<CreateResult> {
   const { id, fromId, toId, label, confirm } = request;
   const type = request.type ?? DEFAULT_RELATIONSHIP_TYPE;

   const result = await createOrReplay({
      find: () => getRelationship(tx, id),
      matches: (existing) =>
         matchesSoloCreate(existing, { fromId, toId, type, label }),
      create: async () =>
         createRelationship(tx, {
            id,
            fromId,
            toId,
            type,
            label,
            confirm,
            holder: 'attached',
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   if (!result.ok) {
      return result;
   }

   return {
      ok: true,
      body: await readRelationshipBody(
         tx,
         result.row,
         linkableTypes,
         await readEnabledFeatures(),
      ),
   };
}

async function createListOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): Promise<CreateResult> {
   const result = await createOrReplay({
      find: async () => {
         const list = await getRelationship(tx, request.id);
         return list && { list, members: await listMembers(tx, request.id) };
      },
      matches: (existing) => matchesListCreate(existing, request),
      create: async () =>
         createRelationshipList(tx, {
            id: request.id,
            fromId: request.fromId,
            type: request.type,
            label: request.label,
            members: request.members,
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   if (!result.ok) {
      return result;
   }

   const { list, members } = result.row;
   const mapRelationship = await createRelationshipMapper(
      tx,
      [list, ...members],
      linkableTypes,
      await readEnabledFeatures(),
   );

   return {
      ok: true,
      body: {
         ...mapRelationship(list),
         members: members.map(mapRelationship),
      },
   };
}

async function createMemberOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'member' }>,
): Promise<CreateResult> {
   const result = await createOrReplay({
      find: () => getRelationship(tx, request.id),
      matches: (existing) => matchesMemberCreate(existing, request),
      create: async () =>
         addListMember(tx, {
            id: request.id,
            parentId: request.parentId,
            toId: request.toId,
            after: request.after,
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   if (!result.ok) {
      return result;
   }

   return {
      ok: true,
      body: await readRelationshipBody(
         tx,
         result.row,
         linkableTypes,
         await readEnabledFeatures(),
      ),
   };
}
