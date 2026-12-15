import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { createSoloRelationshipRequestSchema } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { SynergyError } from '../repository/errors';
import {
   findStoredResponse,
   saveStoredResponse,
} from '../repository/idempotency';
import {
   createRelationship,
   getRelationship,
} from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { hashRequest, readIdempotencyKey } from './idempotency';
import { toRelationship } from './relationship';

/** The type a relationship has when the client names none: the system's 'untyped' */
const DEFAULT_RELATIONSHIP_TYPE = 'untyped';

/**
 * `POST /api/synergy/relationships`: creates a relationship held outside the text and answers
 * 201 with it. The route gives it the registry's map of linkable types.
 *
 * With an `Idempotency-Key` header, a retry of the same request replays the
 * stored 201, and the same key with another body answers 422. Only a 201 is
 * stored: an error response rolls the transaction back (D268), key included.
 *
 * Repeat-safe by id too (D272): a repeated id whose relationship is still what
 * this request would create answers 201 with it and writes nothing; any other
 * repeated id answers 409 `id_in_use`.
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
         createSoloRelationshipRequestSchema,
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
      const { id, fromId, toId, label } = parsedReq.data;
      const type = parsedReq.data.type ?? DEFAULT_RELATIONSHIP_TYPE;

      try {
         const result = await createOrReplay({
            find: () => getRelationship(tx, id),
            // A create makes a live, attached relationship, so the stored one
            // must still be exactly that to count as this request's result
            matches: (existing) =>
               existing.deletedAt === null &&
               existing.attached &&
               existing.fromId === fromId &&
               existing.toId === toId &&
               existing.type === type &&
               existing.label === (label ?? null),
            create: async () =>
               createRelationship(tx, {
                  id,
                  fromId,
                  toId,
                  type,
                  label,
                  actor: identifyActor(caller),
                  linkableTypes,
                  enabledFeatures: await readEnabledFeatures(),
               }),
         });

         if (!result.ok) {
            return createSynergyErrorResponse(
               new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
            );
         }

         const relationship = toRelationship(result.row);

         if (idempotencyKey) {
            await saveStoredResponse(tx, idempotencyKey, {
               requestHash,
               status: HTTP_STATUS.CREATED,
               body: relationship,
            });
         }

         return Response.json(relationship, { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
