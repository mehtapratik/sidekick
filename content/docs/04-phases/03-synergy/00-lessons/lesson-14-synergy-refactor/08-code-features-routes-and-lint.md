---
publish: true
id: build.phase-3.lesson-14.code-features-routes-and-lint
title: "Synergy Lesson 14 Code, Part 5: Features, Routes and Lint"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - api
   - eslint
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Code, Part 5 — Features, Routes and Lint


This page has the code that uses Synergy and core: the registry, the two sandbox features, the 17 route files, and the lint rules that keep the layout.

Work on the branch from [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|part 1]], from the repo root (`~/Projects/sidekick`). The code is the merged code, copied by a script from `9b69404`. **New file** and **Replace the whole file** show all of the file. **Change these lines** is a `diff` block with the whole change: remove the `-` lines and add the `+` lines. The numbers name the pull requests that made the change, so you can find the prompt for it in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|the walkthrough]].

## The registry

The registry knows every linkable type, so it makes `withSynergyContext` once. No route file names the types any more.

### `packages/features-registry/src/server.ts`

Replace the whole file. From #118.

```ts
import 'server-only';

import { LINKABLE_TYPES as SANDBOX_NOTES } from '@sidekick/sandbox-notes/server';
import { LINKABLE_TYPES as SANDBOX_TASKS } from '@sidekick/sandbox-tasks/server';
import {
   createSynergyContextWrapper,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

/** Every package's linkable types: the registry is the only place that knows them all (D200) */
export const LINKABLE_TYPE_REGISTRATIONS: ReadonlyArray<LinkableTypeServer> = [
   ...SANDBOX_NOTES,
   ...SANDBOX_TASKS,
];

/**
 * Gives an entity endpoint (defineEntityEndpoint) its context, for every
 * linkable type in the system. Every route of an entity endpoint uses it:
 * `withApiGuard(withSynergyContext(renameTagEndpoint))`. It throws when the app
 * loads if two packages register the same provider and type.
 */
export const withSynergyContext = createSynergyContextWrapper(
   LINKABLE_TYPE_REGISTRATIONS,
);
```

### `packages/features-registry/src/server.test.ts`

Replace the whole file. From #118.

```ts
import { describe, expect, it } from 'vitest';

import { buildLinkableTypeKey } from '@sidekick/synergy/server';

import { ALL_FEATURES } from './index';
import { LINKABLE_TYPE_REGISTRATIONS } from './server';

describe('LINKABLE_TYPE_REGISTRATIONS', () => {
   it('has one entry per sandbox type', () => {
      expect(
         LINKABLE_TYPE_REGISTRATIONS.map(({ provider, type }) =>
            buildLinkableTypeKey(provider, type),
         ).sort(),
      ).toEqual(
         [
            buildLinkableTypeKey('sandbox-notes', 'note'),
            buildLinkableTypeKey('sandbox-tasks', 'task'),
         ].sort(),
      );
   });

   it('gates each type by a feature that exists', () => {
      const featureKeys = ALL_FEATURES.map((feature) => feature.key);
      for (const registration of LINKABLE_TYPE_REGISTRATIONS) {
         expect(featureKeys).toContain(registration.entitlement);
      }
   });
});
```

## Notes and tasks

A feature makes four calls: `createEntity`, `saveEntity`, `deleteEntity` and `getEntity` ([[D337]]). A note sends its `refs`, and a task writes `'none'`.

### `packages/features/_sandbox/notes/src/db/schema/notes.ts`

Replace the whole file. From #121.

```ts
import { jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
import { profiles } from '@sidekick/core/db/schema';

/**
 * One row per sandbox note. Its id is its entity's id in Synergy's
 * entity_index, enforced by a deferrable foreign key (migration 0001).
 *
 * Delete model: soft delete, tombstones hidden. Every query asks for live rows,
 * and a trigger freezes a deleted note; nothing restores it.
 */
export const sandboxNotes = pgTable(
   'sandbox_notes',
   {
      // Client-generated, and the same id as the note's entity_index row.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      title: text('title').notNull(),
      // A Tiptap document as JSON. The save route validates its shape.
      body: jsonb('body').notNull(),
      ...timestamps,
      ...tombstone,
   },
   (self) => [
      // Own rows, tombstones included. A deleted_at term here would refuse the
      // soft delete itself: when an UPDATE reads the table, Postgres applies
      // USING to the new row too.
      createOwnRowsPolicy('sandbox_notes', self),
   ],
);
```

### `packages/features/_sandbox/notes/src/server.ts`

Replace the whole file. From #118, #120, #122.

```ts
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
 * the note. Throws SynergyError `not_found` when the caller has no such live
 * note, and `stale_content` when someone saved since the request's baseline.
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
```

### `packages/features/_sandbox/tasks/src/db/schema/tasks.ts`

Replace the whole file. From #121.

```ts
import { boolean, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { timestamps, tombstone } from '@sidekick/core/db/columns';
import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
import { profiles } from '@sidekick/core/db/schema';

/**
 * One row per sandbox task. Its id is its entity's id in Synergy's
 * entity_index, enforced by a deferrable foreign key (migration 0001).
 *
 * Delete model: soft delete, tombstones hidden. Every query asks for live rows,
 * and a trigger freezes a deleted task; nothing restores it.
 */
export const sandboxTasks = pgTable(
   'sandbox_tasks',
   {
      // Client-generated, and the same id as the task's entity_index row.
      id: uuid('id').primaryKey(),
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      title: text('title').notNull(),
      done: boolean('done').notNull().default(false),
      ...timestamps,
      ...tombstone,
   },
   (self) => [
      // Own rows, tombstones included. A deleted_at term here would refuse the
      // soft delete itself: when an UPDATE reads the table, Postgres applies
      // USING to the new row too.
      createOwnRowsPolicy('sandbox_tasks', self),
   ],
);
```

