import 'server-only';

import { isDeepStrictEqual } from 'node:util';

import { and, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';
import { extractRefs, SYNERGY_ERROR_CODE } from '@sidekick/synergy/contracts';
import {
   createEntity,
   defineEntityEndpoint,
   deleteEntity,
   getEntity,
   saveEntity,
   SynergyError,
   type EntityRefsToSave,
   type LinkableTypeServer,
   type SynergyContext,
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

/** What a note's body refers to, and the links the request creates, as Synergy takes them */
function toRefsToSave({
   body,
   newMentionedRelationships,
   newAnchoredRelationships,
}: CreateNoteRequest | SaveNoteRequest): EntityRefsToSave {
   return {
      ...extractRefs(body),
      newMentionedRelationships,
      newAnchoredRelationships,
   };
}

/** Inserts the caller's note beside the entity that Synergy just registered */
async function insertNote(
   context: SynergyContext,
   request: CreateNoteRequest,
   contentSeq: number,
): Promise<Note> {
   const { tx, userId } = context;
   const { id, title, body } = request;

   const insertedNote = requireRow(
      await tx
         .insert(sandboxNotes)
         .values({
            id,
            userId,
            title,
            body,
         })
         .returning(),
   );

   return toNote(insertedNote, contentSeq);
}

/**
 * Saves the note's entity and what its body refers to in Synergy, and updates
 * the note. Throws SynergyError
 * `not_found` when the caller has no such live note, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateNote(
   context: SynergyContext,
   id: string,
   request: SaveNoteRequest,
): Promise<Note> {
   const { title, body, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntity(context, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      refs: toRefsToSave(request),
   });

   const [updatedNote] = await context.tx
      .update(sandboxNotes)
      .set({
         title,
         body,
         updatedAt: sql`now()`,
      })
      .where(and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)))
      .returning();

   // The entity is live but the note isn't: the error rolls back the entity's
   // bump (D268)
   if (!updatedNote) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return toNote(updatedNote, savedEntity.contentSeq);
}

/**
 * `POST /api/sandbox/notes`: creates a note with its entity in Synergy and the
 * links its body declares (createEntity), in the guard's transaction. Answers
 * 201 with the note.
 *
 * Repeat-safe (D272): a repeated id answers 201 with the stored note and writes
 * nothing when the title, the body and every new link it sends match what is
 * stored; otherwise it answers 409 `id_in_use`.
 */
export const createNoteEndpoint = defineEntityEndpoint({
   body: createNoteRequestSchema,
   status: HTTP_STATUS.CREATED,
   async handle({ context, body: request }): Promise<Note> {
      const { id, title, body } = request;

      return createEntity(context, {
         id,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.NOTE,
         displayName: title,
         title,
         refs: toRefsToSave(request),
         find: () => findNote(context.tx, id),
         matches: (stored) =>
            stored.title === title && isDeepStrictEqual(stored.body, body),
         insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
      });
   },
});

/**
 * `PUT /api/sandbox/notes/:id`: saves a note's title and body, and saves its
 * entity in Synergy with the body's marks and the links it declares
 * (saveEntity). Answers 200 with the note, 404 when there's no
 * such note for the caller, 409 `stale_content` when someone saved since the
 * editor's baseline, or a Synergy error for a mark or a new link it refuses.
 */
export const saveNoteEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: saveNoteRequestSchema,
   async handle({ context, params: { id }, body: request }): Promise<Note> {
      return updateNote(context, id, request);
   },
});

/**
 * `DELETE /api/sandbox/notes/:id`: deletes a note and its entity in Synergy, with
 * the entity's outgoing links. Answers 200 with no body, and 200 again for a
 * note that is already deleted (D309). Answers 404 when there's no such note for
 * the caller, or 409 `delete_blocked` while a live reference points at it.
 */
export const deleteNoteEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<void> {
      await deleteEntity(context, {
         id,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.NOTE,
      });

      // Only a live row: the trigger refuses to update a tombstone, so a
      // repeated delete must match nothing
      await context.tx
         .update(sandboxNotes)
         .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
         .where(and(eq(sandboxNotes.id, id), isNull(sandboxNotes.deletedAt)));
   },
});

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
