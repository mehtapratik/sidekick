import 'server-only';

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
import { SYNERGY_ERROR_CODE } from '@sidekick/synergy/contracts';
import {
   createSynergyErrorResponse,
   deleteEntity,
   getEntity,
   identifyActor,
   registerEntity,
   saveEntityContent,
   SynergyError,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

import {
   createTaskRequestSchema,
   saveTaskRequestSchema,
   type CreateTaskRequest,
   type SaveTaskRequest,
   type Task,
} from './contracts';
import { sandboxTasks } from './db/schema/tasks';
import { ENTITY_TYPE, FEATURE_KEY } from './index';

interface TaskRow extends InferSelectModel<typeof sandboxTasks> {}

/** The API's task from a stored row and its entity's content_seq */
function toTask(row: TaskRow, contentSeq: number): Task {
   return {
      id: row.id,
      title: row.title,
      done: row.done,
      contentSeq,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Reads the caller's live task for an id, as the API returns it. Row-level
 * security hides other users' tasks and the query leaves out deleted ones,
 * so a missing, a foreign and a deleted task look the same: undefined
 */
async function findTask(tx: RlsTx, id: string): Promise<Task | undefined> {
   const entity = await getEntity(tx, id, { includeDeleted: false });
   const [row] = await tx
      .select()
      .from(sandboxTasks)
      .where(and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)));

   if (!row || !entity) {
      return undefined;
   }

   return toTask(row, entity.contentSeq);
}

/** Registers the task's entity with Synergy and inserts the task */
async function insertTask(
   tx: RlsTx,
   caller: ApiCaller,
   request: CreateTaskRequest,
): Promise<Task> {
   const { id, title, done } = request;

   // Order of operations, synergy's registerEntity or entity's own mutation,
   // doesn't matter for correctness: any error response or throw rolls
   // back both writes (D268).
   const registeredEntity = await registerEntity(tx, {
      id,
      provider: FEATURE_KEY,
      type: ENTITY_TYPE.TASK,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const insertedTask = requireRow(
      await tx
         .insert(sandboxTasks)
         .values({
            id,
            userId: caller.userId,
            title,
            done,
         })
         .returning(),
   );

   return toTask(insertedTask, registeredEntity.contentSeq);
}

/**
 * Bumps the task's entity in Synergy and updates the task. Throws SynergyError
 * `not_found` when the caller has no such live task, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateTask(
   tx: RlsTx,
   caller: ApiCaller,
   id: string,
   request: SaveTaskRequest,
): Promise<Task> {
   const { title, done, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntityContent(tx, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const [updatedTask] = await tx
      .update(sandboxTasks)
      .set({
         title,
         done,
         updatedAt: sql`now()`,
      })
      .where(and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)))
      .returning();

   // The entity is live but the task isn't: the error response rolls back the
   // entity's bump (D268)
   if (!updatedTask) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return toTask(updatedTask, savedEntity.contentSeq);
}

/**
 * `POST /api/sandbox/tasks`: creates a task and registers its entity with
 * Synergy, in the guard's transaction. Answers 201 with the task.
 *
 * Repeat-safe (D272): a repeated id with the same title and done flag answers
 * 201 with the stored task and writes nothing; any other repeated id answers
 * 409 `id_in_use`.
 */
export const createTaskHandler: ApiHandler = async function createTask({
   tx,
   req,
   caller,
}) {
   const parsed = await parseRequestBody(req, createTaskRequestSchema);
   if (!parsed.ok) {
      return parsed.response;
   }
   const { id, title, done } = parsed.data;

   try {
      const result = await createOrReplay({
         find: () => findTask(tx, id),
         matches: (existing) =>
            existing.title === title && existing.done === done,
         create: () => insertTask(tx, caller, parsed.data),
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

/** The dynamic segments of `/api/sandbox/tasks/[id]` */
export interface TaskRouteParams {
   id: string;
}

/**
 * `PUT /api/sandbox/tasks/:id`: saves a task's title and done flag and bumps its
 * entity in Synergy. Answers 200 with the task, 404 when there's no such task
 * for the caller, or 409 `stale_content` when someone saved since the
 * editor's baseline.
 */
export const saveTaskHandler: ApiHandler<TaskRouteParams> =
   async function saveTask({ tx, params, req, caller }) {
      // An id that isn't a uuid can't name a task: not found, never a 500
      const { id } = params;

      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, saveTaskRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const task = await updateTask(tx, caller, id, parsed.data);

         return Response.json(task, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };

/**
 * `DELETE /api/sandbox/tasks/:id`: deletes a task and its entity in Synergy, with
 * the entity's outgoing links. Answers 200 with no body, and 200 again for a
 * task that is already deleted (D309). Answers 404 when there's no such task for
 * the caller, or 409 `delete_blocked` while a live reference points at it.
 */
export const deleteTaskHandler: ApiHandler<TaskRouteParams> =
   async function deleteTask({ tx, params, caller }) {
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
            type: ENTITY_TYPE.TASK,
            actor: identifyActor(caller),
         });

         // Only a live row: the trigger refuses to update a tombstone, so a
         // repeated delete must match nothing
         await tx
            .update(sandboxTasks)
            .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
            .where(
               and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)),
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
      type: ENTITY_TYPE.TASK,
      entitlement: FEATURE_KEY,
   },
];