### `packages/features/_sandbox/tasks/src/server.ts`

Replace the whole file. From #118, #120, #122.

```ts
import 'server-only';

import { and, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, type RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';
import { SYNERGY_ERROR_CODE } from '@sidekick/synergy/contracts';
import {
   createEntity,
   defineEntityEndpoint,
   deleteEntity,
   getEntity,
   saveEntity,
   SynergyError,
   type LinkableTypeServer,
   type SynergyContext,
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

/** Inserts the caller's task beside the entity that Synergy just registered */
async function insertTask(
   context: SynergyContext,
   request: CreateTaskRequest,
   contentSeq: number,
): Promise<Task> {
   const { tx, userId } = context;
   const { id, title, done } = request;

   const insertedTask = requireRow(
      await tx
         .insert(sandboxTasks)
         .values({
            id,
            userId,
            title,
            done,
         })
         .returning(),
   );

   return toTask(insertedTask, contentSeq);
}

/**
 * Bumps the task's entity in Synergy and updates the task. Throws SynergyError
 * `not_found` when the caller has no such live task, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateTask(
   context: SynergyContext,
   id: string,
   request: SaveTaskRequest,
): Promise<Task> {
   const { title, done, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntity(context, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      refs: 'none',
   });

   const [updatedTask] = await context.tx
      .update(sandboxTasks)
      .set({
         title,
         done,
         updatedAt: sql`now()`,
      })
      .where(and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)))
      .returning();

   // The entity is live but the task isn't: the error rolls back the entity's
   // bump (D268)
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
export const createTaskEndpoint = defineEntityEndpoint({
   body: createTaskRequestSchema,
   status: HTTP_STATUS.CREATED,
   async handle({ context, body: request }): Promise<Task> {
      const { id, title, done } = request;

      return createEntity(context, {
         id,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.TASK,
         displayName: title,
         title,
         refs: 'none',
         find: () => findTask(context.tx, id),
         matches: (stored) => stored.title === title && stored.done === done,
         insert: ({ contentSeq }) => insertTask(context, request, contentSeq),
      });
   },
});

/**
 * `PUT /api/sandbox/tasks/:id`: saves a task's title and done flag and bumps its
 * entity in Synergy. Answers 200 with the task, 404 when there's no such task
 * for the caller, or 409 `stale_content` when someone saved since the
 * editor's baseline.
 */
export const saveTaskEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: saveTaskRequestSchema,
   async handle({ context, params: { id }, body: request }): Promise<Task> {
      return updateTask(context, id, request);
   },
});

/**
 * `DELETE /api/sandbox/tasks/:id`: deletes a task and its entity in Synergy, with
 * the entity's outgoing links. Answers 200 with no body, and 200 again for a
 * task that is already deleted (D309). Answers 404 when there's no such task for
 * the caller, or 409 `delete_blocked` while a live reference points at it.
 */
export const deleteTaskEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<void> {
      await deleteEntity(context, {
         id,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.TASK,
      });

      // Only a live row: the trigger refuses to update a tombstone, so a
      // repeated delete must match nothing
      await context.tx
         .update(sandboxTasks)
         .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
         .where(and(eq(sandboxTasks.id, id), isNull(sandboxTasks.deletedAt)));
   },
});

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
```

## The route files

One line for each method.

### `apps/app/src/app/api/health/route.ts`

Replace the whole file. From #118.

```ts
import { defineEndpoint, withApiGuard } from '@sidekick/core/api';

/** Health check for a signed-in caller: answers `{ status: 'ok' }` */
const healthEndpoint = defineEndpoint({
   async handle(): Promise<{ status: 'ok' }> {
      return { status: 'ok' };
   },
});

export const GET = withApiGuard(healthEndpoint);
```

### `apps/app/src/app/api/sandbox/notes/[id]/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import {
   deleteNoteEndpoint,
   saveNoteEndpoint,
} from '@sidekick/sandbox-notes/server';

/** Saves a note, refusing a stale save with 409 (see saveNoteEndpoint) */
export const PUT = withApiGuard(withSynergyContext(saveNoteEndpoint), {
   feature: FEATURE_KEY,
});

/** Deletes a note, unless a live reference points at it (see deleteNoteEndpoint) */
export const DELETE = withApiGuard(withSynergyContext(deleteNoteEndpoint), {
   feature: FEATURE_KEY,
});
```

### `apps/app/src/app/api/sandbox/notes/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import { createNoteEndpoint } from '@sidekick/sandbox-notes/server';

/** Creates a note and its Synergy entity (see createNoteEndpoint) */
export const POST = withApiGuard(withSynergyContext(createNoteEndpoint), {
   feature: FEATURE_KEY,
});
```

### `apps/app/src/app/api/sandbox/tasks/[id]/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import {
   deleteTaskEndpoint,
   saveTaskEndpoint,
} from '@sidekick/sandbox-tasks/server';

/** Saves a task, refusing a stale save with 409 (see saveTaskEndpoint) */
export const PUT = withApiGuard(withSynergyContext(saveTaskEndpoint), {
   feature: FEATURE_KEY,
});

/** Deletes a task, unless a live reference points at it (see deleteTaskEndpoint) */
export const DELETE = withApiGuard(withSynergyContext(deleteTaskEndpoint), {
   feature: FEATURE_KEY,
});
```

### `apps/app/src/app/api/sandbox/tasks/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import { createTaskEndpoint } from '@sidekick/sandbox-tasks/server';

