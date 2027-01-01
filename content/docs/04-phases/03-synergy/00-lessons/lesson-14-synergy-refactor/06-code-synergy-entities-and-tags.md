---
publish: true
id: build.phase-3.lesson-14.code-synergy-entities-and-tags
title: "Synergy Lesson 14 Code, Part 3: Entities, Tags and Versions"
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
   - database
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Code, Part 3 — Entities, Tags and Versions


This page has the final code of Synergy without its largest noun: the entry points, what two or more nouns use (`commons/`), and the nouns `entity`, `tag` and `version-history`. Relationships are [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/07-code-synergy-relationships|part 4]]. If you read only one folder, read `tag/`: four small operations show the whole pattern.

Work on the branch from [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|part 1]], from the repo root (`~/Projects/sidekick`). The code is the merged code, copied by a script from `9b69404`. **New file** and **Replace the whole file** show all of the file. **Change these lines** is a `diff` block with the whole change: remove the `-` lines and add the `+` lines. The numbers name the pull requests that made the change, so you can find the prompt for it in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|the walkthrough]].

## Entry points and configuration

Other packages import only `server.ts`, `contracts.ts` and `react.ts`. `createEntity` and `saveEntity` combine an entity with its relationships, so they are top-level files ([[D337]]). `db/schema.ts` is for drizzle-kit only.

### `packages/platform/synergy/drizzle.config.ts`

Replace the whole file. From #117.

```ts
import { defineConfig } from 'drizzle-kit';

const directUrl = process.env.DATABASE_DIRECT_URL;

if (!directUrl) {
   throw new Error('Missing DATABASE_DIRECT_URL environment variable');
}

export default defineConfig({
   schema: './src/db/schema.ts',
   out: './src/db/migrations',
   dialect: 'postgresql',
   // Each package records its applied migrations in its own table:
   // drizzle-kit applies only migrations newer than the newest row, so a shared
   // table would skip one package's older migrations.
   migrations: {
      table: '__drizzle_migrations_synergy',
   },
   dbCredentials: {
      url: directUrl,
   },
});
```

### `packages/platform/synergy/package.json`

Replace the whole file. From #117.

```json
{
   "name": "@sidekick/synergy",
   "version": "0.0.0",
   "private": true,
   "license": "MIT",
   "type": "module",
   "exports": {
      "./server": "./src/server.ts",
      "./contracts": "./src/contracts.ts",
      "./react": "./src/react.ts"
   },
   "scripts": {
      "db:generate": "drizzle-kit generate",
      "db:migrate": "drizzle-kit migrate",
      "lint": "eslint .",
      "test": "vitest run src --passWithNoTests",
      "test:integration": "vitest run tests/integration",
      "typecheck": "tsc -p tsconfig.json --noEmit"
   },
   "dependencies": {
      "@sidekick/core": "workspace:*",
      "drizzle-orm": "^0.45.4",
      "fractional-indexing": "^4.0.0",
      "server-only": "^0.0.1",
      "zod": "^4.6.7"
   },
   "devDependencies": {
      "@sidekick/test-utils": "workspace:*",
      "@types/node": "^24.19.5",
      "drizzle-kit": "^0.31.11",
      "vitest": "^5.1.2"
   }
}
```

### `packages/platform/synergy/src/contracts.ts`

Moved from `packages/platform/synergy/src/contracts/index.ts`. Replace the whole file. From #116, #117.

```ts
/**
 * Synergy's contracts: what the server and the browser share. No database
 * code, so either side may import it (D199).
 *
 * The list and member contracts are left out on purpose: the MVP makes solo
 * relationships only (D326). The API still accepts lists: their request
 * schemas live in './relationship/create-relationship/create-relationship', the
 * one operation that reads them. With the first screen that makes a list, move
 * them to './relationship/commons/contracts/' and export them here.
 */
export {
   SYNERGY_ERROR_CODE,
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
   supersedeConfirmationBodySchema,
   type SupersedeConfirmationBody,
   anchorReferencedBodySchema,
   type AnchorReferencedBody,
   deleteBlockedBodySchema,
   type DeleteBlockedBody,
   saveConflictBodySchema,
   type SaveConflict,
   type SaveConflictBody,
} from './commons/contracts/errors';
export {
   ENTITY_STATUSES,
   type EntityStatus,
   entitySchema,
   type Entity,
   EXPLICIT_ENTITY_STATUSES,
   type ExplicitEntityStatus,
   setEntityStatusRequestSchema,
   type SetEntityStatusRequest,
   entityReadSchema,
   type EntityRead,
} from './entity/commons/contracts/entity';
export {
   ENTITY_AVAILABILITIES,
   type EntityAvailability,
} from './entity/commons/contracts/entity-availability';
export {
   versionSchema,
   type Version,
   versionsPageSchema,
   type VersionsPage,
} from './version-history/commons/contracts/version';
export {
   RELATIONSHIP_KINDS,
   type RelationshipKind,
   RELATIONSHIP_TYPE_STATUSES,
   type RelationshipTypeStatus,
   relationshipTypeSchema,
   type RelationshipType,
} from './relationship/commons/contracts/relationship-type';
export {
   RELATIONSHIP_LABEL_MAX_LENGTH,
   createSoloRelationshipRequestSchema,
   relationshipSchema,
   type Relationship,
   updateRelationshipRequestSchema,
   type UpdateRelationshipRequest,
   relatedEntitySchema,
   type RelatedEntity,
   entityRelationshipSchema,
   type EntityRelationship,
   relationshipsPageSchema,
   type RelationshipsPage,
   RELATIONSHIP_DIRECTIONS,
   type RelationshipDirection,
   createMentionedRelationshipSchema,
   type CreateMentionedRelationship,
   createAnchoredRelationshipSchema,
   type CreateAnchoredRelationship,
} from './relationship/commons/contracts/relationship';
export {
   RELATIONSHIP_MARKS,
   type RelationshipMark,
   RELATIONSHIP_ATTENTION_LEVELS,
   type RelationshipAttentionLevel,
   relationshipRollUpSchema,
   type RelationshipRollUp,
} from './relationship/commons/contracts/relationship-marks';
export {
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   ANCHORED_TEXT_MAX_LENGTH,
   entityRefsSchema,
   type EntityRefs,
   type EntityAnchor,
   extractRefs,
} from './relationship/commons/contracts/entity-refs';
export {
   TAG_NAME_MAX_LENGTH,
   tagNameSchema,
   tagNameRequestSchema,
   type TagNameRequest,
   tagSchema,
   type Tag,
   tagsPageSchema,
   type TagsPage,
} from './tag/commons/contracts/tag';
```

### `packages/platform/synergy/src/create-entity.ts`

New file. From #122.

```ts
import { createOrReplay } from '@sidekick/core/api';

import type { SynergyContext } from './commons/context';
import type { EntityIndexRow } from './commons/entities';
import {
   registerEntity,
   type RegisterEntityPayload,
} from './entity/register-entity';
import {
   saveEntityRefs,
   type EntityRefsToSave,
} from './relationship/save-entity-refs/save-entity-refs';

/** What createEntity needs to create an entity together with the feature's own row */
export interface CreateEntityPayload<Row> extends RegisterEntityPayload {
   /** Reads the feature's row for the client's id, or `undefined` if there is none */
   find: () => Promise<Row | undefined>;
   /** Whether the row found is what this request would create; when it is not, the create answers 409 `id_in_use` */
   matches: (existing: Row) => boolean;
   /**
    * What the content refers to, with the relationships this create makes, or
    * `'none'` for an entity without rich text. Required, so that a feature
    * cannot store a text and forget its links (D337). A type that gets rich
    * text later changes `'none'` to its extracted refs in the same change: an
    * entity saved with `'none'` keeps the relationships it had.
    */
   refs: EntityRefsToSave | 'none';
   /** Inserts the feature's own row. Runs only for a new entity, after Synergy registered it. */
   insert: (entity: EntityIndexRow) => Promise<Row>;
}

/**
 * Creates an entity: registers it in Synergy, lets the feature insert its own
 * row, and saves what its content refers to, all in the endpoint's transaction
 * (D337). The notes package calls it from its create endpoint:
 *
 * ```ts
 * const { id, title, body } = request;
 *
 * return createEntity(context, {
 *    id,
 *    provider: FEATURE_KEY,
 *    type: ENTITY_TYPE.NOTE,
 *    displayName: title,
 *    title,
 *    refs: toRefsToSave(request), // a task passes 'none'
 *    find: () => findNote(context.tx, id),
 *    matches: (stored) =>
 *       stored.title === title && isDeepStrictEqual(stored.body, body),
 *    insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
 * });
 * ```
 *
 * Safe to repeat (D272): a repeated id gives the stored row when `matches`
 * says it is the same, and throws `id_in_use` when it is not. The refs are
 * saved also for a replay, because two texts can be equal while the
 * relationships they create differ: saveEntityRefs compares them.
 * @param context The endpoint's SynergyContext (D335)
 * @param payload The entity's names, its refs, and how to find, compare and insert the feature's row
 * @returns The feature's row, new or stored
 */
export async function createEntity<Row>(
   context: SynergyContext,
   payload: CreateEntityPayload<Row>,
): Promise<Row> {
   const { refs, find, matches, insert, ...registration } = payload;

   const row = await createOrReplay({
      find,
      matches,
      create: async () => insert(await registerEntity(context, registration)),
   });

   if (refs !== 'none') {
      await saveEntityRefs(context, {
         entityId: registration.id,
         refs,
         isNewVersion: false,
      });
   }

   return row;
}
```

### `packages/platform/synergy/src/create-entity.types.test.ts`

New file. From #122.

```ts
import { describe, expectTypeOf, it } from 'vitest';

import type { CreateEntityPayload } from './create-entity';
import type { SaveEntityPayload } from './save-entity';

// These checks run when the package type-checks. A feature cannot create or
// save an entity without `refs`, so it cannot store a text and forget its
// links (D337).
describe('the refs of createEntity and saveEntity', () => {
   it('are required', () => {
      expectTypeOf<Omit<CreateEntityPayload<unknown>, 'refs'>>().not.toExtend<
         CreateEntityPayload<unknown>
      >();
      expectTypeOf<
         Omit<SaveEntityPayload, 'refs'>
      >().not.toExtend<SaveEntityPayload>();
   });
});
```

### `packages/platform/synergy/src/db/schema.ts`

New file. From #117.

```ts
/**
 * Synergy's Drizzle tables. drizzle-kit reads this file to generate
 * migrations, so every table must be exported from here.
 */
export * from '../entity/db-schema/entity-index';
export * from '../version-history/db-schema/version-log';
export * from '../commons/db-schema/outbox';
export * from '../relationship/db-schema/relationship-types';
export * from '../relationship/db-schema/relationships';
export * from '../relationship/db-schema/idempotency-keys';
export * from '../tag/db-schema/tags';
export * from '../tag/db-schema/tag-applications';
```

### `packages/platform/synergy/src/save-entity.ts`

New file. From #122.

