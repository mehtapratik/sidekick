import 'server-only';

import { isDeepStrictEqual } from 'node:util';

import { eq, sql, type InferSelectModel } from 'drizzle-orm';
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
   getEntity,
   identifyActor,
   registerEntity,
   saveEntityContent,
   saveEntityRefs,
   SynergyError,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

import {
   createNoteRequestSchema,
   noteBodySchema,
   saveNoteRequestSchema,
   type CreateNoteRequest,
   type Note,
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
 * security hides other users' notes and deleted ones, so all three look the
 * same: `undefined`.
 */
async function findNote(tx: RlsTx, id: string): Promise<Note | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxNotes)
      .where(eq(sandboxNotes.id, id));

   if (!row || !entity) {
      return undefined;
   }

   return toNote(row, entity.contentSeq);
}

/** Registers the note's entity with Synergy, inserts the note and reports its marks */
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

   await saveEntityRefs(tx, {
      entityId: id,
      refs: extractRefs(body),
      actor,
   });

   return toNote(insertedNote, registeredEntity.contentSeq);
}

/**
 * `POST /api/sandbox/notes`: creates a note and registers its entity with
 * Synergy, in the guard's transaction. Answers 201 with the note.
 *
 * Repeat-safe (D272): a repeated id with the same title and body answers 201
 * with the stored note and writes nothing; any other repeated id answers 409
 * `id_in_use`.
 */
export const createNote: ApiHandler = async function createNote({
   tx,
   caller,
   req,
}) {
   const parsed = await parseRequestBody(req, createNoteRequestSchema);
   if (!parsed.ok) {
      return parsed.response;
   }
   const { id, title, body } = parsed.data;

   try {
      const result = await createOrReplay({
         find: () => findNote(tx, id),
         matches: (existing) =>
            existing.title === title && isDeepStrictEqual(existing.body, body),
         create: () => insertNote(tx, caller, parsed.data),
      });

      if (!result.ok) {
         return createSynergyErrorResponse(
            new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
         );
      }

      return Response.json(result.row, { status: HTTP_STATUS.CREATED });
   } catch (error) {
      return createSynergyErrorResponse(error);
   }
};

/** The dynamic segments of `/api/sandbox/notes/[id]` */
export interface NoteRouteParams {
   id: string;
}

/**
 * `PUT /api/sandbox/notes/:id`: saves a note's title and body and bumps its
 * entity in Synergy, then reports the body's marks (saveEntityRefs). Answers
 * 200 with the note, 404 when there's no such note for the caller, 409
 * `stale_content` when someone saved since the editor's baseline, or 422 for a
 * mark the note may not have.
 */
export const saveNote: ApiHandler<NoteRouteParams> = async function saveNote({
   tx,
   params,
   req,
   caller,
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

   const { title, body, baselineContentSeq, bump, changeNote } = parsed.data;

   const actor = identifyActor(caller);
   let updatedContentSeq: number;
   try {
      const entity = await saveEntityContent(tx, {
         id,
         baselineContentSeq,
         bump,
         changeNote,
         displayName: title,
         title,
         actor,
      });

      await saveEntityRefs(tx, {
         entityId: id,
         refs: extractRefs(body),
         actor,
      });

      updatedContentSeq = entity.contentSeq;
   } catch (error) {
      return createSynergyErrorResponse(error);
   }

   const [updatedRow] = await tx
      .update(sandboxNotes)
      .set({
         title,
         body,
         updatedAt: sql`now()`,
      })
      .where(eq(sandboxNotes.id, id))
      .returning();

   // The entity is live but the note isn't: answer not found, and the
   // rollback (D268) undoes the entity's bump
   if (!updatedRow) {
      return createErrorResponse(
         SYNERGY_ERROR_CODE.NOT_FOUND,
         HTTP_STATUS.NOT_FOUND,
      );
   }

   return Response.json(toNote(updatedRow, updatedContentSeq), {
      status: HTTP_STATUS.OK,
   });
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