/** Creates a task and its Synergy entity (see createTaskEndpoint) */
export const POST = withApiGuard(withSynergyContext(createTaskEndpoint), {
   feature: FEATURE_KEY,
});
```

### `apps/app/src/app/api/synergy/entities/[id]/relationships/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listRelationshipsEndpoint } from '@sidekick/synergy/server';

/** Lists an entity's relationships, a page at a time (see listRelationshipsEndpoint) */
export const GET = withApiGuard(withSynergyContext(listRelationshipsEndpoint));
```

### `apps/app/src/app/api/synergy/entities/[id]/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { readEntityEndpoint } from '@sidekick/synergy/server';

/** Reads an entity's index fields and roll-up, with an ETag and 304 (see readEntityEndpoint) */
export const GET = withApiGuard(withSynergyContext(readEntityEndpoint));
```

### `apps/app/src/app/api/synergy/entities/[id]/status/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { changeEntityStatusEndpoint } from '@sidekick/synergy/server';

/** Deprecates an entity or makes it active again (see changeEntityStatusEndpoint) */
export const PATCH = withApiGuard(
   withSynergyContext(changeEntityStatusEndpoint),
);
```

### `apps/app/src/app/api/synergy/entities/[id]/tags/[tagId]/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { removeTagEndpoint } from '@sidekick/synergy/server';

/** Takes a tag off an entity (see removeTagEndpoint) */
export const DELETE = withApiGuard(withSynergyContext(removeTagEndpoint));
```

### `apps/app/src/app/api/synergy/entities/[id]/tags/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { applyTagEndpoint } from '@sidekick/synergy/server';

/** Puts a tag on an entity, by its name (see applyTagEndpoint) */
export const POST = withApiGuard(withSynergyContext(applyTagEndpoint));
```

### `apps/app/src/app/api/synergy/entities/[id]/versions/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listEntityVersionsEndpoint } from '@sidekick/synergy/server';

/** Lists an entity's versions, a page at a time (see listEntityVersionsEndpoint) */
export const GET = withApiGuard(withSynergyContext(listEntityVersionsEndpoint));
```

### `apps/app/src/app/api/synergy/relationship-types/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listRelationshipTypesEndpoint } from '@sidekick/synergy/server';

/** Lists the relationship-type vocabulary (see listRelationshipTypesEndpoint) */
export const GET = withApiGuard(
   withSynergyContext(listRelationshipTypesEndpoint),
);
```

### `apps/app/src/app/api/synergy/relationships/[id]/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import {
   deleteRelationshipEndpoint,
   readRelationshipEndpoint,
   updateRelationshipEndpoint,
} from '@sidekick/synergy/server';

/** Reads one relationship; a list comes with its members in order (see readRelationshipEndpoint) */
export const GET = withApiGuard(withSynergyContext(readRelationshipEndpoint));

/** Changes a relationship's label, type or `attached` flag (see updateRelationshipEndpoint) */
export const PATCH = withApiGuard(
   withSynergyContext(updateRelationshipEndpoint),
);

/** Deletes a relationship; a repeat answers 200 again (see deleteRelationshipEndpoint) */
export const DELETE = withApiGuard(
   withSynergyContext(deleteRelationshipEndpoint),
);
```

### `apps/app/src/app/api/synergy/relationships/[id]/snapshot/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { moveRelationshipSnapshotEndpoint } from '@sidekick/synergy/server';

/** Moves a reference's snapshot to the counters the author saw (see moveRelationshipSnapshotEndpoint) */
export const PATCH = withApiGuard(
   withSynergyContext(moveRelationshipSnapshotEndpoint),
);
```

### `apps/app/src/app/api/synergy/relationships/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { createRelationshipEndpoint } from '@sidekick/synergy/server';

/** Creates a solo relationship, a list, or one more member of a list (see createRelationshipEndpoint) */
export const POST = withApiGuard(
   withSynergyContext(createRelationshipEndpoint),
);
```

### `apps/app/src/app/api/synergy/tags/[id]/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { renameTagEndpoint } from '@sidekick/synergy/server';

/** Renames a tag on every entity that has it (see renameTagEndpoint) */
export const PATCH = withApiGuard(withSynergyContext(renameTagEndpoint));
```

### `apps/app/src/app/api/synergy/tags/route.ts`

Replace the whole file. From #118.

```ts
import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listTagsEndpoint } from '@sidekick/synergy/server';

/** Lists the tags in use, a page at a time (see listTagsEndpoint) */
export const GET = withApiGuard(withSynergyContext(listTagsEndpoint));
```

## The lint rules

`no-cross-slice-imports` checks [[D332]]. `require-api-guard` also finds a feature route without its `feature`. `require-user-lock` now runs on all of Synergy.

### `eslint.config.js`

Change these lines. From #117.

```diff
@@ -372,13 +372,26 @@ export default defineConfig(
    },
    {
       // Every Synergy write takes the per-user lock first (D202): each insert,
-      // update or delete in the repository must sit inside withUserLock(...).
-      files: ['packages/platform/synergy/src/repository/**/*.ts'],
+      // update or delete must sit inside withUserLock(...).
+      files: ['packages/platform/synergy/src/**/*.ts'],
+      ignores: ['**/*.test.ts'],
       plugins: { sidekick: sidekickPlugin },
       rules: {
          'sidekick/require-user-lock': 'error',
       },
    },