```ts
import type { SynergyContext } from './commons/context';
import type { EntityIndexRow } from './commons/entities';
import {
   saveEntityContent,
   type SaveEntityContentPayload,
} from './entity/save-entity-content';
import {
   saveEntityRefs,
   type EntityRefsToSave,
} from './relationship/save-entity-refs/save-entity-refs';

/** What saveEntity needs to save an edit */
export interface SaveEntityPayload extends SaveEntityContentPayload {
   /**
    * What the content refers to now, with the relationships this save makes,
    * or `'none'` for an entity without rich text. Required, so that a feature
    * cannot store a text and forget its links (D337). A type that gets rich
    * text later changes `'none'` to its extracted refs in the same change: an
    * entity saved with `'none'` keeps the relationships it had.
    */
   refs: EntityRefsToSave | 'none';
}

/**
 * Saves an edit to an entity: checks `contentSeq` and bumps the revision or
 * version (saveEntityContent), then brings its relationships in line with what
 * the content refers to (saveEntityRefs), in the endpoint's transaction
 * (D337). A feature calls it from its save endpoint, then updates its own row:
 *
 * ```ts
 * const entity = await saveEntity(context, {
 *    id,
 *    baselineContentSeq,
 *    bump,
 *    changeNote,
 *    displayName: title,
 *    title,
 *    refs: toRefsToSave(request), // a task writes 'none'
 * });
 * ```
 *
 * Throws what saveEntityContent and saveEntityRefs throw, such as
 * SynergyError `stale_content` or `save_conflict`.
 * @param context The endpoint's SynergyContext (D335)
 * @param payload The save's baseline, bump, names and refs
 * @returns The entity's index row after the save
 */
export async function saveEntity(
   context: SynergyContext,
   { refs, ...content }: SaveEntityPayload,
): Promise<EntityIndexRow> {
   const entity = await saveEntityContent(context, content);

   if (refs !== 'none') {
      await saveEntityRefs(context, {
         entityId: content.id,
         refs,
         isNewVersion: content.bump === 'version',
      });
   }

   return entity;
}
```

### `packages/platform/synergy/src/server.ts`

Replace the whole file. From #116, #117, #118, #120, #122.

```ts
import 'server-only';

/**
 * Synergy's server entry point: its endpoints, the way any package makes an
 * endpoint that works with entities (defineEntityEndpoint), and the functions
 * providers call inside their transaction. server-only makes a browser bundle
 * that imports it fail to build (D199).
 */
export {
   decideEntityAvailability,
   getEntity,
   type EntityIndexRow,
   type GetEntityOptions,
   type LinkableEntity,
} from './commons/entities';
export { SynergyError } from './commons/errors';
export type { EntityAccess, SynergyContext } from './commons/context';
export {
   createSynergyContextWrapper,
   defineEntityEndpoint,
} from './commons/entity-endpoint';
export {
   buildLinkableTypeKey,
   buildLinkableTypes,
   type LinkableTypeServer,
   type LinkableTypes,
} from './commons/linkable-type';
export { toEntity } from './entity/commons/entity-response';
export { createEntity, type CreateEntityPayload } from './create-entity';
export { saveEntity, type SaveEntityPayload } from './save-entity';
export type { EntityRefsToSave } from './relationship/save-entity-refs/save-entity-refs';
export { readEntityEndpoint } from './entity/read-entity';
export { changeEntityStatusEndpoint } from './entity/change-entity-status';
export { deleteEntity, type DeleteEntityPayload } from './entity/delete-entity';
export { listEntityVersionsEndpoint } from './version-history/list-versions';
export { listRelationshipTypesEndpoint } from './relationship/list-relationship-types';
export { createRelationshipEndpoint } from './relationship/create-relationship/create-relationship';
export { readRelationshipEndpoint } from './relationship/read-relationship';
export { updateRelationshipEndpoint } from './relationship/update-relationship';
export { deleteRelationshipEndpoint } from './relationship/delete-relationship';
export { listRelationshipsEndpoint } from './relationship/list-relationships';
export { moveRelationshipSnapshotEndpoint } from './relationship/move-relationship-snapshot';
export { applyTagEndpoint } from './tag/apply-tag';
export { removeTagEndpoint } from './tag/remove-tag';
export { renameTagEndpoint } from './tag/rename-tag';
export { listTagsEndpoint } from './tag/list-tags';
```

## `commons/`: what two or more nouns use

The context ([[D335]]), the endpoint for entities ([[D333]]), errors, actors, the outbox, paging, and the facts about entities, relationships and tags that more than one noun reads.

### `packages/platform/synergy/src/commons/contracts/errors.ts`

Moved from `packages/platform/synergy/src/contracts/errors.ts`. Change these lines. From #117, #118.

```diff
@@ -1,6 +1,6 @@
 import { z } from 'zod';
 
-import { HTTP_STATUS, type HttpStatus } from '@sidekick/core/http';
+import { HTTP_STATUS, type HttpErrorStatus } from '@sidekick/core/http';
 
 /**
  * Every error Synergy can answer with, by name. Keys only (D201): the client
@@ -44,7 +44,7 @@ export type SynergyErrorCode =
  * Record, so a new code without a status fails the typecheck.
  */
 export const SYNERGY_ERROR_STATUS: Readonly<
-   Record<SynergyErrorCode, HttpStatus>
+   Record<SynergyErrorCode, HttpErrorStatus>
 > = {
    [SYNERGY_ERROR_CODE.NOT_FOUND]: HTTP_STATUS.NOT_FOUND,
    [SYNERGY_ERROR_CODE.ID_IN_USE]: HTTP_STATUS.CONFLICT,
```

### `packages/platform/synergy/src/commons/db-schema/columns.ts`

Moved from `packages/platform/synergy/src/db/schema/columns.ts`. The content does not change. From #117.

### `packages/platform/synergy/src/commons/db-schema/outbox.ts`

Moved from `packages/platform/synergy/src/db/schema/outbox.ts`. Change these lines. From #117, #121.

```diff
@@ -13,6 +13,7 @@ import {
 } from 'drizzle-orm/pg-core';
 
 import { toUtcTimestamp } from '@sidekick/core/db/columns';
+import { createOwnRowCondition } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
 import {
@@ -20,7 +21,6 @@ import {
    createProvenanceChecks,
    provenance,
 } from './columns';
-import { createOwnRowCondition } from './policies';
 
 /**
  * Every kind of event Synergy writes. Keys only (D201). Each lesson adds the
@@ -55,7 +55,7 @@ export const outboxReader = pgRole('outbox_reader').existing();
  * Postgres's 64-bit transaction id. Drizzle has no built-in for it; it reads
  * as a string, because it can exceed JavaScript's safe integer range.
  */
-const xid8 = customType<{ data: string; driverData: string }>({
+export const xid8 = customType<{ data: string; driverData: string }>({
    dataType: () => 'xid8',
 });
 
```

### `packages/platform/synergy/src/commons/actor.ts`

Moved from `packages/platform/synergy/src/repository/actor.ts`. Replace the whole file. From #117.

```ts
import { sql } from 'drizzle-orm';

import type { ApiCaller } from '@sidekick/core/api';

import type { ACTOR_KINDS } from './db-schema/columns';

type ActorKind = (typeof ACTOR_KINDS)[number];

/** The system writing on its own: it has no id */
interface SystemAsActor {
   kind: 'system';
   id?: never;
}

/** A human, agent or API key writing: each has an id */
interface NonSystemAsActor {
   kind: Exclude<ActorKind, 'system'>;
   /** The id of the user, agent or API key */
   id: string;
}

/** Who is writing. Mirrors the provenance CHECK: only the system has no id. */
export type Actor = SystemAsActor | NonSystemAsActor;

/** SQL for the user withRLS set. RLS's WITH CHECK refuses any other user_id anyway. */
export const currentUserId = sql`current_setting('app.current_user_id')::uuid`;

/** An actor as a row's actor_kind and actor_id store it */
export function toActorColumns(actor: Actor): {
   actorKind: ActorKind;
   actorId: string | null;
} {
   return {
      actorKind: actor.kind,
      actorId: actor.id ?? null,
   };
}

/**
 * Who Synergy records as the writer of a request: the signed-in human, or the
 * API key the request used.
 */
export function identifyActor(caller: ApiCaller): Actor {
   if (caller.kind === 'session') {
      return { kind: 'human', id: caller.userId };
   }

   return { kind: 'api_key', id: caller.keyId };
}
```

### `packages/platform/synergy/src/commons/context.ts`

New file. From #118, #120.

```ts
import type { TxContext } from '@sidekick/core/db';

import type { Actor } from './actor';
import type { LinkableTypes } from './linkable-type';

/** What decides which entities a caller may see and link (decideEntityAvailability) */
export interface EntityAccess {
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Who does the work, in which transaction, and what they may see: what every
 * endpoint made by defineEntityEndpoint gets as its context (D335). A function
 * that writes, or whose answer depends on the caller, takes it as its first
 * argument. A function that only reads rows takes `tx`, and a pure decision
 * takes only the part it reads (EntityAccess).
 */
export interface SynergyContext extends TxContext, EntityAccess {
   /** The user who owns the data */
   userId: string;
   /** Who the rows and events of a write name as the writer */
   actor: Actor;
}
```

### `packages/platform/synergy/src/commons/entities.ts`

New file. From #117, #118, #120.

```ts
import { and, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import type { EntityStatus } from '../entity/commons/contracts/entity';
import type { EntityAvailability } from '../entity/commons/contracts/entity-availability';
import { entityIndex } from '../entity/db-schema/entity-index';
import { toActorColumns } from './actor';
import type { EntityAccess, SynergyContext } from './context';
import { SYNERGY_ERROR_CODE } from './contracts/errors';
import { SynergyError } from './errors';
import { buildLinkableTypeKey } from './linkable-type';
import { recordEvent } from './outbox';

/** The fields of an entity's index row that `decideEntityAvailability` reads */
export interface LinkableEntity extends Pick<
   EntityIndexRow,
   'provider' | 'type' | 'deletedAt'
> {}

/**
 * Decides what the caller may see of an entity, from its index row, the
 * registered types and the caller's enabled features. The entity may be either
 * end of a relationship, or one the caller opens. Pure: no database, no provider.
 *
 * The order matters: `unknown`, then `locked`, then `deleted`. A caller who
 * lacks the entitlement must not learn whether the entity was deleted, so a
 * locked entity never reaches the deleted check.
 *
 * `unknown` shows as little as `locked` does. Writes refuse it (requireLiveEntity);
 * reads must not throw on it, or one leftover row would break a whole list.
 * @param entity The entity's index row, or undefined when it has none
 * @param access The registered types and the caller's enabled features
 */
export function decideEntityAvailability(
   entity: LinkableEntity | undefined,
   { linkableTypes, enabledFeatures }: EntityAccess,
): EntityAvailability {
   // No row the caller can read: missing, erased or another user's
   if (!entity) {
      return 'unknown';
   }

   const registration = linkableTypes.get(
      buildLinkableTypeKey(entity.provider, entity.type),
   );
   if (!registration) {
      return 'unknown';
   }

   if (!enabledFeatures.includes(registration.entitlement)) {
      return 'locked';
   }

   return entity.deletedAt ? 'deleted' : 'live';
}

/** A row of entity_index, exactly as Drizzle returns it */
export interface EntityIndexRow extends InferSelectModel<typeof entityIndex> {}

/** What writeEntityStatus needs to move an entity to a status */
interface EntityStatusWrite {
   /** The entity's index row, read under the user lock */
   current: EntityIndexRow;
   /** The status it moves to */
   status: EntityStatus;
}

/**
 * Moves an entity to a status and records `entity.status_changed`. A metadata
 * write: no counter moves. The status it already has changes nothing and
 * records nothing.
 */
export const writeEntityStatus = withUserLock(async function writeEntityStatus(
   context: SynergyContext,
   { current, status }: EntityStatusWrite,
): Promise<EntityIndexRow> {
   const { tx, actor } = context;

   if (current.status === status) {
      return current;
   }

   const updated = requireRow(
      await tx
         .update(entityIndex)
         .set({
            status,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(eq(entityIndex.id, current.id))
         .returning(),
   );

   await recordEvent(context, {
      kind: 'entity.status_changed',
      subjectId: current.id,
      payload: { from: current.status, to: status },
   });

   return updated;
});

/** How getEntity looks up an entity */
export interface GetEntityOptions {
   /** Also return the entity if it is a tombstone */
   includeDeleted: boolean;
}

/** Reads one entity's index row, or `undefined` if the user has none with that id */
export async function getEntity(
   tx: RlsTx,
   id: string,
   options: GetEntityOptions,
): Promise<EntityIndexRow | undefined> {
   const [entity] = await tx
      .select()
      .from(entityIndex)
      .where(
         options.includeDeleted
            ? eq(entityIndex.id, id)
            : and(eq(entityIndex.id, id), isNull(entityIndex.deletedAt)),
      );
   return entity;
}

/**
 * Reads a live entity that the caller may open or link. This is the one check of
 * an entity's own entitlement (D324): one Synergy route serves every module, so
 * withApiGuard cannot know which feature to ask for.
 *
 * Throws SynergyError `locked` when the caller lacks the entity's entitlement,
 * deleted or not, and `not_found` for an entity that is missing, someone else's,
 * deleted or of a type nobody registered.
 */
export async function requireLiveEntity(
   context: SynergyContext,
   id: string,
): Promise<EntityIndexRow> {
   const entity = await getEntity(context.tx, id, { includeDeleted: true });
   const availability = decideEntityAvailability(entity, context);

   if (availability === 'locked') {
      throw new SynergyError(SYNERGY_ERROR_CODE.LOCKED);
   }

   if (availability !== 'live' || !entity) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return entity;
}
```

