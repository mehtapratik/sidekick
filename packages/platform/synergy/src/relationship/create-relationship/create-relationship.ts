import z from 'zod';

import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiHandler,
   type CreateOrReplayResult,
} from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { MemberRelationshipRow } from '../../relationships/repository/relationship-row';
import { identifyActor } from '../../shared/api/actor';
import { createSynergyErrorResponse } from '../../shared/api/error-response';
import { SYNERGY_ERROR_CODE } from '../../shared/contracts/errors';
import type { LinkableTypes } from '../../shared/linkable-type';
import type { Actor } from '../../shared/repository/actor';
import { SynergyError } from '../../shared/repository/errors';
import { addListMember } from '../commons/add-list-member';
import {
   createSoloRelationshipRequestSchema,
   relationshipLabelSchema,
   typeExceptSupersededBySchema,
} from '../commons/contracts/relationship';
import { createRelationship } from '../commons/create-solo-relationship';
import {
   matchesMember,
   matchesMentionedCreate,
   pointsAtWholeTarget,
   type MemberCreate,
   type SoloCreate,
   type StoredRelationship,
} from '../commons/relationship-replay';
import { readRelationshipBody } from '../commons/relationship-response';
import {
   getRelationshipDetail,
   type ListRelationshipDetailRows,
   type RelationshipDetailRows,
} from '../commons/relationships';
import { createRelationshipList } from './create-relationship-list';
import {
   findStoredResponse,
   hashRequest,
   readIdempotencyKey,
   saveStoredResponse,
} from './idempotency';

/**
 * The body of `POST /api/synergy/relationships` for a list: the list and its
 * first members in order. Every member gets the list's `fromId` and `type`.
 */
const createListRelationshipRequestSchema = z.object({
   role: z.literal('list'),
   id: z.uuid(),
   fromId: z.uuid(),
   // A supersede is solo only: each replacement is its own link
   type: typeExceptSupersededBySchema,
   label: relationshipLabelSchema.optional(),
   members: z.array(z.object({ id: z.uuid(), toId: z.uuid() })).min(1),
});

/**
 * The body of `POST /api/synergy/relationships` for one more member of a list.
 * Its `fromId` and `type` come from the list, never from the client.
 */
const createMemberRelationshipRequestSchema = z.object({
   role: z.literal('member'),
   id: z.uuid(),
   parentId: z.uuid(),
   toId: z.uuid(),
   // Left out: last in the list. `null`: first. A member's id: right after it.
   after: z.uuid().nullable().optional(),
});

/** The body of `POST /api/synergy/relationships` */
export const createRelationshipRequestSchema = z.discriminatedUnion('role', [
   createSoloRelationshipRequestSchema,
   createListRelationshipRequestSchema,
   createMemberRelationshipRequestSchema,
]);

/** The body of `POST /api/synergy/relationships` */
type CreateRelationshipRequest = z.infer<
   typeof createRelationshipRequestSchema
>;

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

         const body = await readRelationshipBody(
            tx,
            result.row,
            linkableTypes,
            await readEnabledFeatures(),
         );

         if (idempotencyKey) {
            await saveStoredResponse(tx, idempotencyKey, {
               requestHash,
               status: HTTP_STATUS.CREATED,
               body,
            });
         }

         return Response.json(body, { status: HTTP_STATUS.CREATED });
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
type CreateResult = CreateOrReplayResult<RelationshipDetailRows>;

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

function createSoloOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'solo' }>,
): Promise<CreateResult> {
   const { id, fromId, toId, label, confirm } = request;
   const type = request.type ?? DEFAULT_RELATIONSHIP_TYPE;

   return createOrReplay<RelationshipDetailRows>({
      find: () => getRelationshipDetail(tx, id),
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
}

/** The type a relationship has when the client names none: the system's 'untyped' */
const DEFAULT_RELATIONSHIP_TYPE = 'untyped';

/**
 * Whether the row stored under the request's id is what a repeated solo
 * create would make (D272): the same live solo as a mentioned create, and attached.
 * Anything else is `id_in_use`.
 */
export function matchesSoloCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return existing.attached && matchesMentionedCreate(existing, request);
}

function createListOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): Promise<CreateResult> {
   return createOrReplay<RelationshipDetailRows>({
      find: () => getRelationshipDetail(tx, request.id),
      matches: (existing) =>
         existing.role === 'list' && matchesListCreate(existing, request),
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
}

/** The fields of a stored list, and of its live members in position order, that decide the same */
export interface StoredList extends Pick<
   ListRelationshipDetailRows,
   'deletedAt' | 'attached' | 'fromId' | 'type' | 'label'
> {
   members: Pick<MemberRelationshipRow, 'id' | 'toId'>[];
}

/**
 * Whether the stored list is what a repeated list create would make (D272):
 * a live, attached list with the same source, type and label, and live
 * members that are the request's members, in the request's order. A list
 * whose members changed since is not a replay.
 */
export function matchesListCreate(
   existing: StoredList,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): boolean {
   const { members } = existing;

   return (
      existing.deletedAt === null &&
      existing.attached &&
      existing.fromId === request.fromId &&
      existing.type === request.type &&
      existing.label === (request.label ?? null) &&
      members.length === request.members.length &&
      members.every(
         (member, index) =>
            member.id === request.members[index]?.id &&
            member.toId === request.members[index]?.toId,
      )
   );
}

function createMemberOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'member' }>,
): Promise<CreateResult> {
   return createOrReplay<RelationshipDetailRows>({
      find: () => getRelationshipDetail(tx, request.id),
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
}

/**
 * Whether the row stored under the request's id is what a repeated member
 * create would make (D272): a live member of the same list with the same
 * whole target. Its place is the server's choice and it may have moved since,
 * so the place is not compared.
 */
export function matchesMemberCreate(
   existing: StoredRelationship,
   request: MemberCreate,
): boolean {
   return matchesMember(existing, request) && pointsAtWholeTarget(existing);
}