+   {
+      // One folder for each noun, one file for each operation (D332). Code lives
+      // in the smallest folder that holds all its users: the operation, then
+      // commons/ of its noun, then src/commons/. Only an entry point imports an
+      // operation; contracts and tables import only other shapes.
+      files: ['packages/{features,platform}/**/src/**/*.{ts,tsx}'],
+      ignores: ['**/*.test.{ts,tsx}'],
+      plugins: { sidekick: sidekickPlugin },
+      rules: {
+         'sidekick/no-cross-slice-imports': 'error',
+      },
+   },
    {
       files: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
       rules: {
```

### `packages/eslint-plugin-sidekick/src/index.ts`

Replace the whole file. From #117.

```ts
import { noBarrelExports } from './rules/no-barrel-exports';
import { noBarrelImports } from './rules/no-barrel-imports';
import { noCrossSliceImports } from './rules/no-cross-slice-imports';
import { noDefaultExport } from './rules/no-default-export';
import { noInlineStyles } from './rules/no-inline-styles';
import { noMantineStyleProps } from './rules/no-mantine-style-props';
import { requireApiGuard } from './rules/require-api-guard';
import { requireUserLock } from './rules/require-user-lock';

/** Sidekick's own ESLint rules, registered under the `sidekick/` prefix */
export default {
   rules: {
      'no-barrel-exports': noBarrelExports,
      'no-barrel-imports': noBarrelImports,
      'no-cross-slice-imports': noCrossSliceImports,
      'no-default-export': noDefaultExport,
      'no-inline-styles': noInlineStyles,
      'no-mantine-style-props': noMantineStyleProps,
      'require-api-guard': requireApiGuard,
      'require-user-lock': requireUserLock,
   },
};
```

### `packages/eslint-plugin-sidekick/src/rules/no-cross-slice-imports.ts`

New file. From #117.

```ts
import { posix } from 'node:path';

import type { Rule } from 'eslint';
import type * as ESTree from 'estree';

const EXTENSION = /\.(?:ts|tsx|js|mjs)$/;
const NOT_NOUNS = new Set(['commons', 'db']);

/** Where a file sits in a package's src/, from its path below src/ */
interface SlicePlace {
   /** A top-level file of src/: an entry point such as server.ts */
   isEntry: boolean;
   /** The file is in src/db/, which only drizzle-kit reads */
   isDrizzle: boolean;
   /** The file is in src/commons/ */
   isGlobalCommons: boolean;
   /** The noun folder the file is in, if any */
   noun?: string;
   /** The operation (file or folder name) inside the noun, if the file is one */
   operation?: string;
   /** The file is in commons/ of its noun */
   isNounCommons: boolean;
   /** The file is in a contracts/ folder, or is contracts.ts */
   isContract: boolean;
   /** The file is in a db-schema/ folder */
   isTable: boolean;
}

/** Reads a file's place from its path below src/, without the extension */
function toSlicePlace(pathInSrc: string): SlicePlace {
   const parts = pathInSrc.split('/');
   const folders = parts.slice(0, -1);
   const [top, next] = parts;
   const isEntry = parts.length === 1;
   const noun =
      !isEntry && top !== undefined && !NOT_NOUNS.has(top) ? top : undefined;
   const inNounRest =
      noun !== undefined && next !== 'commons' && next !== 'db-schema';

   return {
      isEntry,
      isDrizzle: !isEntry && top === 'db',
      isGlobalCommons: top === 'commons',
      noun,
      operation: inNounRest ? next : undefined,
      isNounCommons: noun !== undefined && next === 'commons',
      isContract: folders.includes('contracts') || pathInSrc === 'contracts',
      isTable: folders.includes('db-schema'),
   };
}

type MessageId =
   | 'entryPoint'
   | 'drizzleSchema'
   | 'operation'
   | 'otherNounCommons'
   | 'contract'
   | 'table';

/** Decides which rule an import breaks, if any (the first one found) */
function decideViolation(
   from: SlicePlace,
   to: SlicePlace,
): MessageId | undefined {
   const fromSlice = from.noun !== undefined || from.isGlobalCommons;

   if (from.isContract && !to.isContract) {
      return 'contract';
   }
   if (from.isTable && !to.isTable && !to.isContract) {
      return 'table';
   }
   if (fromSlice && to.isEntry) {
      return 'entryPoint';
   }
   if (fromSlice && to.isDrizzle) {
      return 'drizzleSchema';
   }
   if (
      to.operation !== undefined &&
      !from.isEntry &&
      !(from.noun === to.noun && from.operation === to.operation)
   ) {
      return 'operation';
   }
   if (
      fromSlice &&
      to.isNounCommons &&
      !to.isContract &&
      (from.isGlobalCommons || from.noun !== to.noun)
   ) {
      return 'otherNounCommons';
   }
   return undefined;
}

/**
 * Keeps a package's vertical slices apart (D332).
 *
 * A package has one folder for each noun (any folder of src/ except commons/
 * and db/) and one file or folder for each operation inside it. Code lives in
 * the smallest folder that holds all its users: the operation, commons/ of the
 * noun, then src/commons/. The rule checks relative imports and re-exports
 * by their path below src/, with no file access:
 *
 * - a noun or src/commons/ never imports a top-level file of src/ (an entry point)
 * - a noun or src/commons/ never imports src/db/, which is for drizzle-kit only
 * - only an entry point (server.ts, react.ts) imports an operation from outside
 *   that operation; contracts.ts imports contracts only
 * - a noun or src/commons/ never imports commons/ of another noun, except its contracts/
 * - a contracts/ file or contracts.ts imports only other contracts
 * - a db-schema/ file imports only other tables and contracts
 *
 * A package with no noun folder, such as a sandbox feature, has nothing to
 * check. Wired up for feature and platform packages via eslint.config.js.
 */
export const noCrossSliceImports: Rule.RuleModule = {
   meta: {
      type: 'problem',
      docs: {
         description:
            "Keep a package's noun folders and operations apart: code that a second user needs moves to commons/ (D332).",
      },
      messages: {
         entryPoint:
            "'{{source}}' is an entry point, for other packages. Import the file that defines the name (D332).",
         operation:
            "'{{source}}' is an operation, and only an entry point such as server.ts imports an operation. Move the code that a second user needs to commons/ of its noun (D332).",
         drizzleSchema:
            "'{{source}}' is for drizzle-kit only. Import the table from its db-schema/ file (D332).",
         otherNounCommons:
            "'{{source}}' is in commons/ of another noun. Move the code that two nouns use to src/commons/ (D332).",
         contract:
            "'{{source}}' is not a contract. Contracts reach the browser, so they import only other contracts (D332).",
         table: "'{{source}}' is not a table or a contract. A table imports only other tables and contracts (D332).",
      },
      schema: [],
   },
   create(context): Rule.RuleListener {
      const filename = context.filename.split('\\').join('/');
      const srcAt = filename.lastIndexOf('/src/');
      if (srcAt < 0) {
         return {};
      }
      const fromPath = filename.slice(srcAt + 5).replace(EXTENSION, '');
      const from = toSlicePlace(fromPath);

      function check(source: ESTree.Literal | null | undefined): void {
         if (!source || typeof source.value !== 'string') {
            return;
         }
         const value = source.value;
         if (!value.startsWith('.')) {
            return;
         }
         const toPath = posix
            .normalize(posix.join(posix.dirname(fromPath), value))
            .replace(EXTENSION, '');
         if (toPath.startsWith('..')) {
            return;
         }
         const messageId = decideViolation(from, toSlicePlace(toPath));
         if (messageId) {
            context.report({
               node: source,
               messageId,
               data: { source: value },
            });
         }
      }

      return {
         ImportDeclaration: (node) => check(node.source),
         ExportNamedDeclaration: (node) => check(node.source),
         ExportAllDeclaration: (node) => check(node.source),
      };
   },
};
```

### `packages/eslint-plugin-sidekick/src/rules/no-cross-slice-imports.test.ts`

New file. From #117.

```ts
import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';

import { noCrossSliceImports } from './no-cross-slice-imports';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
   languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

const src = '/repo/packages/platform/synergy/src/';
const notes = '/repo/packages/features/_sandbox/notes/src/';

ruleTester.run('no-cross-slice-imports', noCrossSliceImports, {
   valid: [
      // An entry point imports operations, with import or export ... from
      {
         code: "import { createApplyTagHandler } from './tag/apply-tag';",
         filename: `${src}server.ts`,
      },
      {
         code: "export { createApplyTagHandler } from './tag/apply-tag';",
         filename: `${src}server.ts`,
      },
      {
         code: "export { LinkPreview } from './relationship/link-preview';",
         filename: `${src}react.ts`,
      },
      // An operation imports commons/ of its noun and src/commons/
      {
         code: "import { findLiveTagByName } from './commons/tags';",
         filename: `${src}tag/apply-tag.ts`,
      },
      {
         code: "import { SynergyError } from '../commons/errors';",
         filename: `${src}tag/apply-tag.ts`,
      },
      // A file of an operation folder imports another file of the same operation
      {
         code: "import { hashRequest } from './idempotency';",
         filename: `${src}relationship/create-relationship/create-relationship.ts`,
      },
      // Another noun's contracts and tables are shapes, open to every noun
      {
         code: "import { entitySchema } from '../entity/commons/contracts/entity';",
         filename: `${src}tag/apply-tag.ts`,
      },
      {
         code: "import { entityIndex } from '../../entity/db-schema/entity-index';",
         filename: `${src}tag/commons/tags.ts`,
      },
      {
         code: "import { entityIndex } from '../entity/db-schema/entity-index';",
         filename: `${src}commons/entities.ts`,
      },
      // A table imports tables and contracts
      {
         code: "import { provenance } from '../../commons/db-schema/columns';",
         filename: `${src}relationship/db-schema/relationships.ts`,
      },
      {
         code: "import { RELATIONSHIP_ROLES } from '../commons/contracts/relationship';",
         filename: `${src}relationship/db-schema/relationships.ts`,
      },
      // Contracts import contracts, and packages by name
      {
         code: "import { SYNERGY_ERROR_CODE } from '../../../commons/contracts/errors';",
         filename: `${src}entity/commons/contracts/entity.ts`,
      },
      {
         code: "import { z } from 'zod';",
         filename: `${src}tag/commons/contracts/tag.ts`,
      },
      {
         code: "export { tagSchema } from './tag/commons/contracts/tag';",
         filename: `${src}contracts.ts`,
      },
      // db/schema.ts collects the tables for drizzle-kit
      {
         code: "export * from '../tag/db-schema/tags';",
         filename: `${src}db/schema.ts`,
      },
      // A package with no noun folder has nothing to check
      {
         code: "import { sandboxNotes } from './db/schema/notes';",
         filename: `${notes}server.ts`,
      },
      {
         code: "import { ENTITY_TYPE } from './index';",
         filename: `${notes}server.ts`,
      },
      // An import that leaves src/ is not this rule's business
      {
         code: "import { stub } from '../../tests/stubs/server-only';",
         filename: `${src}tag/apply-tag.ts`,
      },
   ],
   invalid: [
      {
         code: "import { identifyActor } from '../server';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'entryPoint', data: { source: '../server' } }],
      },
      {
         code: "import { SYNERGY_ERROR_CODE } from '../contracts';",
         filename: `${src}commons/errors.ts`,
         errors: [{ messageId: 'entryPoint' }],
      },
      {
         // One operation never imports another
         code: "import { renameTag } from './rename-tag';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'operation', data: { source: './rename-tag' } }],
      },
      {
         // commons/ never imports an operation of its noun
         code: "import { listTagsInUse } from '../list-tags';",
         filename: `${src}tag/commons/tags.ts`,
         errors: [{ messageId: 'operation' }],
      },
      {
         // nor of another noun, nor a file inside an operation folder
         code: "import { hashRequest } from '../../relationship/create-relationship/idempotency';",
         filename: `${src}entity/commons/roll-up.ts`,
         errors: [{ messageId: 'operation' }],
      },
      {
         code: "export * from './rename-tag';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'operation' }],
      },
      {
         code: "import { toEntity } from '../entity/commons/entity-response';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'otherNounCommons' }],
      },
      {
         code: "export { toEntity } from '../../entity/commons/entity-response';",
         filename: `${src}tag/commons/tags.ts`,
         errors: [{ messageId: 'otherNounCommons' }],
      },
      {
         // src/commons/ never imports the code of a noun
         code: "import { decideRollUp } from '../entity/commons/roll-up';",
         filename: `${src}commons/entities.ts`,
         errors: [{ messageId: 'otherNounCommons' }],
      },
      {
         code: "import { toTag } from '../tags';",
         filename: `${src}tag/commons/contracts/tag.ts`,
         errors: [{ messageId: 'contract', data: { source: '../tags' } }],
      },
      {
         code: "export { SynergyError } from './commons/errors';",
         filename: `${src}contracts.ts`,
         errors: [{ messageId: 'contract' }],
      },
      {
         // contracts.ts is an entry point, but it imports contracts only
         code: "export { listTagsHandler } from './tag/list-tags';",
         filename: `${src}contracts.ts`,
         errors: [{ messageId: 'contract' }],
      },
      {
         code: "import { tags } from '../db/schema';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [
            { messageId: 'drizzleSchema', data: { source: '../db/schema' } },
         ],
      },
      {
         code: "import { tags } from '../db/schema';",
         filename: `${src}commons/tags.ts`,
         errors: [{ messageId: 'drizzleSchema' }],
      },
      {
         // A .tsx file follows the same rules
         code: "import { renameTag } from './rename-tag';",
         filename: `${src}tag/apply-tag.tsx`,
         errors: [{ messageId: 'operation' }],
      },
      {
         code: "import { getRelationship } from '../commons/relationships';",
         filename: `${src}relationship/db-schema/relationships.ts`,
         errors: [{ messageId: 'table' }],
      },
   ],
});
```

### `packages/eslint-plugin-sidekick/src/rules/require-api-guard.ts`

Change these lines. From #118, #121.

```diff
@@ -10,13 +10,19 @@ import type * as ESTree from 'estree';
  * reachable, so this rule fails closed: anything it cannot verify is reported.
  *
  * Allowed:
- *   export const GET = withApiGuard(handler, options);
+ *   export const GET = withApiGuard(endpoint, options);
  *   (withApiGuard must be an imported binding, not a local look-alike)
  *
+ * A route that serves an endpoint of a feature package (it imports from
+ * `@sidekick/<feature>/server`) must also name the feature in each guard call
+ * (`{ feature: FEATURE_KEY }`). Without it, a user who does not have the
+ * feature can still call the route, and no test fails. Endpoints of core,
+ * synergy and the features registry are open to every signed-in user.
+ *
  * Reported:
  *   export async function GET() {}           function declaration
- *   export const GET = handler;               not wrapped
- *   export let GET = withApiGuard(handler);   reassignable
+ *   export const GET = endpoint;              not wrapped
+ *   export let GET = withApiGuard(endpoint);  reassignable
  *   export { handler as GET };                cannot be verified
  *   export * from './handlers';               cannot be verified
  *
@@ -34,6 +40,37 @@ const HTTP_METHODS = new Set([
 ]);
 const GUARD_NAME = 'withApiGuard';
 
+/** The packages whose endpoints every signed-in user may call */
+const OPEN_PACKAGES = new Set(['core', 'synergy', 'features-registry']);
+
+/** The feature package a route file takes its endpoints from, or undefined for none */
+function findFeaturePackage(program: ESTree.Program): string | undefined {
+   return program.body
+      .flatMap((statement) =>
+         statement.type === 'ImportDeclaration'
+            ? [String(statement.source.value)]
+            : [],
+      )
+      .map((source) => /^@sidekick\/([^/]+)\/server$/.exec(source)?.[1])
+      .find((name) => name !== undefined && !OPEN_PACKAGES.has(name));
+}
+
+/** Whether a guard call names a feature in its options */
+function namesFeature(call: ESTree.Expression | null | undefined): boolean {
+   if (call?.type !== 'CallExpression') return false;
+   const options = call.arguments[1];
+
+   return (
+      options?.type === 'ObjectExpression' &&
+      options.properties.some(
+         (property) =>
+            property.type === 'Property' &&
+            property.key.type === 'Identifier' &&
+            property.key.name === 'feature',
+      )
+   );
+}
+
 function isImportedGuardCall(
    init: ESTree.Expression | null | undefined,
    scope: Scope.Scope,
@@ -60,9 +97,11 @@ export const requireApiGuard: Rule.RuleModule = {
          description: `Require route handlers to be exported as \`export const METHOD = ${GUARD_NAME}(...)\`.`,
       },
       messages: {
-         notGuarded: `Route handler {{method}} must be exported as \`export const {{method}} = ${GUARD_NAME}(handler, options)\`, with ${GUARD_NAME} imported. Unguarded API routes are publicly reachable.`,
+         notGuarded: `Route handler {{method}} must be exported as \`export const {{method}} = ${GUARD_NAME}(endpoint, options)\`, with ${GUARD_NAME} imported. Unguarded API routes are publicly reachable.`,
          unverifiable:
             'Route files may only export handlers as `export const METHOD = withApiGuard(...)`. This export form cannot be verified as guarded.',
+         featureMissing:
+            '{{method}} serves an endpoint of @sidekick/{{feature}}, so its guard needs `{ feature: FEATURE_KEY }`. Without it, a user who does not have the feature can still call this route.',
       },
       schema: [],
    },
@@ -106,6 +145,7 @@ export const requireApiGuard: Rule.RuleModule = {
             if (declaration.type !== 'VariableDeclaration') return;
 
             const scope = context.sourceCode.getScope(node);
+            const feature = findFeaturePackage(context.sourceCode.ast);
             for (const declarator of declaration.declarations) {
                if (declarator.id.type !== 'Identifier') continue;
                const method = declarator.id.name;
@@ -120,6 +160,12 @@ export const requireApiGuard: Rule.RuleModule = {
                      messageId: 'notGuarded',
                      data: { method },
                   });
+               } else if (feature && !namesFeature(declarator.init)) {
+                  context.report({
+                     node: declarator,
+                     messageId: 'featureMissing',
+                     data: { method, feature },
+                  });
                }
             }
          },