### `packages/platform/synergy/src/commons/entities.test.ts`

Moved from `packages/platform/synergy/src/api/relationship-state.test.ts`. Replace the whole file. From #116, #117, #120.

```ts
import { describe, expect, it } from 'vitest';

import { decideEntityAvailability, type LinkableEntity } from './entities';
import { buildLinkableTypeKey, type LinkableTypes } from './linkable-type';

const linkableTypes: LinkableTypes = new Map([
   [
      buildLinkableTypeKey('sandbox-notes', 'note'),
      {
         provider: 'sandbox-notes',
         type: 'note',
         entitlement: 'sandbox-notes',
      },
   ],
]);

const note: LinkableEntity = {
   provider: 'sandbox-notes',
   type: 'note',
   deletedAt: null,
};

describe('decideEntityAvailability', () => {
   it('is live for a registered, entitled, live target', () => {
      expect(
         decideEntityAvailability(note, {
            linkableTypes,
            enabledFeatures: ['sandbox-notes'],
         }),
      ).toBe('live');
   });

   it('is unknown when no provider registered the target type', () => {
      expect(
         decideEntityAvailability(
            { ...note, provider: 'sandbox-tasks', type: 'task' },
            { linkableTypes, enabledFeatures: ['sandbox-notes'] },
         ),
      ).toBe('unknown');
   });

   it('is locked when the caller lacks the type entitlement', () => {
      expect(
         decideEntityAvailability(note, {
            linkableTypes,
            enabledFeatures: ['sandbox-tasks'],
         }),
      ).toBe('locked');
   });

   it('is deleted for a tombstoned target the caller may see', () => {
      expect(
         decideEntityAvailability(
            { ...note, deletedAt: new Date() },
            { linkableTypes, enabledFeatures: ['sandbox-notes'] },
         ),
      ).toBe('deleted');
   });

   it('is unknown when the target has no index row', () => {
      expect(
         decideEntityAvailability(undefined, {
            linkableTypes,
            enabledFeatures: ['sandbox-notes'],
         }),
      ).toBe('unknown');
   });

   it('puts unknown before locked', () => {
      expect(
         decideEntityAvailability(undefined, {
            linkableTypes,
            enabledFeatures: ['sandbox-tasks'],
         }),
      ).toBe('unknown');
   });

   it('puts locked before deleted, so a locked caller never learns of a delete', () => {
      expect(
         decideEntityAvailability(
            { ...note, deletedAt: new Date() },
            { linkableTypes, enabledFeatures: ['sandbox-tasks'] },
         ),
      ).toBe('locked');
   });
});
```

### `packages/platform/synergy/src/commons/entity-endpoint.ts`

New file. From #118.

```ts
import {
   defineEndpoint,
   mapEndpointContext,
   type ApiContext,
   type Endpoint,
   type EndpointDefinition,
} from '@sidekick/core/api';

import { identifyActor } from './actor';
import type { SynergyContext } from './context';
import { buildLinkableTypes, type LinkableTypeServer } from './linkable-type';

/**
 * Makes an endpoint that works with entities, in any package (D333). Its
 * `handle` gets a SynergyContext: the transaction, the user, the actor, the
 * linkable types and the caller's enabled features. A route file gives it to
 * withApiGuard through the registry's `withSynergyContext`.
 * @param definition The schemas, the status, the ETag, and the work (see defineEndpoint)
 * @returns The endpoint, for `withSynergyContext`
 */
export function defineEntityEndpoint<
   Params = undefined,
   Query = undefined,
   Body = undefined,
>(
   definition: EndpointDefinition<SynergyContext, Params, Query, Body>,
): Endpoint<SynergyContext> {
   return defineEndpoint(definition);
}

/**
 * Creates `withSynergyContext`, which gives an entity endpoint its context, for
 * one set of linkable types. The features registry calls it once for the app,
 * because only the registry knows every type (D200).
 * @param registrations Every package's linkable types
 * @returns The wrapper that turns an entity endpoint into one withApiGuard takes
 */
export function createSynergyContextWrapper(
   registrations: ReadonlyArray<LinkableTypeServer>,
): (endpoint: Endpoint<SynergyContext>) => Endpoint<ApiContext> {
   const linkableTypes = buildLinkableTypes(registrations);

   return function withSynergyContext(endpoint) {
      return mapEndpointContext(
         endpoint,
         async ({ tx, caller, readEnabledFeatures }: ApiContext) => ({
            tx,
            userId: caller.userId,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
      );
   };
}
```

### `packages/platform/synergy/src/commons/entity-endpoint.types.test.ts`

New file. From #118.

```ts
import { describe, expect, it } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';

import { defineEntityEndpoint } from './entity-endpoint';

// This check runs when the package type-checks: the @ts-expect-error fails the
// typecheck if the line below it ever compiles.
describe('the types of an entity endpoint', () => {
   it('needs withSynergyContext before withApiGuard', () => {
      const endpoint = defineEntityEndpoint({
         handle: async ({ context }) => context.userId,
      });

      // @ts-expect-error the guard gives no SynergyContext: withSynergyContext makes it
      withApiGuard(endpoint);

      expect(endpoint).toBeDefined();
   });
});
```

### `packages/platform/synergy/src/commons/errors.ts`

New file. From #117, #118.

```ts
import { ApiError, type ApiErrorDetails } from '@sidekick/core/api';

import {
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
} from './contracts/errors';

/**
 * An expected failure of a Synergy operation, identified by its code (D334).
 * withApiGuard answers with the status SYNERGY_ERROR_STATUS gives the code,
 * and with `details` in the body beside it (`referencedBy` for
 * `confirmation_required`).
 */
export class SynergyError extends ApiError<SynergyErrorCode> {
   constructor(code: SynergyErrorCode, details?: ApiErrorDetails) {
      super(code, SYNERGY_ERROR_STATUS[code], details);
      this.name = 'SynergyError';
   }
}
```

### `packages/platform/synergy/src/commons/errors.test.ts`

New file. From #117, #118.

```ts
import { describe, expect, it } from 'vitest';

import { ApiError } from '@sidekick/core/api';

import {
   supersedeConfirmationBodySchema,
   SYNERGY_ERROR_CODE,
   type SynergyErrorCode,
} from './contracts/errors';
import { SynergyError } from './errors';

const CASES: [SynergyErrorCode, number][] = [
   [SYNERGY_ERROR_CODE.NOT_FOUND, 404],
   [SYNERGY_ERROR_CODE.STALE_CONTENT, 409],
];

describe('SynergyError', () => {
   it.each(CASES)('answers %s with %i and a code-only body', (code, status) => {
      const error = new SynergyError(code);

      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(status);
      expect(error.toBody()).toEqual({ code });
   });

   it('puts the details in the body, beside the code', () => {
      const error = new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
         referencedBy: 3,
      });

      expect(error.status).toBe(409);
      expect(supersedeConfirmationBodySchema.parse(error.toBody())).toEqual({
         code: 'confirmation_required',
         referencedBy: 3,
      });
   });
});
```

### `packages/platform/synergy/src/commons/linkable-type.ts`

Moved from `packages/platform/synergy/src/registration/linkable-type.ts`. Replace the whole file. From #117, #118.

```ts
/**
 * The server half of a linkable type's registration (D200). The package that
 * provides the type writes one; the features registry collects them into a
 * list and hands it to Synergy as data, so Synergy never imports a provider.
 * `resolve` arrives in part 3b. An anchor needs nothing from the provider here:
 * the provider's own save carries it (D301).
 */
export interface LinkableTypeServer {
   /** The registering package's key, as in `entity_index.provider`: 'sandbox-notes' */
   readonly provider: string;
   /** The entity type, as in `entity_index.type`: 'note' */
   readonly type: string;
   /** The feature key whose entitlement gates relationships to this type */
   readonly entitlement: string;
}

/** Every registered linkable type, keyed by `buildLinkableTypeKey` */
export type LinkableTypes = ReadonlyMap<string, LinkableTypeServer>;

/**
 * The key a registration is stored under: a type is scoped to its provider
 * (D200), so two providers may both register 'note'.
 */
export function buildLinkableTypeKey(provider: string, type: string): string {
   return `${provider}/${type}`;
}

/**
 * Turns registrations into the lookup Synergy reads. Throws on two
 * registrations for the same provider and type: the second would silently
 * replace the first.
 * @param registrations Every package's linkable types
 */
export function buildLinkableTypes(
   registrations: ReadonlyArray<LinkableTypeServer>,
): LinkableTypes {
   const map = new Map<string, LinkableTypeServer>();

   for (const reg of registrations) {
      const key = buildLinkableTypeKey(reg.provider, reg.type);
      if (map.has(key)) {
         throw new Error(`Duplicate linkable type: ${key}`);
      }
      map.set(key, reg);
   }

   return map;
}
```

### `packages/platform/synergy/src/commons/linkable-type.test.ts`

New file. From #118.

```ts
import { describe, expect, it } from 'vitest';

import { buildLinkableTypeKey, buildLinkableTypes } from './linkable-type';

describe('buildLinkableTypes', () => {
   const registration = {
      provider: 'sandbox-notes',
      type: 'note',
      entitlement: 'sandbox-notes',
   };

   it('keys each registration by its provider and type', () => {
      expect([...buildLinkableTypes([registration]).keys()]).toEqual([
         buildLinkableTypeKey('sandbox-notes', 'note'),
      ]);
   });

   it('throws on a duplicate provider and type', () => {
      expect(() => buildLinkableTypes([registration, registration])).toThrow(
         'Duplicate linkable type: sandbox-notes/note',
      );
   });
});
```

### `packages/platform/synergy/src/commons/outbox.ts`

Moved from `packages/platform/synergy/src/repository/outbox.ts`. Change these lines. From #117, #120.

