import 'server-only';

import { isDeepStrictEqual } from 'node:util';

import { and, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';
import { z } from 'zod';

import {
   createErrorResponse,
   createOrReplay,
   parseRequestBody,
   type ApiCaller,
   type ApiHandler,
} from '@sidekick/core/api';
import { requireRow, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';
import { extractRefs, SYNERGY_ERROR_CODE } from '@sidekick/synergy/contracts';
import {
   createSynergyErrorResponse,
   deleteEntity,
   getEntity,
   identifyActor,
   registerEntity,
   saveEntityContent,
   saveEntityRefs,
   SynergyError,
   type LinkableTypes,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

import {
   createNoteRequestSchema,
   noteBodySchema,
   saveNoteRequestSchema,
   type CreateNoteRequest,
   type Note,
   type SaveNoteRequest,
} from './contracts';
import { sandboxNotes } from './db/schema/notes';
import { ENTITY_TYPE, FEATURE_KEY } from './index';

interface NoteRow extends InferSelectModel<typeof sandboxNotes> {}

/** The API's note from a stored row. The body is jsonb (`unknown`), so it is parsed, not cast. */
function toNote(row: NoteRow, contentSeq: number): Note {
   return {
      id: row.id,
      title: row.title,
      body: noteBodySchema.parse(row.body),
      contentSeq,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Reads the caller's live note for an id, as the API returns it. Row-level
 * security hides other users' notes and the query leaves out deleted ones, so
 * a missing, a foreign and a deleted note look the same: `undefined`.
 */
async function findNote(tx: RlsTx, id: string): Promise<Note | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxNotes)
      .where(and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)));

   if (!row || !entity) {
      return undefined;
   }

   return toNote(row, entity.contentSeq);
}

/** Registers the note's entity with Synergy and inserts the note */
async function insertNote(
   tx: RlsTx,
   caller: ApiCaller,
   request: CreateNoteRequest,
): Promise<Note> {
   const { id, title, body } = request;
   const actor = identifyActor(caller);

   // Order of operations, synergy's registerEntity or entity's own mutation,
   // doesn't matter for correctness: any error response or throw rolls
   // back both writes (D268).
   const registeredEntity = await registerEntity(tx, {
      id,
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.NOTE,
      displayName: title,
      title,
      actor,
   });

   const insertedNote = requireRow(
      await tx
         .insert(sandboxNotes)
         .values({
            id,
            userId: caller.userId,
            title,
            body,
         })
         .returning(),
   );

   return toNote(insertedNote, registeredEntity.contentSeq);
}

/**
 * Bumps the note's entity in Synergy and updates the note. Throws SynergyError
 * `not_found` when the caller has no such live note, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateNote(
   tx: RlsTx,
   caller: ApiCaller,
   id: string,
   request: SaveNoteRequest,
): Promise<Note> {
   const { title, body, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntityContent(tx, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const [updatedNote] = await tx
      .update(sandboxNotes)
      .set({
         title,
         body,
         updatedAt: sql`now()`,
      })
      .where(and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)))
      .returning();

   // The entity is live but the note isn't: the error response rolls back the
   // entity's bump (D268)
   if (!updatedNote) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return toNote(updatedNote, savedEntity.contentSeq);
}

/**
 * `POST /api/sandbox/notes`: creates a note, registers its entity with Synergy
 * and creates the links its body declares, in the guard's transaction. Answers
 * 201 with the note. The route gives it the registry's map of linkable types.
 *
 * Repeat-safe (D272): a repeated id answers 201 with the stored note and writes
 * nothing when the title, the body and every new link it sends match what is
 * stored; otherwise it answers 409 `id_in_use`.
 */
export function createCreateNoteHandler(
   linkableTypes: LinkableTypes,
): ApiHandler {
   return async function handleCreateNote({
      tx,
      caller,
      req,
      readEnabledFeatures,
   }) {
      const parsed = await parseRequestBody(req, createNoteRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }
      const {
         id,
         title,
         body,
         newMentionedRelationships,
         newAnchoredRelationships,
      } = parsed.data;

      try {
         const result = await createOrReplay({
            find: () => findNote(tx, id),
            matches: (existing) =>
               existing.title === title &&
               isDeepStrictEqual(existing.body, body),
            create: () => insertNote(tx, caller, parsed.data),
         });

         if (!result.ok) {
            return createSynergyErrorResponse(
               new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
            );
         }

         // Also for a replay: a mark holds only its link's id, so two bodies
         // can be equal while their new links differ. This compares the links.
         await saveEntityRefs(tx, {
            entityId: id,
            refs: extractRefs(body),
            newMentionedRelationships,
            newAnchoredRelationships,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
            isNewVersion: false,
         });

         return Response.json(result.row, { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/** The dynamic segments of `/api/sandbox/notes/[id]` */
export interface NoteRouteParams {
   id: string;
}

/**
 * `PUT /api/sandbox/notes/:id`: saves a note's title and body and bumps its
 * entity in Synergy, then reports the body's marks and creates the links it
 * declares (saveEntityRefs). Answers 200 with the note, 404 when there's no
 * such note for the caller, 409 `stale_content` when someone saved since the
 * editor's baseline, or a Synergy error for a mark or a new link it refuses.
 * The route gives it the registry's map of linkable types.
 */
export function createSaveNoteHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<NoteRouteParams> {
   return async function handleSaveNote({
      tx,
      params,
      req,
      caller,
      readEnabledFeatures,
   }) {
      // An id that isn't a uuid can't name a note: not found, never a 500
      const { id } = params;

      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, saveNoteRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      const {
         body,
         newMentionedRelationships,
         newAnchoredRelationships,
         bump,
      } = parsed.data;

      try {
         const note = await updateNote(tx, caller, id, parsed.data);

         await saveEntityRefs(tx, {
            entityId: id,
            refs: extractRefs(body),
            newMentionedRelationships,
            newAnchoredRelationships,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
            isNewVersion: bump === 'version',
         });

         return Response.json(note, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}

/**
 * `DELETE /api/sandbox/notes/:id`: deletes a note and its entity in Synergy, with
 * the entity's outgoing links. Answers 200 with no body, and 200 again for a
 * note that is already deleted (D309). Answers 404 when there's no such note for
 * the caller, or 409 `delete_blocked` while a live reference points at it.
 */
export const deleteNoteHandler: ApiHandler<NoteRouteParams> =
   async function deleteNote({ tx, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      try {
         await deleteEntity(tx, {
            id,
            provider: FEATURE_KEY,
            type: ENTITY_TYPE.NOTE,
            actor: identifyActor(caller),
         });

         // Only a live row: the trigger refuses to update a tombstone, so a
         // repeated delete must match nothing
         await tx
            .update(sandboxNotes)
            .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
               and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)),
            );

         return new Response(null, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };

/**
 * The linkable types this package registers with Synergy (D200). The features
 * registry collects them into the map Synergy receives.
 */
export const LINKABLE_TYPES: ReadonlyArray<LinkableTypeServer> = [
   {
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.NOTE,
      entitlement: FEATURE_KEY,
   },
];