```

### `packages/eslint-plugin-sidekick/src/rules/require-api-guard.test.ts`

Change these lines. From #118, #121.

```diff
@@ -12,18 +12,29 @@ const ruleTester = new RuleTester({
 });
 
 const GUARD_IMPORT = "import { withApiGuard } from '@sidekick/core/api';";
+const FEATURE_IMPORTS = `import { withSynergyContext } from '@sidekick/features-registry/server';
+     import { FEATURE_KEY } from '@sidekick/sandbox-notes';
+     import { saveNoteEndpoint } from '@sidekick/sandbox-notes/server';`;
 
 ruleTester.run('require-api-guard', requireApiGuard, {
    valid: [
       `${GUARD_IMPORT} export const GET = withApiGuard(async () => Response.json({}));`,
       `${GUARD_IMPORT}
-     const handler = async () => Response.json({});
-     export const GET = withApiGuard(handler, { feature: 'notes' });
-     export const POST = withApiGuard(handler);`,
+     const endpoint = defineEndpoint({ handle: async () => ({}) });
+     export const GET = withApiGuard(endpoint, { feature: 'notes' });
+     export const POST = withApiGuard(endpoint);`,
       // Route segment config is not a handler
       `${GUARD_IMPORT}
      export const dynamic = 'force-dynamic';
      export const GET = withApiGuard(async () => Response.json({}));`,
+      // An endpoint of a feature, with the feature named
+      `${GUARD_IMPORT} ${FEATURE_IMPORTS}
+     export const PUT = withApiGuard(withSynergyContext(saveNoteEndpoint), { feature: FEATURE_KEY });`,
+      // Every signed-in user may call Synergy's endpoints
+      `${GUARD_IMPORT}
+     import { withSynergyContext } from '@sidekick/features-registry/server';
+     import { renameTagEndpoint } from '@sidekick/synergy/server';
+     export const PATCH = withApiGuard(withSynergyContext(renameTagEndpoint));`,
       // Non-route helpers in the same file are fine
       `export function helper() {}`,
    ],
@@ -66,5 +77,15 @@ ruleTester.run('require-api-guard', requireApiGuard, {
              export async function POST() {}`,
          errors: [{ messageId: 'notGuarded', data: { method: 'POST' } }],
       },
+      {
+         code: `${GUARD_IMPORT} ${FEATURE_IMPORTS}
+             export const PUT = withApiGuard(withSynergyContext(saveNoteEndpoint));`,
+         errors: [
+            {
+               messageId: 'featureMissing',
+               data: { method: 'PUT', feature: 'sandbox-notes' },
+            },
+         ],
+      },
    ],
 });