```diff
@@ -1,8 +1,9 @@
-import { withUserLock, type RlsTx } from '@sidekick/core/db';
+import { withUserLock } from '@sidekick/core/db';
 
-import type { EntityStatus } from '../contracts/entity';
-import { outbox, type OUTBOX_EVENT_KINDS } from '../db/schema/outbox';
-import { currentUserId, toActorColumns, type Actor } from './actor';
+import type { EntityStatus } from '../entity/commons/contracts/entity';
+import { currentUserId, toActorColumns } from './actor';
+import type { SynergyContext } from './context';
+import { outbox, type OUTBOX_EVENT_KINDS } from './db-schema/outbox';
 
 /** One of the kinds in OUTBOX_EVENT_KINDS */
 type OutboxEventKind = (typeof OUTBOX_EVENT_KINDS)[number];
@@ -68,8 +69,6 @@ interface OutboxPayloads {
 interface OutboxEventBase {
    /** The entity, relationship or tag the event is about */
    subjectId: string;
-   /** Who made the change */
-   actor: Actor;
 }
 
 /** An event of one kind, with that kind's payload */
@@ -85,11 +84,11 @@ export type OutboxEvent = {
 
 /**
  * Writes one event to the outbox in the caller's transaction, so the event
- * commits or rolls back with the change it describes. No RETURNING:
- * app_runtime may insert into the outbox but not read it.
+ * commits or rolls back with the change it describes. The context's actor made
+ * the change. No RETURNING: app_runtime may insert into the outbox but not read it.
  */
 export const recordEvent = withUserLock(async function recordEventWrite(
-   tx,
+   { tx, actor }: SynergyContext,
    event: OutboxEvent,
 ): Promise<void> {
    await tx.insert(outbox).values({
@@ -97,7 +96,7 @@ export const recordEvent = withUserLock(async function recordEventWrite(
       kind: event.kind,
       subjectId: event.subjectId,
       payload: event.payload,
-      ...toActorColumns(event.actor),
+      ...toActorColumns(actor),
    });
 });
 
@@ -106,10 +105,10 @@ export const recordEvent = withUserLock(async function recordEventWrite(
  * time, not in parallel: readers see them in the order they happened.
  */
 export async function recordEvents(
-   tx: RlsTx,
+   context: SynergyContext,
    events: ReadonlyArray<OutboxEvent>,
 ): Promise<void> {
    for (const event of events) {
-      await recordEvent(tx, event);
+      await recordEvent(context, event);
    }
 }
```

### `packages/platform/synergy/src/commons/paging.ts`

Moved from `packages/platform/synergy/src/api/paging.ts`. Replace the whole file. From #117, #118.

```ts
import { z } from 'zod';

import { SYNERGY_ERROR_CODE } from './contracts/errors';
import { SynergyError } from './errors';

/** The query of a list with no filters: where the page starts, or nothing for the first page */
export const pageQuerySchema = z.object({ cursor: z.string().optional() });

/** One page of a list. `nextCursor` is null on the last page. */
interface Page<Row> {
   items: Row[];
   nextCursor: string | null;
}

/**
 * A cursor for the next page: the position the previous page ended on. Opaque
 * on purpose (base64url JSON), so clients pass it back as it is and never
 * build one; what it holds can change without breaking them.
 */
export function encodeCursor(position: object): string {
   return Buffer.from(JSON.stringify(position)).toString('base64url');
}

/**
 * The position a cursor holds, or `undefined` for no cursor: the first page.
 * Throws SynergyError `invalid_cursor` (400) for a cursor this API didn't
 * make, or one of another list: the schema is the list's own.
 */
export function decodeCursor<Position>(
   cursor: string | undefined,
   schema: z.ZodType<Position>,
): Position | undefined {
   if (cursor === undefined) {
      return undefined;
   }

   try {
      return schema.parse(
         JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')),
      );
   } catch {
      throw new SynergyError(SYNERGY_ERROR_CODE.INVALID_CURSOR);
   }
}

/**
 * How many rows to read for a page: one more than the page holds. If that
 * extra row comes back, there is a next page.
 */
export function toFetchLimit(pageSize: number): number {
   return pageSize + 1;
}

/**
 * Cuts the rows read with `toFetchLimit` down to one page. The cursor comes
 * from the last row kept, and only when the extra row proved there is more.
 */
export function createPage<Row>(
   rows: readonly Row[],
   pageSize: number,
   toCursor: (lastRow: Row) => string,
): Page<Row> {
   const items = rows.slice(0, pageSize);
   const last = items.at(-1);
   const hasMore = rows.length > pageSize;

   return {
      items,
      nextCursor: hasMore && last !== undefined ? toCursor(last) : null,
   };
}
```

### `packages/platform/synergy/src/commons/paging.test.ts`

Moved from `packages/platform/synergy/src/api/paging.test.ts`. Change these lines. From #117, #118.

```diff
@@ -18,8 +18,14 @@ describe('cursor', () => {
       ['a position below 1', encodeCursor({ before: 0 })],
       ['a fractional position', encodeCursor({ before: 2.5 })],
       ['an empty string', ''],
-   ])('refuses %s', (_, cursor) => {
-      expect(decodeCursor(cursor, positionSchema)).toBeUndefined();
+   ])('refuses %s with invalid_cursor', (_, cursor) => {
+      expect(() => decodeCursor(cursor, positionSchema)).toThrow(
+         expect.objectContaining({ code: 'invalid_cursor', status: 400 }),
+      );
+   });
+
+   it('answers no position for no cursor: the first page', () => {
+      expect(decodeCursor(undefined, positionSchema)).toBeUndefined();
    });
 });
 
```

### `packages/platform/synergy/src/commons/relationship-row.ts`

New file. From #115, #117.

```ts
import type { InferSelectModel } from 'drizzle-orm';

import type { RelationshipRole } from '../relationship/commons/contracts/relationship';
import type { relationships } from '../relationship/db-schema/relationships';
import type { RelationshipEnds } from './outbox';

/** A row of relationships as Drizzle returns it: the columns of every role, so most can be null */
export interface FlatRelationshipRow extends InferSelectModel<
   typeof relationships
> {}

/** The row of a solo: one link from a source to a target */
export interface SoloRelationshipRow extends FlatRelationshipRow {
   role: 'solo';
   toId: string;
   toVersion: number;
   toRevision: number;
   parentId: null;
   position: null;
}

/** The row of a member: a link with a target, its list and its place in that list */
export interface MemberRelationshipRow extends FlatRelationshipRow {
   role: 'member';
   toId: string;
   toVersion: number;
   toRevision: number;
   parentId: string;
   position: string;
}

/** The row of a list: it has members, and no target of its own */
export interface ListRelationshipRow extends FlatRelationshipRow {
   role: 'list';
   toId: null;
   toVersion: null;
   toRevision: null;
   parentId: null;
   position: null;
}

/** A row that has a target: a solo or a member */
export type TargetedRelationshipRow =
   SoloRelationshipRow | MemberRelationshipRow;

/** A row of relationships. Its `role` says which columns it has (D331). */
export type RelationshipRow = TargetedRelationshipRow | ListRelationshipRow;

const areAllNull = (columns: unknown[]) =>
   columns.every((column) => column === null);

const isNoneNull = (columns: unknown[]) =>
   columns.every((column) => column !== null);

/**
 * Tells whether a row has the columns of its role and no column of another
 * role. The table enforces the same with `relationships_target_check` and
 * `relationships_member_check`.
 */
function hasColumnsOfRole(row: FlatRelationshipRow): row is RelationshipRow {
   const target = [row.toId, row.toVersion, row.toRevision];
   const placeInList = [row.parentId, row.position];

   switch (row.role) {
      case 'solo':
         return isNoneNull(target) && areAllNull(placeInList);
      case 'member':
         return isNoneNull(target) && isNoneNull(placeInList);
      case 'list':
         return areAllNull(target) && areAllNull(placeInList);
   }
}

/**
 * Narrows a row to the shape of its role, as it leaves the database. The
 * table's CHECK constraints guarantee that shape, so a row that does not have
 * it is a bug.
 */
export function toRelationshipRow(row: FlatRelationshipRow): RelationshipRow {
   if (!hasColumnsOfRole(row)) {
      throw new Error(
         `Relationship ${row.id} does not have the columns of a ${row.role}`,
      );
   }

   return row;
}

function hasRole<Role extends RelationshipRole>(
   row: RelationshipRow,
   roles: ReadonlyArray<Role>,
): row is Extract<RelationshipRow, { role: Role }> {
   return roles.some((role) => role === row.role);
}

/**
 * Narrows a row to the roles that the caller's query or insert can give it.
 * Any other role is a bug in the caller, so it throws.
 */
export function requireRelationshipRole<Role extends RelationshipRole>(
   row: FlatRelationshipRow,
   ...roles: Role[]
): Extract<RelationshipRow, { role: Role }> {
   const relationship = toRelationshipRow(row);
   if (!hasRole(relationship, roles)) {
      throw new Error(
         `Relationship ${row.id} is a ${row.role}, not a ${roles.join(' or a ')}`,
      );
   }

   return relationship;
}

/** The entities a row joins, for an outbox payload */
export function toRelationshipEnds(row: FlatRelationshipRow): RelationshipEnds {
   return { fromId: row.fromId, toId: row.toId ?? undefined };
}
```

### `packages/platform/synergy/src/commons/relationship-row.test.ts`

New file. From #115, #117.

```ts
import { describe, expect, it } from 'vitest';

import {
   requireRelationshipRole,
   toRelationshipRow,
   type FlatRelationshipRow,
} from './relationship-row';

// Only the columns that depend on the role matter; the rest fill the row's type
const solo = {
   id: 'relationship-1',
   role: 'solo',
   toId: 'b',
   toVersion: 3,
   toRevision: 0,
   parentId: null,
   position: null,
} as FlatRelationshipRow;

const member: FlatRelationshipRow = {
   ...solo,
   role: 'member',
   parentId: 'list-1',
   position: 'a0',
};

const list: FlatRelationshipRow = {
   ...solo,
   role: 'list',
   toId: null,
   toVersion: null,
   toRevision: null,
};

describe('toRelationshipRow', () => {
   it.each([solo, member, list])('reads a $role', (row) => {
      expect(toRelationshipRow(row)).toBe(row);
   });

   it.each([
      ['a solo without its target version', { ...solo, toVersion: null }],
      ['a solo with a place in a list', { ...solo, position: 'a0' }],
      ['a member without its list', { ...member, parentId: null }],
      ['a member without a target', { ...member, toId: null }],
      ['a list with a target', { ...list, toId: 'b' }],
   ])('throws for %s', (_name, row) => {
      expect(() => toRelationshipRow(row)).toThrow(
         `Relationship relationship-1 does not have the columns of a ${row.role}`,
      );
   });
});

describe('requireRelationshipRole', () => {
   it('answers a row that has one of the roles', () => {
      expect(requireRelationshipRole(member, 'solo', 'member')).toBe(member);
   });

   it('throws for a row of another role', () => {
      expect(() => requireRelationshipRole(list, 'solo', 'member')).toThrow(
         'Relationship relationship-1 is a list, not a solo or a member',
      );
   });
});
```

### `packages/platform/synergy/src/commons/relationship-staleness.ts`

Moved from `packages/platform/synergy/src/api/relationship-staleness.ts`. Replace the whole file. From #116, #117.