```

### `packages/eslint-plugin-sidekick/src/rules/require-user-lock.ts`

Replace the whole file. From #117, #120.

```ts
import type { Rule, Scope } from 'eslint';
import type * as ESTree from 'estree';

/**
 * Requires every write in Synergy's repository to run inside withUserLock.
 *
 * Every Synergy write must take the per-user advisory lock before it reads or
 * writes anything (D202), or a delete and a new reference into the same target
 * can both commit. withUserLock takes the lock; this rule checks that each
 * write call sits inside the function passed to it.
 *
 * Allowed (the wrapped function takes the context first, D335):
 *   export const saveX = withUserLock(async ({ tx, actor }: SynergyContext, payload) => {
 *      await tx.update(table).set(...);
 *   });
 *   (withUserLock must be an imported binding, not a local look-alike)
 *
 * Reported:
 *   export async function saveX({ tx }) { await tx.update(table)... }
 *   async function helper({ tx }) { await tx.insert(table)... }   also helpers
 *   export const saveX = otherWrapper(async ({ tx }) => { tx.delete(table) })
 *
 * A write is any call to a method named insert, update or delete. The rule
 * can't see types, so it can't tell tx.delete from map.delete, and it doesn't
 * see raw SQL writes through tx.execute. The one call it skips is
 * `createHash(...).update(...)` from node:crypto, which hashes and writes
 * nothing. Wired up for all of Synergy's src/ (tests excluded) via
 * eslint.config.js.
 */
const WRITE_METHODS = new Set(['insert', 'update', 'delete']);
const LOCK_NAME = 'withUserLock';
const HASH_NAME = 'createHash';

/** True for `createHash(...).update(...)`: it feeds a hash, not a table */
function isHashUpdate(callee: ESTree.MemberExpression): boolean {
   return (
      callee.object.type === 'CallExpression' &&
      callee.object.callee.type === 'Identifier' &&
      callee.object.callee.name === HASH_NAME
   );
}

function isImported(name: string, scope: Scope.Scope): boolean {
   let current: Scope.Scope | null = scope;
   while (current) {
      const variable = current.set.get(name);
      if (variable)
         return variable.defs.some((def) => def.type === 'ImportBinding');
      current = current.upper;
   }
   return false;
}

function isLockCall(node: ESTree.Node): boolean {
   return (
      node.type === 'CallExpression' &&
      node.callee.type === 'Identifier' &&
      node.callee.name === LOCK_NAME
   );
}

/** Reports any insert, update or delete call in Synergy that isn't inside withUserLock (see the header above) */
export const requireUserLock: Rule.RuleModule = {
   meta: {
      type: 'problem',
      docs: {
         description: `Require every Synergy write to run inside ${LOCK_NAME}(...).`,
      },
      messages: {
         notLocked: `.{{method}}() writes outside ${LOCK_NAME}. Every Synergy write must take the user lock first (D202): wrap the function that contains it, as \`export const name = ${LOCK_NAME}(async (context: SynergyContext, payload) => { ... })\`, with ${LOCK_NAME} imported.`,
      },
      schema: [],
   },
   create(context): Rule.RuleListener {
      return {
         CallExpression(node: ESTree.CallExpression) {
            const callee = node.callee;
            if (
               callee.type !== 'MemberExpression' ||
               callee.computed ||
               callee.property.type !== 'Identifier' ||
               !WRITE_METHODS.has(callee.property.name) ||
               isHashUpdate(callee)
            ) {
               return;
            }

            const lockCall = context.sourceCode
               .getAncestors(node)
               .find(isLockCall);
            const locked =
               lockCall !== undefined &&
               isImported(LOCK_NAME, context.sourceCode.getScope(lockCall));

            if (!locked) {
               context.report({
                  node,
                  messageId: 'notLocked',
                  data: { method: callee.property.name },
               });
            }
         },
      };
   },
};
```

### `packages/eslint-plugin-sidekick/src/rules/require-user-lock.test.ts`

Replace the whole file. From #117, #120.

```ts
import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';