```ts
import type { EntityStatus } from '../entity/commons/contracts/entity';
import type { EntityAvailability } from '../entity/commons/contracts/entity-availability';
import type {
   RelationshipAttentionLevel,
   RelationshipMark,
} from '../relationship/commons/contracts/relationship-marks';
import type { RelationshipKind } from '../relationship/commons/contracts/relationship-type';

/** An entity's two content counters */
interface Counter {
   version: number;
   revision: number;
}

/** What `decideRelationshipStaleness` reads */
export interface RelationshipStalenessInput {
   kind: RelationshipKind;
   // Already decided by `decideEntityAvailability`
   targetAvailability: EntityAvailability;
   // The reference's `to_version` and `to_revision`
   snapshot: Counter;
   // Whether a new version of the target removed the words it points at
   isAnchorRemoved: boolean;
   // The target's index row
   target: Counter & { status: EntityStatus };
}

/** A relationship's marks: what moved, and how loudly to show it */
export interface RelationshipStaleness {
   mark?: RelationshipMark;
   attention?: RelationshipAttentionLevel;
}

/** The availabilities in which a reader may learn what happened to the target */
const ENTITY_AVAILABILITIES_TO_MARK: ReadonlyArray<EntityAvailability> = [
   'live',
   'deleted',
];

/** Target statuses that call for attention whatever the counters say */
const ENTITY_STATUSES_TO_MARK_URGENT: ReadonlyArray<EntityStatus> = [
   'deprecated',
   'superseded',
];

/**
 * Decides a relationship's mark and attention by comparing its snapshot with
 * the target's current counters. Pure: no database. A removed anchor wins over
 * both counters. The two counters are independent (a version save keeps
 * `revision`), so the version is checked first and `changed` wins over `edited`.
 *
 * An association, and a `locked` or `unknown` target, get no marks: an urgent dot
 * on a locked target would tell the caller it changed or was deleted.
 */
export function decideRelationshipStaleness(
   input: RelationshipStalenessInput,
): RelationshipStaleness {
   const { kind, targetAvailability, target } = input;

   if (
      kind !== 'reference' ||
      !ENTITY_AVAILABILITIES_TO_MARK.includes(targetAvailability)
   ) {
      return {};
   }

   const mark = decideMark(input);
   const attention = decideAttention(mark, target.status, targetAvailability);

   return {
      mark,
      attention,
   };
}

function decideMark({
   isAnchorRemoved,
   snapshot,
   target,
}: RelationshipStalenessInput): RelationshipMark | undefined {
   if (isAnchorRemoved) {
      return 'anchor_removed';
   }
   if (target.version > snapshot.version) {
      return 'changed';
   }

   return target.revision > snapshot.revision ? 'edited' : undefined;
}

function decideAttention(
   mark: RelationshipMark | undefined,
   targetStatus: EntityStatus,
   targetAvailability: EntityAvailability,
): RelationshipAttentionLevel | undefined {
   if (
      mark === 'anchor_removed' ||
      mark === 'changed' ||
      targetAvailability === 'deleted' ||
      ENTITY_STATUSES_TO_MARK_URGENT.includes(targetStatus)
   ) {
      return 'urgent';
   }

   return mark === 'edited' ? 'standard' : undefined;
}
```

### `packages/platform/synergy/src/commons/relationship-staleness.test.ts`

Moved from `packages/platform/synergy/src/api/relationship-staleness.test.ts`. Replace the whole file. From #116, #117.

```ts
import { describe, expect, it } from 'vitest';

import {
   decideRelationshipStaleness,
   type RelationshipStalenessInput,
} from './relationship-staleness';

// A reference whose snapshot matches its live, active target
const fresh: RelationshipStalenessInput = {
   kind: 'reference',
   targetAvailability: 'live',
   snapshot: { version: 2, revision: 3 },
   isAnchorRemoved: false,
   target: { version: 2, revision: 3, status: 'active' },
};

type Overrides = Omit<Partial<RelationshipStalenessInput>, 'target'> & {
   target?: Partial<RelationshipStalenessInput['target']>;
};

const decide = (overrides: Overrides = {}) =>
   decideRelationshipStaleness({
      ...fresh,
      ...overrides,
      target: { ...fresh.target, ...overrides.target },
   });

describe('decideRelationshipStaleness', () => {
   it('has no mark and no attention when the snapshot matches the target', () => {
      expect(decide()).toEqual({});
   });

   it('is edited and standard when only the revision is ahead', () => {
      expect(decide({ target: { revision: 4 } })).toEqual({
         mark: 'edited',
         attention: 'standard',
      });
   });

   it('is changed and urgent when the version is ahead', () => {
      expect(decide({ target: { version: 3 } })).toEqual({
         mark: 'changed',
         attention: 'urgent',
      });
   });

   it('is changed when the version is ahead and the revision stayed', () => {
      // A version save keeps `revision`: the counters are independent
      expect(decide({ target: { version: 3, revision: 3 } }).mark).toBe(
         'changed',
      );
   });

   it('is changed, not edited, when both are ahead', () => {
      expect(decide({ target: { version: 3, revision: 4 } }).mark).toBe(
         'changed',
      );
   });

   it('is anchor_removed and urgent whatever the counters say', () => {
      const expected = { mark: 'anchor_removed', attention: 'urgent' };

      expect(decide({ isAnchorRemoved: true })).toEqual(expected);
      expect(
         decide({
            isAnchorRemoved: true,
            target: { version: 3, revision: 4 },
         }),
      ).toEqual(expected);
   });

   it('gives an association no mark for a removed anchor', () => {
      expect(decide({ kind: 'association', isAnchorRemoved: true })).toEqual(
         {},
      );
   });

   it.each(['deprecated', 'superseded'] as const)(
      'is urgent for a %s target with nothing moved',
      (status) => {
         expect(decide({ target: { status } })).toEqual({
            attention: 'urgent',
         });
      },
   );

   it('is urgent for a deleted target, keeping the mark of the counters', () => {
      expect(decide({ targetAvailability: 'deleted' })).toEqual({
         attention: 'urgent',
      });
   });

   it('keeps the mark and goes urgent for an edited, deprecated target', () => {
      expect(decide({ target: { revision: 4, status: 'deprecated' } })).toEqual(
         { mark: 'edited', attention: 'urgent' },
      );
   });

   it('gives an association no mark and no attention, whatever moved', () => {
      expect(
         decide({
            kind: 'association',
            target: { version: 9, revision: 9, status: 'deprecated' },
         }),
      ).toEqual({});
   });

   it.each(['locked', 'unknown'] as const)(
      'gives a %s target no mark and no attention, whatever moved',
      (targetAvailability) => {
         expect(
            decide({
               targetAvailability,
               target: { version: 9, revision: 9, status: 'deprecated' },
            }),
         ).toEqual({});
      },
   );
});
```

### `packages/platform/synergy/src/commons/relationships.ts`

New file. From #117.

```ts
import { and, countDistinct, eq, isNull, sql, type SQL } from 'drizzle-orm';

import { requireRow, type RlsTx } from '@sidekick/core/db';

import { relationshipTypes } from '../relationship/db-schema/relationship-types';
import { relationships } from '../relationship/db-schema/relationships';

/**
 * How many entities hold a live reference to an entity: the entities that
 * superseding it would mark `urgent` (lesson 7), and that block its delete.
 * Associations are left out, and an entity with several references to it
 * counts once.
 */
export async function countReferencers(
   tx: RlsTx,
   entityId: string,
): Promise<number> {
   const { referencers } = requireRow(
      await tx
         .select({ referencers: countDistinct(relationships.fromId) })
         .from(relationships)
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.toId, entityId),
               isNull(relationships.deletedAt),
               eq(relationshipTypes.kind, 'reference'),
            ),
         ),
   );

   return referencers;
}

/**
 * The columns that turn a live relationship into a tombstone: when it was deleted,
 * and the batch it belongs to (a restore brings back one whole batch).
 */
export function createTombstone(deletionBatchId: string): {
   deletedAt: SQL;
   deletionBatchId: string;
} {
   return {
      deletedAt: sql`now()`,
      deletionBatchId,
   };
}
```

### `packages/platform/synergy/src/commons/tags.ts`

New file. From #117.

```ts
import type { InferSelectModel } from 'drizzle-orm';

import type { Tag } from '../tag/commons/contracts/tag';
import type { tags } from '../tag/db-schema/tags';

/** A row of tags, exactly as Drizzle returns it */
export interface TagRow extends InferSelectModel<typeof tags> {}

/** Maps a tags row to the Tag the API returns */
export function toTag(row: TagRow): Tag {
   return { id: row.id, name: row.name };
}
```

## `entity/`

Read `read-entity.ts` first.

### `packages/platform/synergy/src/entity/commons/contracts/entity-availability.ts`

New file. From #116, #117.

```ts
/**
 * What this caller may see of an entity, decided on the server before any
 * resolver runs: `live` (everything), `unknown` (no provider registered the
 * entity's type; shown like `locked`), `locked` (the caller lacks the type's
 * entitlement) or `deleted`. It belongs to the entity, not to the link that
 * points at it: a live link can point at a deleted entity.
 */
export const ENTITY_AVAILABILITIES = [
   'live',
   'unknown',
   'locked',
   'deleted',
] as const;

/** An entity's availability to the caller. One of `ENTITY_AVAILABILITIES` values. */
export type EntityAvailability = (typeof ENTITY_AVAILABILITIES)[number];
```

### `packages/platform/synergy/src/entity/commons/contracts/entity.ts`

Moved from `packages/platform/synergy/src/contracts/entity.ts`. Change these lines. From #117.

```diff
@@ -1,7 +1,7 @@
 import { z } from 'zod';
 
-import { relationshipRollUpSchema } from './relationship-marks';
-import { tagSchema } from './tag';
+import { relationshipRollUpSchema } from '../../../relationship/commons/contracts/relationship-marks';
+import { tagSchema } from '../../../tag/commons/contracts/tag';
 
 /**
  * The statuses a user can set by hand. Superseded is set only when another
```

### `packages/platform/synergy/src/entity/db-schema/entity-index.ts`

Moved from `packages/platform/synergy/src/db/schema/entity-index.ts`. Change these lines. From #117, #121.

```diff
@@ -13,20 +13,20 @@ import {
    tombstone,
    toUtcTimestamp,
 } from '@sidekick/core/db/columns';
+import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
-import { ENTITY_STATUSES } from '../../contracts/entity';
 import {
    createInListCheck,
    createProvenanceChecks,
    provenance,
-} from './columns';
-import { createOwnRowsPolicy } from './policies';
+} from '../../commons/db-schema/columns';
+import { ENTITY_STATUSES } from '../commons/contracts/entity';
 
 /**
  * One row per entity any provider owns: its identity, names, status and version counters.
  * Delete model: soft delete, tombstones visible (D66). RLS compares only
- * user_id; the repository filters deleted_at in each query that wants live rows.
+ * user_id; each query that wants live rows filters deleted_at itself.
  */
 export const entityIndex = pgTable(
    'entity_index',
```

### `packages/platform/synergy/src/entity/commons/entity-response.ts`

New file. From #117, #118, #120.

```ts
import { and, asc, eq, getTableColumns, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { SynergyContext } from '../../commons/context';
import type { EntityIndexRow } from '../../commons/entities';
import { toTag, type TagRow } from '../../commons/tags';
import { tagApplications } from '../../tag/db-schema/tag-applications';
import { tags } from '../../tag/db-schema/tags';
import type { Entity, EntityRead } from './contracts/entity';
import { decideRollUp, listOutgoingReferences, toRollUpItem } from './roll-up';

/** Reads the tags on an entity, sorted by name */
async function listEntityTags(tx: RlsTx, entityId: string): Promise<TagRow[]> {
   return tx
      .select(getTableColumns(tags))
      .from(tagApplications)
      .innerJoin(tags, eq(tags.id, tagApplications.tagId))
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            isNull(tagApplications.deletedAt),
            isNull(tags.deletedAt),
         ),
      )
      .orderBy(asc(tags.name));
}

/** Maps an entity_index row to the Entity the API returns */
export function toEntity(row: EntityIndexRow): Entity {
   return {
      id: row.id,
      provider: row.provider,
      type: row.type,
      displayName: row.displayName,
      title: row.title ?? undefined,
      status: row.status,
      version: row.version,
      revision: row.revision,
      contentSeq: row.contentSeq,
      editedAt: row.editedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * Reads what the API answers for an entity: its index fields, the roll-up of
 * its outgoing references and its tags. The read and the status change both
 * answer this, so their ETags agree. The roll-up depends on what the caller
 * may see.
 */
export async function readEntityWithDetails(
   context: SynergyContext,
   row: EntityIndexRow,
): Promise<EntityRead> {
   const references = await listOutgoingReferences(context.tx, row.id);
   const tags = await listEntityTags(context.tx, row.id);

   return {
      ...toEntity(row),
      rollUp: decideRollUp(
         references.map((reference) => toRollUpItem(reference, context)),
      ),
      tags: tags.map(toTag),
   };
}
```