import { requireUserLock } from './require-user-lock';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
   languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

const LOCK_IMPORT = "import { withUserLock } from './lock';";

ruleTester.run('require-user-lock', requireUserLock, {
   valid: [
      `${LOCK_IMPORT}
     export const register = withUserLock(async ({ tx }, payload) => {
        return tx.insert(entityIndex).values(payload).returning();
     });`,
      `${LOCK_IMPORT}
     export const save = withUserLock(async ({ tx, actor }, payload) => {
        await tx.update(entityIndex).set(payload).where(match);
        await tx.insert(versionLog).values(payload);
     });`,
      // A named function passed to the wrapper is inside it too
      `${LOCK_IMPORT}
     export const remove = withUserLock(async function remove({ tx }, id) {
        await tx.delete(probe).where(match);
     });`,
      // Reads need no lock
      `export async function getEntity(tx, id) {
        return tx.select().from(entityIndex).where(match);
     }`,
      // A hash's update writes no table
      `import { createHash } from 'node:crypto';
     export function hashRequest(data) {
        return createHash('sha256').update(JSON.stringify(data)).digest('base64url');
     }`,
   ],
   invalid: [
      {
         code: 'export async function save(tx) { await tx.update(entityIndex).set({}); }',
         errors: [{ messageId: 'notLocked', data: { method: 'update' } }],
      },
      {
         // A helper hides the write from a wrapped caller, so it's reported too
         code: `${LOCK_IMPORT}
             async function logVersion(tx) { await tx.insert(versionLog).values({}); }
             export const save = withUserLock(async ({ tx }) => logVersion(tx));`,
         errors: [{ messageId: 'notLocked', data: { method: 'insert' } }],
      },
      {
         // A local look-alike doesn't take the lock
         code: `const withUserLock = (write) => write;
             export const save = withUserLock(async ({ tx }) => tx.delete(entityIndex));`,
         errors: [{ messageId: 'notLocked', data: { method: 'delete' } }],
      },
      {
         code: `${LOCK_IMPORT}
             export const save = otherWrapper(async ({ tx }) => tx.insert(entityIndex).values({}));`,
         errors: [{ messageId: 'notLocked', data: { method: 'insert' } }],
      },
      {
         // Only createHash is skipped: any other call's update still counts
         code: `export function save(tx) { return tx.select().update(entityIndex); }`,
         errors: [{ messageId: 'notLocked', data: { method: 'update' } }],
      },
      {
         // One wrapped write doesn't cover an unwrapped one in the same file
         code: `${LOCK_IMPORT}
             export const a = withUserLock(async ({ tx }) => tx.insert(entityIndex).values({}));
             export async function b(tx) { await tx.update(entityIndex).set({}); }`,
         errors: [{ messageId: 'notLocked', data: { method: 'update' } }],
      },
   ],
});
```

## Verify

The lint plugin is built code, so build it before you lint:

```bash
pnpm -C packages/eslint-plugin-sidekick build
pnpm turbo test --filter=@sidekick/eslint-plugin-sidekick --filter=@sidekick/features-registry --force --output-logs=full
pnpm turbo lint --output-logs=errors-only
```

Expected: **69** tests of the lint rules and **5** tests of the registry pass, and lint finds nothing. Continue with [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/09-code-integration-tests|part 6]].