### `packages/platform/synergy/src/entity/commons/roll-up.ts`

New file. From #117, #120.

```ts
import { and, eq, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { EntityAccess } from '../../commons/context';
import {
   decideEntityAvailability,
   type EntityIndexRow,
} from '../../commons/entities';
import {
   requireRelationshipRole,
   type TargetedRelationshipRow,
} from '../../commons/relationship-row';
import {
   decideRelationshipStaleness,
   type RelationshipStaleness,
} from '../../commons/relationship-staleness';
import type {
   RelationshipAttentionLevel,
   RelationshipRollUp,
} from '../../relationship/commons/contracts/relationship-marks';
import { relationshipTypes } from '../../relationship/db-schema/relationship-types';
import { relationships } from '../../relationship/db-schema/relationships';
import { entityIndex } from '../db-schema/entity-index';

/** A live outgoing reference with its target's index row */
interface OutgoingReferenceRow {
   relationship: TargetedRelationshipRow;
   /** The target's index row; it may be a tombstone */
   target: EntityIndexRow;
}

/**
 * Every live reference from an entity, each with its target's index row, in
 * one statement on `relationships_from_id_idx`. Associations are left out:
 * only a reference can be stale. A deleted target still comes back (its
 * tombstone), because a deleted target calls for attention. Oldest first.
 * RLS limits all three tables to the user's own rows.
 */
export async function listOutgoingReferences(
   tx: RlsTx,
   entityId: string,
): Promise<OutgoingReferenceRow[]> {
   const rows = await tx
      .select({ relationship: relationships, target: entityIndex })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relationships.toId))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(relationships.fromId, entityId),
            isNull(relationships.deletedAt),
            eq(relationshipTypes.kind, 'reference'),
         ),
      )
      // A stable order keeps the roll-up's ids, and so the ETag, the same
      // from one read to the next
      .orderBy(relationships.createdAt, relationships.id);

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireRelationshipRole(row.relationship, 'solo', 'member'),
   }));
}

/** One outgoing reference as the roll-up reads it */
interface RelationshipRollUpItem extends RelationshipStaleness {
   id: string;
}

/** Attention levels, strongest first: the roll-up takes the first one any reference has */
const ATTENTION_STRONGEST_FIRST: ReadonlyArray<RelationshipAttentionLevel> = [
   'urgent',
   'standard',
];

/**
 * Rolls the staleness of an entity's outgoing references up into one answer:
 * the strongest attention among them, and the references at that level. Pure.
 * @param items The entity's live outgoing references, each already decided
 */
export function decideRollUp(
   items: ReadonlyArray<RelationshipRollUpItem>,
): RelationshipRollUp {
   const attention = ATTENTION_STRONGEST_FIRST.find((level) =>
      items.some((item) => item.attention === level),
   );

   if (!attention) {
      return { relationshipIds: [] };
   }

   const relationshipIds = items
      .filter((item) => item.attention === attention)
      .map((item) => item.id);

   return { attention, relationshipIds };
}

/**
 * Maps an outgoing reference to what `decideRollUp` reads: its id and its
 * staleness, decided in the same order as a list item (availability, then marks).
 */
export function toRollUpItem(
   { relationship, target }: OutgoingReferenceRow,
   access: EntityAccess,
): RelationshipRollUpItem {
   return {
      id: relationship.id,
      ...decideRelationshipStaleness({
         // listOutgoingReferences returns references only
         kind: 'reference',
         targetAvailability: decideEntityAvailability(target, access),
         snapshot: {
            version: relationship.toVersion,
            revision: relationship.toRevision,
         },
         isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
         target,
      }),
   };
}
```

### `packages/platform/synergy/src/entity/commons/roll-up.test.ts`

New file. From #117.

```ts
import { describe, expect, it } from 'vitest';

import { decideRollUp } from './roll-up';

describe('decideRollUp', () => {
   const idA = '0198a5a0-0000-7000-8000-00000000000a';
   const idB = '0198a5a0-0000-7000-8000-00000000000b';
   const idC = '0198a5a0-0000-7000-8000-00000000000c';
   const idD = '0198a5a0-0000-7000-8000-00000000000d';

   it('needs no attention when there are no references', () => {
      expect(decideRollUp([])).toEqual({ relationshipIds: [] });
   });

   it('needs no attention when no reference has any', () => {
      expect(decideRollUp([{ id: idA }, { id: idB }])).toEqual({
         relationshipIds: [],
      });
   });

   it('is standard when the strongest attention is standard', () => {
      expect(
         decideRollUp([{ id: idA }, { id: idB, attention: 'standard' }]),
      ).toEqual({ attention: 'standard', relationshipIds: [idB] });
   });

   it('is urgent when any reference is urgent, and lists only the urgent ones in order', () => {
      expect(
         decideRollUp([
            { id: idA, attention: 'standard' },
            { id: idB },
            { id: idC, attention: 'urgent' },
            { id: idD, attention: 'urgent' },
         ]),
      ).toEqual({
         attention: 'urgent',
         relationshipIds: [idC, idD],
      });
   });
});
```

### `packages/platform/synergy/src/entity/change-entity-status.ts`

New file. From #117, #118, #120.

```ts
import { idParamsSchema } from '@sidekick/core/api';
import { withUserLock } from '@sidekick/core/db';

import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import {
   getEntity,
   requireLiveEntity,
   writeEntityStatus,
   type EntityIndexRow,
} from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import {
   setEntityStatusRequestSchema,
   type EntityRead,
   type ExplicitEntityStatus,
} from './commons/contracts/entity';
import { readEntityWithDetails } from './commons/entity-response';

/**
 * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
 * or `"active"`: answers the entity after the change, as
 * `GET /api/synergy/entities/:id` would (roll-up and tags included), with the same new
 * ETag. Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324).
 */
export const changeEntityStatusEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: setEntityStatusRequestSchema,
   etag: true,
   async handle({
      context,
      params: { id },
      body: { status },
   }): Promise<EntityRead> {
      await requireLiveEntity(context, id);

      const row = await setEntityStatus(context, { id, status });

      return readEntityWithDetails(context, row);
   },
});

/** What setEntityStatus needs to change an entity's status */
interface SetEntityStatusPayload {
   /** The id of the entity */
   id: string;
   /** The status it moves to */
   status: ExplicitEntityStatus;
}

/**
 * Sets an entity's status to active or deprecated, and records the change.
 * Setting the status it already has changes nothing and records nothing.
 * Throws SynergyError `not_found` if the entity is deleted or never existed,
 * and `entity_superseded` while it is superseded: only its `superseded-by`
 * links decide its status then.
 */
export const setEntityStatus = withUserLock(
   async function setEntityStatusMutation(
      context: SynergyContext,
      { id, status }: SetEntityStatusPayload,
   ): Promise<EntityIndexRow> {
      const current = await getEntity(context.tx, id, {
         includeDeleted: false,
      });
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      if (current.status === 'superseded') {
         throw new SynergyError(SYNERGY_ERROR_CODE.ENTITY_SUPERSEDED);
      }

      return writeEntityStatus(context, { current, status });
   },
);
```

### `packages/platform/synergy/src/entity/delete-entity.ts`

New file. From #116, #117, #120.

```ts
import { randomUUID } from 'node:crypto';

import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { getEntity } from '../commons/entities';
import { SynergyError } from '../commons/errors';
import { recordEvent, recordEvents } from '../commons/outbox';
import { toRelationshipEnds } from '../commons/relationship-row';
import { countReferencers, createTombstone } from '../commons/relationships';
import { relationships } from '../relationship/db-schema/relationships';
import { entityIndex } from './db-schema/entity-index';

/** What deleteEntity needs to delete an entity */
export interface DeleteEntityPayload {
   /** The id of the entity */
   id: string;
   /** The key of the provider that deletes it, such as `sandbox-notes` */
   provider: string;
   /** The provider's key for the entity's type, such as `note` */
   type: string;
}

/**
 * Deletes an entity: it becomes a tombstone, and its live outgoing
 * relationships go with it (removeOutgoingRelationships). A feature calls it
 * from its delete endpoint, with the endpoint's context, in the transaction
 * that soft-deletes its own row:
 *
 * ```ts
 * await deleteEntity(context, { id, provider: NOTES, type: 'note' });
 * ```
 *
 * The context gives the transaction and the actor that the rows name as the
 * writer (D335). Under the user lock:
 *
 * 1. The entity must be this provider's and of this type, so a notes route
 *    can't delete a task.
 * 2. An entity that is already deleted stays as it is and records nothing (D309).
 * 3. A live reference to it refuses the delete. Associations never do; they
 *    stay live and show the entity's name as `deleted`.
 *
 * Its status does not change. Throws SynergyError `not_found`, or
 * `delete_blocked` with `referencedBy`.
 * @param context The endpoint's SynergyContext
 * @param payload The entity's id, and the provider and type that own it
 */
export const deleteEntity = withUserLock(async function deleteEntity(
   context: SynergyContext,
   payload: DeleteEntityPayload,
): Promise<void> {
   const { tx, actor } = context;
   const { id, provider, type } = payload;

   const entity = await getEntity(tx, id, { includeDeleted: true });
   if (entity?.provider !== provider || entity.type !== type) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const alreadyDeleted = entity.deletedAt !== null;
   if (alreadyDeleted) {
      return;
   }

   const referencedBy = await countReferencers(tx, id);
   if (referencedBy > 0) {
      throw new SynergyError(SYNERGY_ERROR_CODE.DELETE_BLOCKED, {
         referencedBy,
      });
   }

   await tx
      .update(entityIndex)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(eq(entityIndex.id, id));

   await recordEvent(context, {
      kind: 'entity.deleted',
      subjectId: id,
      payload: { provider, type },
   });

   await removeOutgoingRelationships(context, id);
});

/**
 * Tombstones every live relationship from a deleted entity in one batch. A
 * list and its members share the source, so one UPDATE covers them all.
 * `attached` and `mentioned` stay as they were, because the content did not
 * change. The entity's status stays too, so this does not finish each removal
 * with completeRelationshipRemoval: a deleted entity never becomes active again.
 */
const removeOutgoingRelationships = withUserLock(
   async function removeOutgoingRelationships(
      context: SynergyContext,
      entityId: string,
   ): Promise<void> {
      const { tx, actor } = context;

      const removed = await tx
         .update(relationships)
         .set({
            ...createTombstone(randomUUID()),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: 'entity_deleted',
         })
         .where(
            and(
               eq(relationships.fromId, entityId),
               isNull(relationships.deletedAt),
            ),
         )
         .returning();

      await recordEvents(
         context,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );
   },
);
```

### `packages/platform/synergy/src/entity/read-entity.ts`

New file. From #117, #118, #120.

```ts
import { idParamsSchema } from '@sidekick/core/api';

import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import type { EntityRead } from './commons/contracts/entity';
import { readEntityWithDetails } from './commons/entity-response';

/**
 * `GET /api/synergy/entities/:id`: an entity's index fields, the roll-up of
 * its outgoing references and its tags, with its ETag, or 304 with no body
 * when the caller's `If-None-Match` already names it (D210). The ETag hashes
 * the whole body, so a change that moves only the roll-up or a tag's name
 * gives a new one (D271). Another user's id, a deleted entity and an id that
 * never existed all answer 404 (D209); an entity of a module the caller lacks
 * answers 403 `locked` (D324).
 */
export const readEntityEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   etag: true,
   async handle({ context, params: { id } }): Promise<EntityRead> {
      const row = await requireLiveEntity(context, id);

      return readEntityWithDetails(context, row);
   },
});
```

### `packages/platform/synergy/src/entity/register-entity.ts`

New file. From #117, #120, #122.

```ts
import { withUserLock } from '@sidekick/core/db';

import { currentUserId, toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import type { EntityIndexRow } from '../commons/entities';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import { versionLog } from '../version-history/db-schema/version-log';
import { entityIndex } from './db-schema/entity-index';

/** What registerEntity needs to create an entity's index row */
export interface RegisterEntityPayload {
   /** The entity's id, generated by the client */
   id: string;
   /** The key of the provider that owns the entity, such as `sandbox-notes` */
   provider: string;
   /** The provider's key for the entity's type, such as `note` */
   type: string;
   /** The name shown wherever the entity is listed or linked */
   displayName: string;
   /** The entity's title, if it has one */
   title?: string;
}

/**
 * Creates an entity's index row, its first version and `entity.created`. A
 * feature never calls it itself: createEntity calls it for a new entity, before
 * the feature inserts its own row (D337).
 *
 * The context gives the transaction and the actor that the rows name as the
 * writer (D335). Throws SynergyError `id_in_use` if the id is taken, by a live
 * entity, a deleted one or another user's: the feature decides beforehand
 * whether a repeated create is a replay (createEntity does, with createOrReplay).
 * @param context The endpoint's SynergyContext
 * @param payload The entity's id, provider, type and names
 */
export const registerEntity = withUserLock(
   async function registerEntityMutation(
      context: SynergyContext,
      payload: RegisterEntityPayload,
   ): Promise<EntityIndexRow> {
      const { tx, actor } = context;
      // A plain insert on a taken id fails the whole transaction (Postgres
      // aborts it), so the conflict must be a normal result: zero rows back.
      // That also covers an id that is a tombstone or another user's.
      const [entity] = await tx
         .insert(entityIndex)
         .values({
            id: payload.id,
            provider: payload.provider,
            type: payload.type,
            displayName: payload.displayName,
            title: payload.title,
            ...toActorColumns(actor),
            userId: currentUserId,
         })
         .onConflictDoNothing({ target: entityIndex.id })
         .returning();

      if (!entity) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      // Version 1 is a version too: the log starts at creation, so the history
      // is complete without the API or the UI adding the first entry
      await tx.insert(versionLog).values({
         userId: currentUserId,
         entityId: entity.id,
         version: entity.version,
         ...toActorColumns(actor),
      });

      await recordEvent(context, {
         kind: 'entity.created',
         subjectId: entity.id,
         payload: { provider: entity.provider, type: entity.type },
      });

      return entity;
   },
);
```

### `packages/platform/synergy/src/entity/save-entity-content.ts`

New file. From #117, #120, #122.

```ts
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { withUserLock } from '@sidekick/core/db';

import { currentUserId, toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import type { EntityIndexRow } from '../commons/entities';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import { versionLog } from '../version-history/db-schema/version-log';
import { entityIndex } from './db-schema/entity-index';

/** What saveEntityContent needs to save an edit */
export interface SaveEntityContentPayload {
   /** The id of the entity being saved */
   id: string;
   /** The content_seq the editor started from */
   baselineContentSeq: number;
   /** The author flags a version; every other save is a revision */
   bump: 'revision' | 'version';
   /** An optional note logged with a version bump */
   changeNote?: string;
   /** The entity's display name after the edit */
   displayName: string;
   /** The entity's title after the edit; leaving it out clears it */
   title?: string;
}

/**
 * Saves an edit to an entity: bumps its revision or version, and logs a version
 * bump. A feature never calls it itself: saveEntity calls it, then saves the
 * entity's refs (D337).
 *
 * The context gives the transaction and the actor that the rows name as the
 * writer (D335). Throws SynergyError `stale_content` if someone saved since the
 * editor's baseline, or `not_found` if the entity is deleted or never existed.
 * @param context The endpoint's SynergyContext
 * @param payload The entity's id, the editor's baseline and the edit
 */
export const saveEntityContent = withUserLock(
   async function saveEntityContentMutation(
      context: SynergyContext,
      payload: SaveEntityContentPayload,
   ): Promise<EntityIndexRow> {
      const { tx, actor } = context;
      const { id, baselineContentSeq, bump, changeNote, displayName, title } =
         payload;
      const revision =
         bump === 'revision'
            ? increment(entityIndex.revision)
            : entityIndex.revision;
      const version =
         bump === 'version'
            ? increment(entityIndex.version)
            : entityIndex.version;
      const contentSeq = increment(entityIndex.contentSeq);

      const [updatedEntityRow] = await tx
         .update(entityIndex)
         .set({
            version,
            revision,
            contentSeq,
            displayName,
            title: title ?? null,
            editedAt: sql`now()`,
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(
            and(
               eq(entityIndex.id, id),
               eq(entityIndex.contentSeq, baselineContentSeq),
               isNull(entityIndex.deletedAt),
            ),
         )
         .returning();

      if (!updatedEntityRow) {
         // No match: either
         // 1. the baseline from which edit was initiated has shifted (updated by another tab or device),
         // 2. entity has been deleted, or
         // 3. it never existed in first place.
         // We hold the lock, so this answer can't change before we return it.
         const [live] = await tx
            .select({ id: entityIndex.id })
            .from(entityIndex)
            .where(and(eq(entityIndex.id, id), isNull(entityIndex.deletedAt)));

         throw new SynergyError(
            live
               ? SYNERGY_ERROR_CODE.STALE_CONTENT
               : SYNERGY_ERROR_CODE.NOT_FOUND,
         );
      }

      await recordEvent(context, {
         kind: 'entity.content_saved',
         subjectId: id,
         payload: { contentSeq: updatedEntityRow.contentSeq },
      });

      if (bump === 'version') {
         await tx.insert(versionLog).values({
            userId: currentUserId,
            entityId: id,
            version: updatedEntityRow.version,
            changeNote,
            ...toActorColumns(actor),
         });
         await recordEvent(context, {
            kind: 'entity.version_bumped',
            subjectId: id,
            payload: { version: updatedEntityRow.version },
         });
      }

      return updatedEntityRow;
   },
);

/** SQL that adds one to a numeric column, for use in an UPDATE's set */
function increment(column: AnyPgColumn<{ dataType: 'number' }>): SQL<unknown> {
   return sql`${column} + 1`;
}
```

## `tag/`

Read `rename-tag.ts` first: an endpoint, its payload, its write and its one helper, in the order of the calls.

### `packages/platform/synergy/src/tag/commons/contracts/tag.ts`

Moved from `packages/platform/synergy/src/contracts/tag.ts`. The content does not change. From #117.

### `packages/platform/synergy/src/tag/commons/contracts/tag.test.ts`

Moved from `packages/platform/synergy/src/contracts/tag.test.ts`. The content does not change. From #117.

### `packages/platform/synergy/src/tag/db-schema/tag-applications.ts`

Moved from `packages/platform/synergy/src/db/schema/tag-applications.ts`. Change these lines. From #117, #121.

```diff
@@ -2,11 +2,14 @@ import { sql } from 'drizzle-orm';
 import { index, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
 
 import { timestamps, tombstone } from '@sidekick/core/db/columns';
+import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
-import { createProvenanceChecks, provenance } from './columns';
-import { entityIndex } from './entity-index';
-import { createOwnRowsPolicy } from './policies';
+import {
+   createProvenanceChecks,
+   provenance,
+} from '../../commons/db-schema/columns';
+import { entityIndex } from '../../entity/db-schema/entity-index';
 import { tags } from './tags';
 
 /**
```

### `packages/platform/synergy/src/tag/db-schema/tags.ts`

Moved from `packages/platform/synergy/src/db/schema/tags.ts`. Change these lines. From #117, #121.

```diff
@@ -2,11 +2,17 @@ import { sql } from 'drizzle-orm';
 import { check, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
 
 import { timestamps, tombstone } from '@sidekick/core/db/columns';
+import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
-import { TAG_NAME_MAX_LENGTH, TAG_NAME_PATTERN } from '../../contracts/tag';
-import { createProvenanceChecks, provenance } from './columns';
-import { createOwnRowsPolicy } from './policies';
+import {
+   createProvenanceChecks,
+   provenance,
+} from '../../commons/db-schema/columns';
+import {
+   TAG_NAME_MAX_LENGTH,
+   TAG_NAME_PATTERN,
+} from '../commons/contracts/tag';
 
 /**
  * One row per tag a user has made. The entities it is on are in
```

### `packages/platform/synergy/src/tag/commons/tags.ts`

New file. From #117, #120.

```ts
import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import type { TagRow } from '../../commons/tags';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { tagApplications } from '../db-schema/tag-applications';
import { tags } from '../db-schema/tags';

/**
 * Moves an entity's `updated_at` for a change beside its content, such as a
 * tag. `edited_at` and the counters stay: they are for the author's content.
 */
export const markEntityUpdated = withUserLock(async function markEntityUpdated(
   { tx, actor }: SynergyContext,
   id: string,
): Promise<void> {
   await tx
      .update(entityIndex)
      .set({ updatedAt: sql`now()`, ...toActorColumns(actor), reason: null })
      .where(eq(entityIndex.id, id));
});

/** Reads the user's live tag with this name, in use or not */
export async function findLiveTagByName(
   tx: RlsTx,
   name: string,
): Promise<TagRow | undefined> {
   const [tag] = await tx
      .select()
      .from(tags)
      .where(and(eq(tags.name, name), isNull(tags.deletedAt)));

   return tag;
}

/**
 * Selects the live uses of a tag: its applications on entities that are not
 * deleted. A tag with at least one is in use (D329). `tagId` is a tag's id, or
 * the `tags.id` column when an outer query asks for each of its tags.
 */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the type of a Drizzle subquery is too long to write by hand
export function selectLiveTagUses(tx: RlsTx, tagId: string | typeof tags.id) {
   return tx
      .select({ id: tagApplications.id })
      .from(tagApplications)
      .innerJoin(entityIndex, eq(entityIndex.id, tagApplications.entityId))
      .where(
         and(
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
            isNull(entityIndex.deletedAt),
         ),
      );
}
```

### `packages/platform/synergy/src/tag/apply-tag.ts`

New file. From #117, #118, #120.

```ts
import { isNull } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import { currentUserId, toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { recordEvent } from '../commons/outbox';
import { toTag, type TagRow } from '../commons/tags';
import { tagNameRequestSchema, type Tag } from './commons/contracts/tag';
import { findLiveTagByName, markEntityUpdated } from './commons/tags';
import { tagApplications } from './db-schema/tag-applications';
import { tags } from './db-schema/tags';

/**
 * `POST /api/synergy/entities/:id/tags` with `{ "name": "deep-work" }`: puts
 * the tag on the entity and answers 201 with the tag. The name is the natural
 * key, so a repeat gives the same answer with no `Idempotency-Key` (D328).
 * Another user's id, a deleted entity and an id that never existed all answer
 * 404; an entity of a module the caller lacks answers 403 `locked` (D324).
 */
export const applyTagEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: tagNameRequestSchema,
   status: HTTP_STATUS.CREATED,
   async handle({ context, params: { id }, body: { name } }): Promise<Tag> {
      await requireLiveEntity(context, id);

      const tag = await applyTag(context, { entityId: id, name });

      return toTag(tag);
   },
});

/** What applyTag needs to put a tag on an entity */
interface ApplyTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The tag's name, already parsed by tagNameSchema */
   name: string;
}

/**
 * Puts a tag on an entity, and creates the tag if the user has none with this
 * name (D328). A tag that is already on the entity changes nothing and records
 * nothing.
 */
const applyTag = withUserLock(async function applyTag(
   context: SynergyContext,
   { entityId, name }: ApplyTagPayload,
): Promise<TagRow> {
   const { tx, actor } = context;
   const tag =
      (await findLiveTagByName(tx, name)) ?? (await createTag(context, name));

   const [added] = await tx
      .insert(tagApplications)
      .values({
         userId: currentUserId,
         entityId,
         tagId: tag.id,
         ...toActorColumns(actor),
      })
      .onConflictDoNothing({
         target: [tagApplications.entityId, tagApplications.tagId],
         // The unique index covers live rows only, and Postgres finds a partial
         // index only when ON CONFLICT repeats its condition.
         where: isNull(tagApplications.deletedAt),
      })
      .returning({ id: tagApplications.id });

   if (added) {
      await markEntityUpdated(context, entityId);
      await recordEvent(context, {
         kind: 'entity.tagged',
         subjectId: entityId,
         payload: { tagId: tag.id },
      });
   }

   return tag;
});

const createTag = withUserLock(
   async ({ tx, actor }: SynergyContext, name: string): Promise<TagRow> => {
      return requireRow(
         await tx
            .insert(tags)
            .values({ userId: currentUserId, name, ...toActorColumns(actor) })
            .returning(),
      );
   },
);
```

### `packages/platform/synergy/src/tag/list-tags.ts`

New file. From #117, #118.

```ts
import { and, asc, exists, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { RlsTx } from '@sidekick/core/db';

import { defineEntityEndpoint } from '../commons/entity-endpoint';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   pageQuerySchema,
   toFetchLimit,
} from '../commons/paging';
import { toTag, type TagRow } from '../commons/tags';
import type { TagsPage } from './commons/contracts/tag';
import { selectLiveTagUses } from './commons/tags';
import { tags } from './db-schema/tags';

/** How many tags one page holds */
const PAGE_SIZE = 100;

// What a tags cursor holds: the name the previous page ended on
const tagCursorSchema = z.object({ after: z.string() });

/**
 * `GET /api/synergy/tags[?cursor=…]`: one page of the tags in use, sorted by
 * name, with the cursor for the next page. It names no entity, so it needs no
 * entitlement: a tag belongs to the user, not to a module (D324). A cursor
 * this API didn't make answers 400.
 */
export const listTagsEndpoint = defineEntityEndpoint({
   query: pageQuerySchema,
   async handle({ context, query: { cursor } }): Promise<TagsPage> {
      const position = decodeCursor(cursor, tagCursorSchema);

      const rows = await listTagsInUse(context.tx, {
         after: position?.after,
         limit: toFetchLimit(PAGE_SIZE),
      });
      const page = createPage(rows, PAGE_SIZE, (last) =>
         encodeCursor({ after: last.name }),
      );

      return { tags: page.items.map(toTag), nextCursor: page.nextCursor };
   },
});

/** Which page of the tags in use to read */
interface ListTagsInUseOptions {
   /** Only tags whose name sorts after this one; leave it out for the first page */
   after?: string;
   /** At most this many rows */
   limit: number;
}

/** One page of the user's tags in use, sorted by name */
async function listTagsInUse(
   tx: RlsTx,
   { after, limit }: ListTagsInUseOptions,
): Promise<TagRow[]> {
   return tx
      .select()
      .from(tags)
      .where(
         and(
            isNull(tags.deletedAt),
            after === undefined ? undefined : gt(tags.name, after),
            exists(selectLiveTagUses(tx, tags.id)),
         ),
      )
      .orderBy(asc(tags.name))
      .limit(limit);
}
```

### `packages/platform/synergy/src/tag/remove-tag.ts`

New file. From #117, #118, #120.

```ts
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import { withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import { markEntityUpdated } from './commons/tags';
import { tagApplications } from './db-schema/tag-applications';
import { tags } from './db-schema/tags';

/** The dynamic segments of `/api/synergy/entities/[id]/tags/[tagId]` */
const entityTagParamsSchema = idParamsSchema.extend({ tagId: z.uuid() });

/**
 * `DELETE /api/synergy/entities/:id/tags/:tagId`: takes the tag off the entity
 * and answers 200 with no body, also when the tag is not on it (D272). An id
 * that is not a tag of the user answers 404. Unlike an unlink (D281), it needs
 * the entity's entitlement: a tag shows only on the entity itself (D324).
 */
export const removeTagEndpoint = defineEntityEndpoint({
   params: entityTagParamsSchema,
   async handle({ context, params: { id, tagId } }): Promise<void> {
      await requireLiveEntity(context, id);

      await removeTag(context, { entityId: id, tagId });
   },
});

/** What removeTag needs to take a tag off an entity */
interface RemoveTagPayload {
   /** The entity: live, and checked by the caller (requireLiveEntity) */
   entityId: string;
   /** The id of the tag */
   tagId: string;
}

/**
 * Takes a tag off an entity. The tag itself stays. A tag that is not on the
 * entity changes nothing and records nothing. Throws SynergyError `not_found`
 * for an id the user has no tag with.
 */
const removeTag = withUserLock(async function removeTag(
   context: SynergyContext,
   { entityId, tagId }: RemoveTagPayload,
): Promise<void> {
   const { tx, actor } = context;
   // Tombstones too: a rename can delete an unused tag, and a repeated remove
   // of that tag must still answer 200.
   const [tag] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.id, tagId));
   if (!tag) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   const [removed] = await tx
      .update(tagApplications)
      .set({
         deletedAt: sql`now()`,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(tagApplications.entityId, entityId),
            eq(tagApplications.tagId, tagId),
            isNull(tagApplications.deletedAt),
         ),
      )
      .returning({ id: tagApplications.id });

   if (removed) {
      await markEntityUpdated(context, entityId);
      await recordEvent(context, {
         kind: 'entity.untagged',
         subjectId: entityId,
         payload: { tagId },
      });
   }
});
```

### `packages/platform/synergy/src/tag/rename-tag.ts`

New file. From #117, #118, #120.

```ts
import { and, eq, isNull, sql } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import { toTag, type TagRow } from '../commons/tags';
import { tagNameRequestSchema, type Tag } from './commons/contracts/tag';
import { findLiveTagByName, selectLiveTagUses } from './commons/tags';
import { tags } from './db-schema/tags';

/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: tagNameRequestSchema,
   async handle({ context, params: { id }, body: { name } }): Promise<Tag> {
      const tag = await renameTag(context, { id, name });

      return toTag(tag);
   },
});

/** What renameTag needs to give a tag a new name */
interface RenameTagPayload {
   /** The id of the tag */
   id: string;
   /** The new name, already parsed by tagNameSchema */
   name: string;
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
   context: SynergyContext,
   { id, name }: RenameTagPayload,
): Promise<TagRow> {
   const { tx, actor } = context;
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

   await recordEvent(context, {
      kind: 'tag.renamed',
      subjectId: id,
      payload: {},
   });

   return renamed;
});

/** Whether a tag is on at least one entity that is not deleted (D329) */
async function isTagInUse(tx: RlsTx, tagId: string): Promise<boolean> {
   const uses = await selectLiveTagUses(tx, tagId).limit(1);

   return uses.length > 0;
}
```

## `version-history/`

One operation, one contract and one table.

### `packages/platform/synergy/src/version-history/commons/contracts/version.ts`

Moved from `packages/platform/synergy/src/contracts/version.ts`. The content does not change. From #117.

### `packages/platform/synergy/src/version-history/db-schema/version-log.ts`

Moved from `packages/platform/synergy/src/db/schema/version-log.ts`. Change these lines. From #117, #121.

```diff
@@ -9,11 +9,14 @@ import {
 } from 'drizzle-orm/pg-core';
 
 import { toUtcTimestamp } from '@sidekick/core/db/columns';
+import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
-import { createProvenanceChecks, provenance } from './columns';
-import { entityIndex } from './entity-index';
-import { createOwnRowsPolicy } from './policies';
+import {
+   createProvenanceChecks,
+   provenance,
+} from '../../commons/db-schema/columns';
+import { entityIndex } from '../../entity/db-schema/entity-index';
 
 /**
  * One row per version bump, written by saveEntityContent in the same transaction.
```

### `packages/platform/synergy/src/version-history/list-versions.ts`

New file. From #117, #118, #120.

```ts
import { and, desc, eq, lt, type InferSelectModel } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';

import { requireLiveEntity } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   pageQuerySchema,
   toFetchLimit,
} from '../commons/paging';
import type { Version, VersionsPage } from './commons/contracts/version';
import { versionLog } from './db-schema/version-log';

/** How many versions one page holds */
const PAGE_SIZE = 20;

// What a versions cursor holds: the version number the previous page ended on
const versionCursorSchema = z.object({ before: z.int().positive() });

/**
 * `GET /api/synergy/entities/:id/versions[?cursor=…]`: one page of the
 * entity's versions, newest first, with the cursor for the next page.
 * Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209); an entity of a module the caller lacks answers 403
 * `locked` (D324); a cursor this API didn't make answers 400.
 */
export const listEntityVersionsEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   query: pageQuerySchema,
   async handle({
      context,
      params: { id },
      query: { cursor },
   }): Promise<VersionsPage> {
      const position = decodeCursor(cursor, versionCursorSchema);

      await requireLiveEntity(context, id);
      const rows = await listVersions(context.tx, {
         entityId: id,
         before: position?.before,
         limit: toFetchLimit(PAGE_SIZE),
      });
      const page = createPage(rows, PAGE_SIZE, (last) =>
         encodeCursor({ before: last.version }),
      );

      return {
         versions: page.items.map(toVersion),
         nextCursor: page.nextCursor,
      };
   },
});

/** Which page of an entity's version log to read */
interface ListVersionsOptions {
   /** The entity whose versions to list */
   entityId: string;
   /** Only versions below this one; leave it out for the first page */
   before?: number;
   /** At most this many rows */
   limit: number;
}

/** A row of version_log, exactly as Drizzle returns it */
interface VersionLogRow extends InferSelectModel<typeof versionLog> {}

/**
 * One page of an entity's version log, newest first. RLS limits it to the
 * user's own rows; the unique (entity_id, version) index serves the query.
 */
async function listVersions(
   tx: RlsTx,
   options: ListVersionsOptions,
): Promise<VersionLogRow[]> {
   const { entityId, before, limit } = options;

   return tx
      .select()
      .from(versionLog)
      .where(
         and(
            eq(versionLog.entityId, entityId),
            before === undefined ? undefined : lt(versionLog.version, before),
         ),
      )
      .orderBy(desc(versionLog.version))
      .limit(limit);
}

/** Maps a version_log row to the Version the API returns */
function toVersion(row: VersionLogRow): Version {
   return {
      version: row.version,
      changeNote: row.changeNote ?? undefined,
      createdAt: row.createdAt.toISOString(),
   };
}
```

## Verify

Synergy does not compile before [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/07-code-synergy-relationships|part 4]], because `save-entity.ts` and `delete-entity.ts` need the relationship noun. Check only that the files of this page exist:

```bash
ls packages/platform/synergy/src packages/platform/synergy/src/{commons,entity,tag,version-history}
```
