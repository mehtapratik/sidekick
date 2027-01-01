---
publish: true
id: build.phase-3.lesson-14.code-integration-tests
title: "Synergy Lesson 14 Code, Part 6: Integration Tests"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - testing
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Code, Part 6 — Integration Tests


This page has the changes of the integration tests of Synergy, the notes and the tasks. Most changes are imports and calls: a test makes its context with one helper in place of four loose values. The assertions are the evidence that the API did not change. The pull requests name each assertion that changed on purpose.

Work on the branch from [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|part 1]], from the repo root (`~/Projects/sidekick`). The code is the merged code, copied by a script from `9b69404`. **New file** and **Replace the whole file** show all of the file. **Change these lines** is a `diff` block with the whole change: remove the `-` lines and add the `+` lines. The numbers name the pull requests that made the change, so you can find the prompt for it in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|the walkthrough]].

## Synergy

Write `helpers.ts` and `race.ts` first, because each test file imports from them.

### `packages/platform/synergy/tests/helpers.ts`

Replace the whole file. From #118, #120.

```ts
import { vi } from 'vitest';

import { withRLS, type RlsTx } from '@sidekick/core/db';
import { createServerClient } from '@sidekick/core/supabase/server';

import type { SynergyContext } from '../src/commons/context';
import { createSynergyContextWrapper } from '../src/commons/entity-endpoint';
import {
   buildLinkableTypes,
   type LinkableTypes,
   type LinkableTypeServer,
} from '../src/commons/linkable-type';

/** The provider and feature key of the sandbox notes */
export const NOTES = 'sandbox-notes';
/** The provider and feature key of the sandbox tasks */
export const TASKS = 'sandbox-tasks';

/**
 * What the features registry collects for the app. Synergy's tests can't
 * import the registry, which sits above Synergy, so this is its one copy.
 */
export const LINKABLE_TYPE_REGISTRATIONS: ReadonlyArray<LinkableTypeServer> = [
   { provider: NOTES, type: 'note', entitlement: NOTES },
   { provider: TASKS, type: 'task', entitlement: TASKS },
];

/** The map Synergy reads, for a test that calls a function below the endpoints */
export const LINKABLE_TYPES: LinkableTypes = buildLinkableTypes(
   LINKABLE_TYPE_REGISTRATIONS,
);

/** The registry's `withSynergyContext`, for the two sandbox types */
export const withSynergyContext = createSynergyContextWrapper(
   LINKABLE_TYPE_REGISTRATIONS,
);

/**
 * The context an entity endpoint gets, for a test that calls a function below
 * the endpoints: the user is the actor, and both sandbox features are on
 * unless the test names others.
 */
export function createTestContext(
   tx: RlsTx,
   userId: string,
   enabledFeatures: ReadonlyArray<string> = [NOTES, TASKS],
): SynergyContext {
   return {
      tx,
      userId,
      actor: { kind: 'human', id: userId },
      linkableTypes: LINKABLE_TYPES,
      enabledFeatures,
   };
}

/** Runs work in a transaction of this user, with the context an entity endpoint gets */
export function withTestContext<T>(
   userId: string,
   work: (context: SynergyContext) => Promise<T>,
   enabledFeatures?: ReadonlyArray<string>,
): Promise<T> {
   return withRLS(userId, (tx) =>
      work(createTestContext(tx, userId, enabledFeatures)),
   );
}

/**
 * Makes the next requests arrive signed in as this user. The test file must
 * mock `@sidekick/core/supabase/server` first, so the guard's real
 * resolveApiCaller reads this stand-in session instead of Supabase Auth.
 */
export function signInAs(userId: string): void {
   const session = {
      auth: {
         getUser: async () => ({ data: { user: { id: userId } }, error: null }),
      },
   };

   // The one cast in our tests: a stand-in for Supabase's client, which has
   // hundreds of members; resolveApiCaller only ever calls auth.getUser().
   vi.mocked(createServerClient).mockResolvedValue(
      session as unknown as Awaited<ReturnType<typeof createServerClient>>,
   );
}
```

### `packages/platform/synergy/tests/integration/create-and-save-entity.test.ts`

New file. From #122.

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { getEntity } from '../../src/commons/entities';
import { createEntity } from '../../src/create-entity';
import { NOTES, withTestContext } from '../helpers';

// createEntity, the call a feature makes to create an entity with its own row
// (D337). Everything else about a create and a save is proved through the
// endpoints of the notes and tasks packages.

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();

beforeAll(async () => {
   await testAuthDb`INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'owner@example.com')`;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

function readEntity(id: string) {
   return withRLS(owner, (tx) => getEntity(tx, id, { includeDeleted: true }));
}

describe('createEntity', () => {
   it('leaves no entity when the feature insert throws', async () => {
      const id = randomUUID();

      await expect(
         withTestContext(owner, (context) =>
            createEntity(context, {
               id,
               provider: NOTES,
               type: 'note',
               displayName: 'A note',
               refs: 'none',
               find: async () => undefined,
               matches: () => false,
               insert: async () => {
                  throw new Error('the feature row failed');
               },
            }),
         ),
      ).rejects.toThrow('the feature row failed');

      expect(await readEntity(id)).toBeUndefined();
   });
});
```

### `packages/platform/synergy/tests/integration/create-relationship.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,18 +3,19 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { relationshipSchema } from '../../src/contracts/relationship';
+import { registerEntity } from '../../src/entity/register-entity';
+import { relationshipSchema } from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves POST /api/synergy/relationships end to end: the real guard, handler and
 // database, with only the Supabase session faked (see signInAs).
@@ -25,30 +26,15 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
 
 const owner = randomUUID();
 const noTasks = randomUUID();
 const stranger = randomUUID();
 
 // The same guard options as apps/app's route file
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
 
 interface RelationshipBody {
    id?: string;
@@ -75,13 +61,12 @@ async function newEntity(
    type = 'note',
 ): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type,
          displayName: 'An entity',
-         actor: { kind: 'human', id: user },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/integration/cycle-check-timing.test.ts`

Change these lines. From #117.

```diff
@@ -5,7 +5,7 @@ import { afterAll, beforeAll, describe, it } from 'vitest';
 import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { wouldCloseCycle } from '../../src/repository/cycle-check';
+import { wouldCloseCycle } from '../../src/relationship/commons/cycle-check';
 
 // Measures the cycle check (wouldCloseCycle) on big synthetic graphs, to decide
 // whether a closure table is ever needed (synergy-store-choices). It prints a
```

### `packages/platform/synergy/tests/integration/cycle-graphs.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -7,14 +7,16 @@ import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
+import { getEntity } from '../../src/commons/entities';
+import { registerEntity } from '../../src/entity/register-entity';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { getEntity, registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves the two cycle graphs (D295) through the real guard, handlers and
 // database, with only the Supabase session faked (see signInAs).
@@ -25,21 +27,10 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-]);
-
 const owner = randomUUID();
 
 // The same guard options as apps/app's route files
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
 function post(body: object) {
    return POST(
       new Request('http://localhost/api/synergy/relationships', {
@@ -50,9 +41,7 @@ function post(body: object) {
    );
 }
 
-const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const PATCH = withApiGuard(withSynergyContext(updateRelationshipEndpoint));
 function patch(id: string, body: object) {
    return PATCH(
       new Request(`http://localhost/api/synergy/relationships/${id}`, {
@@ -82,14 +71,13 @@ async function createLink(
 
 async function newNotes(count: number): Promise<string[]> {
    const ids = Array.from({ length: count }, () => randomUUID());
-   await withRLS(owner, async (tx) => {
+   await withTestContext(owner, async (context) => {
       for (const id of ids) {
-         await registerEntity(tx, {
+         await registerEntity(context, {
             id,
             provider: NOTES,
             type: 'note',
             displayName: 'A note',
-            actor: { kind: 'human', id: owner },
          });
       }
    });
```

### `packages/platform/synergy/tests/integration/delete-relationship.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,18 +3,20 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { requireRow, withRLS } from '@sidekick/core/db';
+import { requireRow } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
+import { registerEntity } from '../../src/entity/register-entity';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { deleteRelationshipEndpoint } from '../../src/relationship/delete-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves DELETE /api/synergy/relationships/:id end to end: the real guard, handler and
 // database, with only the Supabase session faked (see signInAs).
@@ -25,31 +27,16 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
 
 const owner = randomUUID();
 const revoked = randomUUID();
 const stranger = randomUUID();
 
 // The same guard options as apps/app's route files
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
+const DELETE = withApiGuard(withSynergyContext(deleteRelationshipEndpoint));
 
 interface RelationshipBody {
    fromId: string;
@@ -89,13 +76,12 @@ async function newEntity(
    type = 'note',
 ): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type,
          displayName: 'An entity',
-         actor: { kind: 'human', id: user },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/integration/entities.test.ts`

Change these lines. From #117, #120.

```diff
@@ -6,16 +6,14 @@ import { afterAll, beforeAll, describe, expect, it } from 'vitest';
 import { requireRow, withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { entityIndex } from '../../src/db/schema/entity-index';
-import { versionLog } from '../../src/db/schema/version-log';
-import type { Actor } from '../../src/repository/actor';
-import {
-   getEntity,
-   registerEntity,
-   saveEntityContent,
-} from '../../src/repository/entities';
-
-// Proves Synergy's repository, RLS and triggers on entity_index and version_log,
+import { getEntity } from '../../src/commons/entities';
+import { entityIndex } from '../../src/entity/db-schema/entity-index';
+import { registerEntity } from '../../src/entity/register-entity';
+import { saveEntityContent } from '../../src/entity/save-entity-content';
+import { versionLog } from '../../src/version-history/db-schema/version-log';
+import { withTestContext } from '../helpers';
+
+// Proves Synergy's entity functions, RLS and triggers on entity_index and version_log,
 // as app_runtime through withRLS: the path a provider takes. Runs inside
 // pnpm test:integration, which builds a fresh database from every package's
 // migrations and exports these connection URLs:
@@ -28,7 +26,6 @@ const testAdminDb = createTestAdminDb();
 
 const userA = randomUUID();
 const userB = randomUUID();
-const actorA: Actor = { kind: 'human', id: userA };
 
 beforeAll(async () => {
    await testAuthDb`INSERT INTO auth.users
@@ -57,13 +54,12 @@ function databaseError(message: string) {
 // Registers a fresh entity for userA and returns its id
 async function newEntity(): Promise<string> {
    const id = randomUUID();
-   await withRLS(userA, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(userA, (context) =>
+      registerEntity(context, {
          id,
          provider: 'sandbox-notes',
          type: 'note',
          displayName: 'A note',
-         actor: actorA,
       }),
    );
    return id;
@@ -73,22 +69,20 @@ describe('registerEntity and saveEntityContent', () => {
    it('registers an entity and saves it twice', async () => {
       const id = await newEntity();
 
-      const first = await withRLS(userA, (tx) =>
-         saveEntityContent(tx, {
+      const first = await withTestContext(userA, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: 0,
             bump: 'revision',
             displayName: 'A note',
-            actor: actorA,
          }),
       );
-      const second = await withRLS(userA, (tx) =>
-         saveEntityContent(tx, {
+      const second = await withTestContext(userA, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: first.contentSeq,
             bump: 'revision',
             displayName: 'A note, renamed',
-            actor: actorA,
          }),
       );
 
@@ -103,13 +97,12 @@ describe('registerEntity and saveEntityContent', () => {
    it('refuses a save from a stale content_seq with stale_content', async () => {
       const id = await newEntity();
       const save = (baselineContentSeq: number) =>
-         withRLS(userA, (tx) =>
-            saveEntityContent(tx, {
+         withTestContext(userA, (context) =>
+            saveEntityContent(context, {
                id,
                baselineContentSeq,
                bump: 'revision',
                displayName: 'A note',
-               actor: actorA,
             }),
          );
 
@@ -122,14 +115,13 @@ describe('registerEntity and saveEntityContent', () => {
    it('logs a version save and leaves revision alone', async () => {
       const id = await newEntity();
 
-      const saved = await withRLS(userA, (tx) =>
-         saveEntityContent(tx, {
+      const saved = await withTestContext(userA, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: 0,
             bump: 'version',
             changeNote: 'Reworded the rule',
             displayName: 'A note',
-            actor: actorA,
          }),
       );
       const log = await withRLS(userA, (tx) =>
@@ -153,13 +145,12 @@ describe('registerEntity and saveEntityContent', () => {
 
 describe('registerEntity with a taken id', () => {
    function register(userId: string, id: string, displayName: string) {
-      return withRLS(userId, (tx) =>
-         registerEntity(tx, {
+      return withTestContext(userId, (context) =>
+         registerEntity(context, {
             id,
             provider: 'sandbox-notes',
             type: 'note',
             displayName,
-            actor: { kind: 'human', id: userId },
          }),
       );
    }
@@ -211,13 +202,12 @@ describe('RLS', () => {
       const seenByB = await withRLS(userB, (tx) =>
          getEntity(tx, id, { includeDeleted: true }),
       );
-      const savedByB = withRLS(userB, (tx) =>
-         saveEntityContent(tx, {
+      const savedByB = withTestContext(userB, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: 0,
             bump: 'revision',
             displayName: 'Taken over',
-            actor: { kind: 'human', id: userB },
          }),
       );
 
@@ -304,13 +294,12 @@ describe('soft delete', () => {
       await softDelete(id);
 
       await expect(
-         withRLS(userA, (tx) =>
-            saveEntityContent(tx, {
+         withTestContext(userA, (context) =>
+            saveEntityContent(context, {
                id,
                baselineContentSeq: 0,
                bump: 'revision',
                displayName: 'A note',
-               actor: actorA,
             }),
          ),
       ).rejects.toMatchObject({ code: 'not_found' });
@@ -320,14 +309,13 @@ describe('version_log is append-only', () => {
    // A version save writes one log row; returns that row's id
    async function newLogRow(): Promise<string> {
       const entityId = await newEntity();
-      await withRLS(userA, (tx) =>
-         saveEntityContent(tx, {
+      await withTestContext(userA, (context) =>
+         saveEntityContent(context, {
             id: entityId,
             baselineContentSeq: 0,
             bump: 'version',
             changeNote: 'Reworded the rule',
             displayName: 'A note',
-            actor: actorA,
          }),
       );
       const row = requireRow(
```

### `packages/platform/synergy/tests/integration/entity-status.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,22 +3,22 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
-import { createReadEntityHandler } from '../../src/api/read-entity';
-import { entityReadSchema } from '../../src/contracts/entity';
-import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
+import { changeEntityStatusEndpoint } from '../../src/entity/change-entity-status';
+import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
+import { readEntityEndpoint } from '../../src/entity/read-entity';
+import { registerEntity } from '../../src/entity/register-entity';
 import {
    markEntityActive,
    markEntitySuperseded,
-   registerEntity,
-} from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+} from '../../src/relationship/commons/entities';
+import {
+   NOTES,
+   signInAs,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves PATCH /api/synergy/entities/:id/status end to end: the real guard,
 // handler and database, with only the Supabase session faked (see signInAs).
@@ -32,20 +32,9 @@ const testAdminDb = createTestAdminDb();
 const owner = randomUUID();
 const stranger = randomUUID();
 
-const NOTES = 'sandbox-notes';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-]);
-
 // The same guard options as apps/app's route files
-const PATCH = withApiGuard(createChangeEntityStatusHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
+const PATCH = withApiGuard(withSynergyContext(changeEntityStatusEndpoint));
+const GET = withApiGuard(withSynergyContext(readEntityEndpoint));
 
 function setStatus(id: string, status: string) {
    return PATCH(
@@ -69,15 +58,11 @@ function read(id: string, ifNoneMatch?: string) {
 
 // Move the status the way a superseded-by link will, without a link
 async function markSuperseded(id: string) {
-   await withRLS(owner, (tx) =>
-      markEntitySuperseded(tx, { id, actor: { kind: 'human', id: owner } }),
-   );
+   await withTestContext(owner, (context) => markEntitySuperseded(context, id));
 }
 
 async function markActive(id: string) {
-   await withRLS(owner, (tx) =>
-      markEntityActive(tx, { id, actor: { kind: 'human', id: owner } }),
-   );
+   await withTestContext(owner, (context) => markEntityActive(context, id));
 }
 
 async function statusEvents(id: string) {
@@ -90,13 +75,12 @@ async function statusEvents(id: string) {
 
 async function newEntity(): Promise<string> {
    const id = randomUUID();
-   await withRLS(owner, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(owner, (context) =>
+      registerEntity(context, {
          id,
          provider: 'sandbox-notes',
          type: 'note',
          displayName: 'A note',
-         actor: { kind: 'human', id: owner },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/integration/list-relationships.test.ts`

Change these lines. From #116, #117, #118, #120.

```diff
@@ -3,22 +3,21 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { createListRelationshipsHandler } from '../../src/api/list-relationships';
-import { relationshipsPageSchema } from '../../src/contracts/relationship';
+import { registerEntity } from '../../src/entity/register-entity';
+import { saveEntityContent } from '../../src/entity/save-entity-content';
+import { relationshipsPageSchema } from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { listRelationshipsEndpoint } from '../../src/relationship/list-relationships';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import {
-   registerEntity,
-   saveEntityContent,
-} from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves GET /api/synergy/entities/:id/relationships end to end: the real
 // guard, handlers and database, with only the Supabase session faked (see
@@ -32,21 +31,8 @@ vi.mock('@sidekick/core/supabase/server', () => {
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, entitlement: NOTES, type: 'note' },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, entitlement: TASKS, type: 'task' },
-   ],
-]);
 
 const PAGE_SIZE = 20;
 
@@ -54,10 +40,8 @@ const owner = randomUUID();
 const revoked = randomUUID();
 const stranger = randomUUID();
 
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const GET = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
+const GET = withApiGuard(withSynergyContext(listRelationshipsEndpoint));
 
 async function registerNewEntity(
    user: string,
@@ -66,13 +50,12 @@ async function registerNewEntity(
    type: 'note' | 'task',
 ) {
    const id = randomUUID();
-   await withRLS(user, (tx) => {
-      return registerEntity(tx, {
+   await withTestContext(user, (context) => {
+      return registerEntity(context, {
          id,
          provider,
          type,
          displayName,
-         actor: { kind: 'human', id: user },
       });
    });
 
@@ -103,13 +86,12 @@ async function saveEntity(
    bump: 'revision' | 'version',
    baselineContentSeq: number,
 ) {
-   await withRLS(user, (tx) => {
-      return saveEntityContent(tx, {
+   await withTestContext(user, (context) => {
+      return saveEntityContent(context, {
          id,
          baselineContentSeq,
          bump,
          displayName: 'Saved',
-         actor: { kind: 'human', id: user },
       });
    });
 }
@@ -186,13 +168,13 @@ describe('GET /api/synergy/entities/:id/relationships', () => {
          fromId: noteId,
          toId: taskId,
          label: 'First',
-         state: 'live',
          relatedEntity: {
             id: taskId,
             provider: TASKS,
             type: 'task',
             displayName: 'The task',
             status: 'active',
+            availability: 'live',
          },
       });
    });
@@ -211,8 +193,11 @@ describe('GET /api/synergy/entities/:id/relationships', () => {
       expect(incoming.relationships[0]).toMatchObject({
          fromId: note,
          toId: task,
-         state: 'live',
-         relatedEntity: { id: note, displayName: 'The source' },
+         relatedEntity: {
+            id: note,
+            displayName: 'The source',
+            availability: 'live',
+         },
       });
    });
 
@@ -278,18 +263,18 @@ describe('GET /api/synergy/entities/:id/relationships', () => {
       expect(relationships).toHaveLength(1);
       expect(relationships[0]).toMatchObject({
          label: 'Why',
-         state: 'locked',
          relatedEntity: {
             id: task,
             provider: TASKS,
             type: 'task',
             displayName: 'Secret task',
             status: 'active',
+            availability: 'locked',
          },
       });
       // Nothing but the index's own fields: no content, version or revision
       expect(Object.keys(relationships[0]?.relatedEntity ?? {}).sort()).toEqual(
-         ['displayName', 'id', 'provider', 'status', 'type'],
+         ['availability', 'displayName', 'id', 'provider', 'status', 'type'],
       );
    });
 
@@ -309,8 +294,11 @@ describe('GET /api/synergy/entities/:id/relationships', () => {
 
       expect(relationships).toHaveLength(1);
       expect(relationships[0]).toMatchObject({
-         state: 'deleted',
-         relatedEntity: { id: task, displayName: 'Gone' },
+         relatedEntity: {
+            id: task,
+            displayName: 'Gone',
+            availability: 'deleted',
+         },
       });
    });
 
```

### `packages/platform/synergy/tests/integration/list-versions.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,24 +3,21 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { createListEntityVersionsHandler } from '../../src/api/list-versions';
+import { registerEntity } from '../../src/entity/register-entity';
+import { saveEntityContent } from '../../src/entity/save-entity-content';
 import {
    versionsPageSchema,
    type VersionsPage,
-} from '../../src/contracts/version';
+} from '../../src/version-history/commons/contracts/version';
+import { listEntityVersionsEndpoint } from '../../src/version-history/list-versions';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import type { Actor } from '../../src/repository/actor';
-import {
-   registerEntity,
-   saveEntityContent,
-} from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves GET /api/synergy/entities/:id/versions end to end: the real guard,
 // handler and database, with only the Supabase session faked (see signInAs).
@@ -34,17 +31,8 @@ const testAdminDb = createTestAdminDb();
 const owner = randomUUID();
 const stranger = randomUUID();
 
-const NOTES = 'sandbox-notes';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-]);
-
 // The same guard options as apps/app's route file: none
-const GET = withApiGuard(createListEntityVersionsHandler(LINKABLE_TYPES));
+const GET = withApiGuard(withSynergyContext(listEntityVersionsEndpoint));
 
 function list(id: string, cursor?: string) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
@@ -65,25 +53,22 @@ async function page(id: string, cursor?: string): Promise<VersionsPage> {
 /** A fresh entity with this many version saves after its creation */
 async function entityWithVersions(saves: number): Promise<string> {
    const id = randomUUID();
-   const actor: Actor = { kind: 'human', id: owner };
-   await withRLS(owner, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(owner, (context) =>
+      registerEntity(context, {
          id,
          provider: 'sandbox-notes',
          type: 'note',
          displayName: 'A note',
-         actor,
       }),
    );
    for (let seq = 0; seq < saves; seq++) {
-      await withRLS(owner, (tx) =>
-         saveEntityContent(tx, {
+      await withTestContext(owner, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: seq,
             bump: 'version',
             changeNote: `Save ${seq + 1}`,
             displayName: 'A note',
-            actor,
          }),
       );
    }
```

### `packages/platform/synergy/tests/integration/lists-and-supersede.test.ts`

Change these lines. From #115, #117, #118, #120.

```diff
@@ -1,29 +1,30 @@
 import { randomUUID } from 'node:crypto';
 
-import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
+import { afterAll, assert, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
-import { createListRelationshipsHandler } from '../../src/api/list-relationships';
-import { createReadEntityHandler } from '../../src/api/read-entity';
-import { createReadRelationshipHandler } from '../../src/api/read-relationship';
-import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
-import { entityReadSchema } from '../../src/contracts/entity';
+import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
+import { readEntityEndpoint } from '../../src/entity/read-entity';
+import { registerEntity } from '../../src/entity/register-entity';
 import {
+   relationshipSchema,
    relationshipsPageSchema,
-   relationshipWithMembersSchema,
-} from '../../src/contracts/relationship';
+} from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { deleteRelationshipEndpoint } from '../../src/relationship/delete-relationship';
+import { listRelationshipsEndpoint } from '../../src/relationship/list-relationships';
+import { readRelationshipEndpoint } from '../../src/relationship/read-relationship';
+import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // The lesson's rules from a reader's view: a note keeps an ordered list of
 // sources, and a task is replaced by two others. Every call goes through the
@@ -38,47 +39,29 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
 
 const owner = randomUUID();
 
 // The same guard options as apps/app's route files
-const CREATE = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
+const CREATE = withApiGuard(withSynergyContext(createRelationshipEndpoint));
+const UPDATE = withApiGuard(withSynergyContext(updateRelationshipEndpoint));
+const DELETE = withApiGuard(withSynergyContext(deleteRelationshipEndpoint));
 const READ_RELATIONSHIP = withApiGuard(
-   createReadRelationshipHandler(LINKABLE_TYPES),
+   withSynergyContext(readRelationshipEndpoint),
 );
-const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
-const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
+const READ_ENTITY = withApiGuard(withSynergyContext(readEntityEndpoint));
+const LIST = withApiGuard(withSynergyContext(listRelationshipsEndpoint));
 
 async function registerNewEntity(provider: typeof NOTES | typeof TASKS) {
    const id = randomUUID();
-   await withRLS(owner, (tx) => {
-      return registerEntity(tx, {
+   await withTestContext(owner, (context) => {
+      return registerEntity(context, {
          id,
          provider,
          type: provider === NOTES ? 'note' : 'task',
          displayName: 'an entity',
-         actor: { kind: 'human', id: owner },
       });
    });
    return id;
@@ -103,7 +86,7 @@ async function createList(fromId: string, toIds: string[]) {
       members: toIds.map((toId) => ({ id: randomUUID(), toId })),
    });
    expect(response.status).toBe(201);
-   return relationshipWithMembersSchema.parse(await response.json());
+   return relationshipSchema.parse(await response.json());
 }
 
 async function addMember(parentId: string, toId: string, after?: string) {
@@ -137,8 +120,9 @@ async function readMemberIds(listId: string) {
       { params: Promise.resolve({ id: listId }) },
    );
    expect(response.status).toBe(200);
-   const list = relationshipWithMembersSchema.parse(await response.json());
-   return (list.members ?? []).map((member) => member.id);
+   const list = relationshipSchema.parse(await response.json());
+   assert(list.role === 'list');
+   return list.members.map((member) => member.id);
 }
 
 function supersede(fromId: string, toId: string, confirm?: true) {
@@ -259,15 +243,13 @@ describe('a task is replaced by two others', () => {
 
       const first = await supersede(oldTask, newTaskA, true);
       expect(first.status).toBe(201);
-      const firstLink = relationshipWithMembersSchema.parse(await first.json());
+      const firstLink = relationshipSchema.parse(await first.json());
       expect(await readStatus(oldTask)).toBe('superseded');
 
       // A second successor needs no confirmation
       const second = await supersede(oldTask, newTaskB);
       expect(second.status).toBe(201);
-      const secondLink = relationshipWithMembersSchema.parse(
-         await second.json(),
-      );
+      const secondLink = relationshipSchema.parse(await second.json());
 
       const { rollUp, links } = await viewNote(note);
       expect(links).toMatchObject([{ id: cite, attention: 'urgent' }]);
```

### `packages/platform/synergy/tests/integration/locked-entities.test.ts`

Replace the whole file. From #115, #116, #117, #118, #120.

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { createSynergyContextWrapper } from '../../src/commons/entity-endpoint';
import { changeEntityStatusEndpoint } from '../../src/entity/change-entity-status';
import { deleteEntity } from '../../src/entity/delete-entity';
import { readEntityEndpoint } from '../../src/entity/read-entity';
import { registerEntity } from '../../src/entity/register-entity';
import {
   relationshipSchema,
   relationshipsPageSchema,
} from '../../src/relationship/commons/contracts/relationship';
import { createRelationship } from '../../src/relationship/commons/create-solo-relationship';
import { listRelationshipsEndpoint } from '../../src/relationship/list-relationships';
import { readRelationshipEndpoint } from '../../src/relationship/read-relationship';
import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
import { listEntityVersionsEndpoint } from '../../src/version-history/list-versions';
import {
   LINKABLE_TYPE_REGISTRATIONS,
   NOTES,
   signInAs,
   TASKS,
   withSynergyContext,
   withTestContext,
} from '../helpers';

// A module that is off gives no answer about its own entities (D324). The real
// guard, handlers and database; only the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const READ = withApiGuard(withSynergyContext(readEntityEndpoint));
const PATCH_STATUS = withApiGuard(
   withSynergyContext(changeEntityStatusEndpoint),
);
const LIST_VERSIONS = withApiGuard(
   withSynergyContext(listEntityVersionsEndpoint),
);
const LIST_RELATIONSHIPS = withApiGuard(
   withSynergyContext(listRelationshipsEndpoint),
);

const READ_RELATIONSHIP = withApiGuard(
   withSynergyContext(readRelationshipEndpoint),
);
const PATCH_RELATIONSHIP = withApiGuard(
   withSynergyContext(updateRelationshipEndpoint),
);

const urlOf = (id: string) => `http://localhost/api/synergy/entities/${id}`;
const contextOf = (id: string) => ({ params: Promise.resolve({ id }) });

/** The four routes that answer about one entity, by name */
const ENTITY_ROUTES: ReadonlyArray<
   [name: string, call: (id: string) => Promise<Response>]
> = [
   ['GET entity', (id) => READ(new Request(urlOf(id)), contextOf(id))],
   [
      'PATCH status',
      (id) =>
         PATCH_STATUS(
            new Request(`${urlOf(id)}/status`, {
               method: 'PATCH',
               body: JSON.stringify({ status: 'deprecated' }),
            }),
            contextOf(id),
         ),
   ],
   [
      'GET versions',
      (id) =>
         LIST_VERSIONS(new Request(`${urlOf(id)}/versions`), contextOf(id)),
   ],
   [
      'GET relationships',
      (id) =>
         LIST_RELATIONSHIPS(
            new Request(`${urlOf(id)}/relationships`),
            contextOf(id),
         ),
   ],
];

async function newTask(user: string): Promise<string> {
   const id = randomUUID();
   await withTestContext(user, (context) =>
      registerEntity(context, {
         id,
         provider: TASKS,
         type: 'task',
         displayName: 'Secret task',
      }),
   );

   return id;
}

/** A note of the owner that cites words of one of their tasks */
async function citeTaskWords() {
   const noteId = randomUUID();
   const taskId = await newTask(owner);
   const linkId = randomUUID();
   await withTestContext(owner, async (context) => {
      await registerEntity(context, {
         id: noteId,
         provider: NOTES,
         type: 'note',
         displayName: 'My note',
      });
      await createRelationship(context, {
         id: linkId,
         fromId: noteId,
         toId: taskId,
         type: 'cites',
         anchoredText: 'secret words',
         holder: 'attached',
      });
   });

   return { noteId, taskId, linkId };
}

async function listLinks(noteId: string) {
   const response = await LIST_RELATIONSHIPS(
      new Request(`${urlOf(noteId)}/relationships`),
      contextOf(noteId),
   );
   expect(response.status).toBe(200);

   return relationshipsPageSchema.parse(await response.json()).relationships;
}

const relationshipUrlOf = (id: string) =>
   `http://localhost/api/synergy/relationships/${id}`;

async function readLink(id: string) {
   const response = await READ_RELATIONSHIP(
      new Request(relationshipUrlOf(id)),
      contextOf(id),
   );
   expect(response.status).toBe(200);

   return relationshipSchema.parse(await response.json());
}

async function turnTasksOn(user: string): Promise<void> {
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${user}, ${TASKS})
      ON CONFLICT DO NOTHING
   `;
}

async function turnTasksOff(user: string): Promise<void> {
   await testAdminDb`
      DELETE FROM user_feature_entitlements
      WHERE user_id = ${user} AND feature_key = ${TASKS}
   `;
}

async function storedStatus(id: string): Promise<string | undefined> {
   const [row] = await testAdminDb`
      SELECT status FROM entity_index WHERE id = ${id}
   `;

   return row?.status;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'locked-owner@example.com'),
         (${stranger}, 'locked-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe.each(ENTITY_ROUTES)('%s of a module that is off', (_name, call) => {
   it('answers 403 locked, writes nothing, and answers again once the module is on', async () => {
      signInAs(owner);
      const id = await newTask(owner);
      await turnTasksOff(owner);

      const locked = await call(id);

      expect(locked.status).toBe(403);
      expect(await locked.json()).toEqual({ code: 'locked' });
      expect(await storedStatus(id)).toBe('active');

      await turnTasksOn(owner);
      expect((await call(id)).status).toBe(200);
   });

   it('answers locked for a deleted entity too, so a delete does not show', async () => {
      signInAs(owner);
      const id = await newTask(owner);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      await turnTasksOff(owner);
      expect((await call(id)).status).toBe(403);

      await turnTasksOn(owner);
      expect((await call(id)).status).toBe(404);
   });

   it("answers 404 for another user's entity and for a missing one", async () => {
      signInAs(owner);
      const foreign = await newTask(stranger);
      await turnTasksOff(owner);

      for (const id of [foreign, randomUUID()]) {
         const response = await call(id);
         expect(response.status).toBe(404);
         expect(await response.json()).toEqual({ code: 'not_found' });
      }
   });
});

describe('a link into a module that is off', () => {
   it('shows the name of its target but not its words, until the module is on', async () => {
      signInAs(owner);
      const { noteId, linkId } = await citeTaskWords();
      await turnTasksOff(owner);

      const [locked] = await listLinks(noteId);

      expect(locked).toMatchObject({
         id: linkId,
         relatedEntity: { displayName: 'Secret task', availability: 'locked' },
      });
      expect(locked).not.toHaveProperty('anchoredText');
      expect(await readLink(linkId)).not.toHaveProperty('anchoredText');

      await turnTasksOn(owner);
      expect((await listLinks(noteId))[0]?.anchoredText).toBe('secret words');
      expect(await readLink(linkId)).toMatchObject({
         anchoredText: 'secret words',
      });
   });

   it('can still be unlinked, and the answer leaves the words out', async () => {
      signInAs(owner);
      const { noteId, linkId } = await citeTaskWords();
      await turnTasksOff(owner);

      const response = await PATCH_RELATIONSHIP(
         new Request(relationshipUrlOf(linkId), {
            method: 'PATCH',
            body: JSON.stringify({ attached: false }),
         }),
         contextOf(linkId),
      );

      expect(response.status).toBe(200);
      expect(
         relationshipSchema.parse(await response.json()),
      ).not.toHaveProperty('anchoredText');
      expect(await listLinks(noteId)).toEqual([]);
   });

   it('goes with its note, which can still be deleted', async () => {
      const { noteId, linkId } = await citeTaskWords();
      await turnTasksOff(owner);

      await withTestContext(owner, (context) =>
         deleteEntity(context, {
            id: noteId,
            provider: NOTES,
            type: 'note',
         }),
      );

      const [link] = await testAdminDb`
         SELECT reason FROM relationships
         WHERE id = ${linkId} AND deleted_at IS NOT NULL
      `;
      expect(link?.reason).toBe('entity_deleted');
   });

   it('keeps the words of a deleted target that the caller may open', async () => {
      signInAs(owner);
      const { taskId, linkId } = await citeTaskWords();
      await turnTasksOn(owner);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${taskId}`;

      expect(await readLink(linkId)).toMatchObject({
         anchoredText: 'secret words',
      });
   });
});

describe('an entity whose type nobody registers any more', () => {
   // The same handlers after a release that no longer registers tasks
   const withContextWithoutTasks = createSynergyContextWrapper(
      LINKABLE_TYPE_REGISTRATIONS.filter(({ provider }) => provider !== TASKS),
   );

   it('answers 404 when opened, and its links still list as unknown without its words', async () => {
      signInAs(owner);
      const { noteId, taskId, linkId } = await citeTaskWords();
      await turnTasksOn(owner);

      const opened = await withApiGuard(
         withContextWithoutTasks(readEntityEndpoint),
      )(new Request(urlOf(taskId)), contextOf(taskId));
      expect(opened.status).toBe(404);

      const listed = await withApiGuard(
         withContextWithoutTasks(listRelationshipsEndpoint),
      )(new Request(`${urlOf(noteId)}/relationships`), contextOf(noteId));
      expect(listed.status).toBe(200);
      const [item] = relationshipsPageSchema.parse(
         await listed.json(),
      ).relationships;
      expect(item).toMatchObject({
         id: linkId,
         relatedEntity: { availability: 'unknown' },
      });
      expect(item).not.toHaveProperty('anchoredText');
      expect(item).not.toHaveProperty('mark');
      expect(item).not.toHaveProperty('attention');
   });
});
```

### `packages/platform/synergy/tests/integration/move-relationship-snapshot.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,19 +3,21 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { requireRow, withRLS } from '@sidekick/core/db';
+import { requireRow } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { createMoveRelationshipSnapshotHandler } from '../../src/api/move-relationship-snapshot';
-import { relationshipSchema } from '../../src/contracts/relationship';
+import { registerEntity } from '../../src/entity/register-entity';
+import { relationshipSchema } from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { moveRelationshipSnapshotEndpoint } from '../../src/relationship/move-relationship-snapshot';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves PATCH /api/synergy/relationships/:id/snapshot end to end: the real guard,
 // handler and database, with only the Supabase session faked (see signInAs).
@@ -26,32 +28,16 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
 
 const owner = randomUUID();
 const revoked = randomUUID();
 
 // The same guard options as apps/app's route files
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
 const PATCH = withApiGuard(
-   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
-   { lockUser: true },
+   withSynergyContext(moveRelationshipSnapshotEndpoint),
 );
 
 /** Creates a relationship through the real route and answers its id */
@@ -88,13 +74,12 @@ async function newEntity(
    type = 'note',
 ): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type,
          displayName: 'An entity',
-         actor: { kind: 'human', id: user },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/integration/outbox.test.ts`

Change these lines. From #117, #120.

```diff
@@ -5,13 +5,11 @@ import { afterAll, beforeAll, describe, expect, it } from 'vitest';
 import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { outbox } from '../../src/db/schema/outbox';
-import type { Actor } from '../../src/repository/actor';
-import {
-   registerEntity,
-   saveEntityContent,
-   setEntityStatus,
-} from '../../src/repository/entities';
+import { outbox } from '../../src/commons/db-schema/outbox';
+import { setEntityStatus } from '../../src/entity/change-entity-status';
+import { registerEntity } from '../../src/entity/register-entity';
+import { saveEntityContent } from '../../src/entity/save-entity-content';
+import { withTestContext } from '../helpers';
 
 // Proves the outbox: every Synergy write leaves exactly its events, in the
 // order they happened, in the same transaction as the write. Reads the outbox
@@ -21,7 +19,6 @@ const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
 const user = randomUUID();
-const actor: Actor = { kind: 'human', id: user };
 
 beforeAll(async () => {
    await testAuthDb`INSERT INTO auth.users (id, email) VALUES (${user}, 'outbox@example.com')`;
@@ -62,13 +59,12 @@ async function eventsOf(subjectId: string): Promise<StoredEvent[]> {
 
 async function newEntity(): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider: 'sandbox-notes',
          type: 'note',
          displayName: 'A note',
-         actor,
       }),
    );
    return id;
@@ -90,13 +86,12 @@ describe('the outbox', () => {
 
    it('records a version save as two events in one transaction, in order', async () => {
       const id = await newEntity();
-      await withRLS(user, (tx) =>
-         saveEntityContent(tx, {
+      await withTestContext(user, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: 0,
             bump: 'version',
             displayName: 'Edited',
-            actor,
          }),
       );
 
@@ -119,13 +114,12 @@ describe('the outbox', () => {
 
    it('records only content_saved for a revision save', async () => {
       const id = await newEntity();
-      await withRLS(user, (tx) =>
-         saveEntityContent(tx, {
+      await withTestContext(user, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: 0,
             bump: 'revision',
             displayName: 'Edited',
-            actor,
          }),
       );
 
@@ -138,8 +132,8 @@ describe('the outbox', () => {
    it('records a status change, and nothing when the status is already set', async () => {
       const id = await newEntity();
       const deprecate = () =>
-         withRLS(user, (tx) =>
-            setEntityStatus(tx, { id, status: 'deprecated', actor }),
+         withTestContext(user, (context) =>
+            setEntityStatus(context, { id, status: 'deprecated' }),
          );
       await deprecate();
       await deprecate();
@@ -160,13 +154,12 @@ describe('the outbox', () => {
       const id = await newEntity();
 
       await expect(
-         withRLS(user, (tx) =>
-            saveEntityContent(tx, {
+         withTestContext(user, (context) =>
+            saveEntityContent(context, {
                id,
                baselineContentSeq: 7,
                bump: 'revision',
                displayName: 'Stale',
-               actor,
             }),
          ),
       ).rejects.toMatchObject({ code: 'stale_content' });
@@ -179,13 +172,12 @@ describe('the outbox', () => {
       const id = randomUUID();
 
       await expect(
-         withRLS(user, async (tx) => {
-            await registerEntity(tx, {
+         withTestContext(user, async (context) => {
+            await registerEntity(context, {
                id,
                provider: 'sandbox-notes',
                type: 'note',
                displayName: 'Never saved',
-               actor,
             });
             throw new Error('the provider failed after Synergy wrote');
          }),
```

### `packages/platform/synergy/tests/integration/races.test.ts`

Replace the whole file. From #117, #118, #120, #122.

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import type { SynergyContext } from '../../src/commons/context';
import { getEntity } from '../../src/commons/entities';
import { SynergyError } from '../../src/commons/errors';
import { deleteEntity } from '../../src/entity/delete-entity';
import { registerEntity } from '../../src/entity/register-entity';
import { saveEntityContent } from '../../src/entity/save-entity-content';
import { createRelationship } from '../../src/relationship/commons/create-solo-relationship';
import { saveEntityRefs } from '../../src/relationship/save-entity-refs/save-entity-refs';
import { NOTES, TASKS, withTestContext } from '../helpers';
import { holdTransaction, runRace, type RaceOutcome } from '../race';

// Races need two transactions open at the same time, so these tests call
// Synergy's functions inside their own transactions directly. A request through the guard holds
// its transaction from start to finish and gives a test no way to pause it.
// See tests/race.ts for how an order is forced.

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();

async function newEntity(provider: string, type: string): Promise<string> {
   const id = randomUUID();
   await withTestContext(owner, (context) =>
      registerEntity(context, {
         id,
         provider,
         type,
         displayName: 'An entity',
      }),
   );
   return id;
}

/** The rows of relationships between these entities, live or not */
async function countLinks(fromId: string, toId: string): Promise<number> {
   const [row] = await testAdminDb<{ total: number }[]>`
      SELECT count(*)::int AS total FROM relationships
      WHERE from_id = ${fromId} AND to_id = ${toId}
   `;
   return row?.total ?? 0;
}

function cite(fromId: string, toId: string, type = 'cites') {
   const id = randomUUID();
   return {
      id,
      run: (context: SynergyContext) =>
         createRelationship(context, {
            id,
            fromId,
            toId,
            type,
            holder: 'attached',
         }),
   };
}

/** The Synergy error code an outcome failed with; fails the test for any other end */
function failedWith(outcome: RaceOutcome<unknown>): string {
   if (outcome.committed || !(outcome.error instanceof SynergyError)) {
      throw new Error(
         `Expected a SynergyError, got ${JSON.stringify(outcome)}`,
      );
   }
   return outcome.error.code;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'races-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES}), (${owner}, ${TASKS})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a save on an old copy (D301)', () => {
   // The saving side of a passage link: the content_seq check first, then the
   // refs, the way a provider's save route does
   async function saveWithAnchor(
      noteId: string,
      baselineContentSeq: number,
      link: { id: string; fromId: string },
   ) {
      return withTestContext(owner, async (context) => {
         await saveEntityContent(context, {
            id: noteId,
            baselineContentSeq,
            bump: 'revision',
            displayName: 'A note',
         });
         await saveEntityRefs(context, {
            entityId: noteId,
            refs: {
               mentions: [],
               anchors: [
                  { relationshipId: link.id, anchoredText: 'a passage' },
               ],
               newMentionedRelationships: [],
               newAnchoredRelationships: [
                  {
                     role: 'solo',
                     id: link.id,
                     fromId: link.fromId,
                     type: 'cites',
                  },
               ],
            },
            isNewVersion: false,
         });
      });
   }

   async function readContentSeq(id: string): Promise<number> {
      const entity = await withRLS(owner, (tx) =>
         getEntity(tx, id, { includeDeleted: false }),
      );
      return entity?.contentSeq ?? -1;
   }

   it('answers stale_content and creates no link when B saved first and committed', async () => {
      const note = await newEntity(NOTES, 'note');
      const other = await newEntity(NOTES, 'note');
      const link = { id: randomUUID(), fromId: other };

      // A and B read the same copy
      const baseline = await readContentSeq(note);
      // B saves and commits
      await saveInAnotherTab(note, baseline);
      // A saves on the old copy
      const attempt = await saveWithAnchor(note, baseline, link).then(
         () => 'saved',
         (error: unknown) =>
            error instanceof SynergyError ? error.code : 'other',
      );

      expect(attempt).toBe('stale_content');
      expect(await countLinks(other, note)).toBe(0);
      expect(await readContentSeq(note)).toBe(baseline + 1);
   });

   it('answers stale_content when A waits on B, who commits during the wait', async () => {
      const note = await newEntity(NOTES, 'note');
      const other = await newEntity(NOTES, 'note');
      const baseline = await readContentSeq(note);

      const { a: otherTab, b: staleTab } = await runRace(
         testAdminDb,
         owner,
         // B (the first mover here) saves and holds its lock
         (context) =>
            saveEntityContent(context, {
               id: note,
               baselineContentSeq: baseline,
               bump: 'revision',
               displayName: 'B saved',
            }),
         // A, on the old copy, has to wait for B and then sees B's save
         async () =>
            saveWithAnchor(note, baseline, { id: randomUUID(), fromId: other }),
      );

      expect(otherTab.committed).toBe(true);
      expect(failedWith(staleTab)).toBe('stale_content');
      expect(await countLinks(other, note)).toBe(0);
   });

   // A plain save by "B": the content_seq moves by one
   async function saveInAnotherTab(noteId: string, baselineContentSeq: number) {
      await withTestContext(owner, (context) =>
         saveEntityContent(context, {
            id: noteId,
            baselineContentSeq,
            bump: 'revision',
            displayName: 'B saved',
         }),
      );
   }
});

describe('a delete racing a new reference (D325)', () => {
   it('the delete first: the reference is refused and the entity is gone', async () => {
      const task = await newEntity(TASKS, 'task');
      const note = await newEntity(NOTES, 'note');
      const reference = cite(note, task);

      const { a, b } = await runRace(
         testAdminDb,
         owner,
         (context) =>
            deleteEntity(context, {
               id: task,
               provider: TASKS,
               type: 'task',
            }),
         reference.run,
      );

      expect(a.committed).toBe(true);
      expect(failedWith(b)).toBe('not_found');
      expect(await countLinks(note, task)).toBe(0);
   });

   it('the reference first: the delete is refused and the entity stays', async () => {
      const task = await newEntity(TASKS, 'task');
      const note = await newEntity(NOTES, 'note');
      const reference = cite(note, task);

      const { a, b } = await runRace(
         testAdminDb,
         owner,
         reference.run,
         (context) =>
            deleteEntity(context, { id: task, provider: TASKS, type: 'task' }),
      );

      expect(a.committed).toBe(true);
      expect(failedWith(b)).toBe('delete_blocked');
      expect(await countLinks(note, task)).toBe(1);
   });

   it('never lets both commit', async () => {
      const task = await newEntity(TASKS, 'task');
      const note = await newEntity(NOTES, 'note');
      const reference = cite(note, task);

      const deleting = holdTransaction(owner, (context) =>
         deleteEntity(context, { id: task, provider: TASKS, type: 'task' }),
      );
      const linking = holdTransaction(owner, reference.run);
      deleting.release();
      linking.release();
      const outcomes = await Promise.all([deleting.ended, linking.ended]);

      expect(outcomes.filter((outcome) => outcome.committed)).toHaveLength(1);
   });
});

describe('two references that close a loop (D295)', () => {
   it('commits one and answers cycle to the other', async () => {
      const note1 = await newEntity(NOTES, 'note');
      const note2 = await newEntity(NOTES, 'note');

      const { a, b } = await runRace(
         testAdminDb,
         owner,
         cite(note1, note2).run,
         cite(note2, note1).run,
      );

      expect(a.committed).toBe(true);
      expect(failedWith(b)).toBe('cycle');
      expect(await countLinks(note1, note2)).toBe(1);
      expect(await countLinks(note2, note1)).toBe(0);
   });

   it('lets two associations run both ways, because only references can loop', async () => {
      const note1 = await newEntity(NOTES, 'note');
      const note2 = await newEntity(NOTES, 'note');

      const { a, b } = await runRace(
         testAdminDb,
         owner,
         cite(note1, note2, 'related-to').run,
         cite(note2, note1, 'related-to').run,
      );

      expect([a.committed, b.committed]).toEqual([true, true]);
   });
});
```

### `packages/platform/synergy/tests/integration/read-entities.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -2,25 +2,23 @@ import { randomUUID } from 'node:crypto';
 
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
-import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
+import { createETag, withApiGuard } from '@sidekick/core/api';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { createEntityETag } from '../../src/api/entity';
-import { createReadEntityHandler } from '../../src/api/read-entity';
-import { entityReadSchema } from '../../src/contracts/entity';
+import { setEntityStatus } from '../../src/entity/change-entity-status';
+import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
+import { readEntityEndpoint } from '../../src/entity/read-entity';
+import { registerEntity } from '../../src/entity/register-entity';
+import { saveEntityContent } from '../../src/entity/save-entity-content';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import {
-   registerEntity,
-   saveEntityContent,
-   setEntityStatus,
-} from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves GET /api/synergy/entities/:id end to end: the real guard, handler
 // and database, with only the Supabase session faked (see signInAs).
@@ -31,31 +29,16 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, entitlement: NOTES, type: 'note' },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, entitlement: TASKS, type: 'task' },
-   ],
-]);
 
 const owner = randomUUID();
 const revoked = randomUUID();
 const stranger = randomUUID();
 
 // The same guard options as apps/app's route files
-const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const GET = withApiGuard(withSynergyContext(readEntityEndpoint));
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
 
 function read(id: string, ifNoneMatch?: string) {
    return GET(
@@ -66,19 +49,18 @@ function read(id: string, ifNoneMatch?: string) {
    );
 }
 
-// Registers a fresh entity, straight through the repository
+// Registers a fresh entity, straight through registerEntity
 async function newEntity(
    user: string = owner,
    provider: typeof NOTES | typeof TASKS = NOTES,
 ): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type: provider === NOTES ? 'note' : 'task',
          displayName: provider === NOTES ? 'A note' : 'A task',
-         actor: { kind: 'human', id: user },
       }),
    );
    return id;
@@ -111,13 +93,12 @@ function saveOnce(
    bump: 'revision' | 'version',
    user: string = owner,
 ) {
-   return withRLS(user, (tx) =>
-      saveEntityContent(tx, {
+   return withTestContext(user, (context) =>
+      saveEntityContent(context, {
          id,
          baselineContentSeq: 0,
          bump,
          displayName: 'Saved',
-         actor: { kind: 'human', id: user },
       }),
    );
 }
@@ -162,7 +143,7 @@ describe('GET /api/synergy/entities/:id', () => {
       const entity = entityReadSchema.parse(await response.json());
 
       expect(response.status).toBe(200);
-      expect(response.headers.get('ETag')).toBe(createEntityETag(entity));
+      expect(response.headers.get('ETag')).toBe(createETag(entity));
       expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
       expect(entity).toMatchObject({
          id,
@@ -189,13 +170,12 @@ describe('GET /api/synergy/entities/:id', () => {
       signInAs(owner);
       const id = await newEntity();
       const etag = (await read(id)).headers.get('ETag') ?? '';
-      await withRLS(owner, (tx) =>
-         saveEntityContent(tx, {
+      await withTestContext(owner, (context) =>
+         saveEntityContent(context, {
             id,
             baselineContentSeq: 0,
             bump: 'revision',
             displayName: 'Edited',
-            actor: { kind: 'human', id: owner },
          }),
       );
 
@@ -267,11 +247,10 @@ describe('GET /api/synergy/entities/:id: the roll-up', () => {
       [
          'is deprecated',
          (id: string) =>
-            withRLS(owner, (tx) =>
-               setEntityStatus(tx, {
+            withTestContext(owner, (context) =>
+               setEntityStatus(context, {
                   id,
                   status: 'deprecated',
-                  actor: { kind: 'human', id: owner },
                }),
             ),
       ],
```

### `packages/platform/synergy/tests/integration/relationship-list-api.test.ts`

Change these lines. From #115, #117, #118, #120.

```diff
@@ -1,27 +1,27 @@
 import { randomUUID } from 'node:crypto';
 
-import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
+import { afterAll, assert, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
-import { createListRelationshipsHandler } from '../../src/api/list-relationships';
-import { createReadRelationshipHandler } from '../../src/api/read-relationship';
+import { registerEntity } from '../../src/entity/register-entity';
 import {
    relationshipSchema,
    relationshipsPageSchema,
-   relationshipWithMembersSchema,
-} from '../../src/contracts/relationship';
+} from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { deleteRelationshipEndpoint } from '../../src/relationship/delete-relationship';
+import { listRelationshipsEndpoint } from '../../src/relationship/list-relationships';
+import { readRelationshipEndpoint } from '../../src/relationship/read-relationship';
+import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves the list routes end to end: the real guard, handler and database,
 // with only the Supabase session faked (see signInAs).
@@ -32,26 +32,16 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-]);
-
 const owner = randomUUID();
 const stranger = randomUUID();
 
 // The same guard options as apps/app's route file
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const GET = withApiGuard(createReadRelationshipHandler(LINKABLE_TYPES));
-const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
+const GET = withApiGuard(withSynergyContext(readRelationshipEndpoint));
+const PATCH = withApiGuard(withSynergyContext(updateRelationshipEndpoint));
+const DELETE = withApiGuard(withSynergyContext(deleteRelationshipEndpoint));
 const GET_ENTITY_RELATIONSHIPS = withApiGuard(
-   createListRelationshipsHandler(LINKABLE_TYPES),
+   withSynergyContext(listRelationshipsEndpoint),
 );
 
 function get(id: string) {
@@ -60,6 +50,16 @@ function get(id: string) {
    });
 }
 
+function update(id: string, body: object) {
+   return PATCH(
+      new Request(`http://localhost/api/synergy/relationships/${id}`, {
+         method: 'PATCH',
+         body: JSON.stringify(body),
+      }),
+      { params: Promise.resolve({ id }) },
+   );
+}
+
 function remove(id: string) {
    return DELETE(
       new Request(`http://localhost/api/synergy/relationships/${id}`, {
@@ -82,13 +82,12 @@ function post(body: object, key?: string) {
 
 async function newNote(): Promise<string> {
    const id = randomUUID();
-   await withRLS(owner, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(owner, (context) =>
+      registerEntity(context, {
          id,
          provider: NOTES,
          type: 'note',
          displayName: 'A note',
-         actor: { kind: 'human', id: owner },
       }),
    );
    return id;
@@ -112,10 +111,9 @@ async function createListOf(size: number) {
    );
    const response = await post(body);
    expect(response.status).toBe(201);
-   return {
-      body,
-      created: relationshipWithMembersSchema.parse(await response.json()),
-   };
+   const created = relationshipSchema.parse(await response.json());
+   assert(created.role === 'list');
+   return { body, created };
 }
 
 async function countRows(ids: string[]): Promise<number> {
@@ -154,13 +152,13 @@ describe('POST /api/synergy/relationships with role list', () => {
          fromId: body.fromId,
          type: 'cites',
       });
-      expect(created.members?.map((member) => member.id)).toEqual(
+      expect(created.members.map((member) => member.id)).toEqual(
          body.members.map((member) => member.id),
       );
-      expect(created.members?.map((member) => member.toId)).toEqual(
+      expect(created.members.map((member) => member.toId)).toEqual(
          body.members.map((member) => member.toId),
       );
-      for (const member of created.members ?? []) {
+      for (const member of created.members) {
          expect(member).toMatchObject({
             role: 'member',
             parentId: body.id,
@@ -207,6 +205,17 @@ describe('POST /api/synergy/relationships with role list', () => {
       }
    });
 
+   it('answers 409 id_in_use for the id of a solo', async () => {
+      const [fromId, toId] = [await newNote(), await newNote()];
+      const solo = { id: randomUUID(), fromId, toId, type: 'cites' };
+      await post(solo);
+
+      const response = await post({ ...listBody(fromId, [toId]), id: solo.id });
+
+      expect(response.status).toBe(409);
+      expect(await response.json()).toEqual({ code: 'id_in_use' });
+   });
+
    it('answers 409 id_in_use when a member id belongs to another relationship', async () => {
       const { body: first } = await createListOf(1);
       const target = await newNote();
@@ -257,16 +266,17 @@ describe('POST /api/synergy/relationships with role member', () => {
          id,
          parentId: body.id,
          toId: await newNote(),
-         after: created.members?.[0]?.id,
+         after: created.members[0]?.id,
       });
 
       expect(response.status).toBe(201);
       const member = relationshipSchema.parse(await response.json());
-      expect(member).toMatchObject({ id, role: 'member', parentId: body.id });
-      const [first, second] = created.members ?? [];
+      assert(member.role === 'member');
+      expect(member).toMatchObject({ id, parentId: body.id });
+      const [first, second] = created.members;
       expect(
-         (first?.position ?? '') < (member.position ?? '') &&
-            (member.position ?? '') < (second?.position ?? ''),
+         (first?.position ?? '') < member.position &&
+            member.position < (second?.position ?? ''),
       ).toBe(true);
    });
 
@@ -309,7 +319,7 @@ describe('POST /api/synergy/relationships with role member', () => {
       const response = await post({
          role: 'member',
          id: randomUUID(),
-         parentId: created.members?.[0]?.id,
+         parentId: created.members[0]?.id,
          toId: await newNote(),
       });
 
@@ -345,6 +355,22 @@ describe('POST /api/synergy/relationships with role member', () => {
    });
 });
 
+describe('PATCH /api/synergy/relationships/:id of a list', () => {
+   it('answers the list with its members, the same body as a read', async () => {
+      const { body, created } = await createListOf(2);
+
+      const response = await update(body.id, { label: 'Sources' });
+
+      expect(response.status).toBe(200);
+      const changed = await response.json();
+      expect(changed).toMatchObject({
+         label: 'Sources',
+         members: created.members,
+      });
+      expect(changed).toEqual(await (await get(body.id)).json());
+   });
+});
+
 describe('GET /api/synergy/relationships/:id', () => {
    it('reads a list with its members in position order, after an insert', async () => {
       const { body, created } = await createListOf(3);
@@ -354,15 +380,16 @@ describe('GET /api/synergy/relationships/:id', () => {
          id: added,
          parentId: body.id,
          toId: await newNote(),
-         after: created.members?.[0]?.id,
+         after: created.members[0]?.id,
       });
 
       const response = await get(body.id);
 
       expect(response.status).toBe(200);
-      const read = relationshipWithMembersSchema.parse(await response.json());
+      const read = relationshipSchema.parse(await response.json());
+      assert(read.role === 'list');
       const [first, second, third] = body.members.map((member) => member.id);
-      expect(read.members?.map((member) => member.id)).toEqual([
+      expect(read.members.map((member) => member.id)).toEqual([
          first,
          added,
          second,
@@ -380,12 +407,10 @@ describe('GET /api/synergy/relationships/:id', () => {
          type: 'cites',
       });
 
-      for (const id of [soloId, created.members?.[0]?.id ?? '']) {
-         const read = relationshipWithMembersSchema.parse(
-            await (await get(id)).json(),
-         );
-         expect(read.id).toBe(id);
-         expect(read.members).toBeUndefined();
+      for (const id of [soloId, created.members[0]?.id ?? '']) {
+         const read = await (await get(id)).json();
+         expect(read).toMatchObject({ id });
+         expect(read).not.toHaveProperty('members');
       }
    });
 
```

### `packages/platform/synergy/tests/integration/relationship-lists-schema.test.ts`

Change these lines. From #117, #120.

```diff
@@ -6,8 +6,9 @@ import { afterAll, beforeAll, describe, expect, it } from 'vitest';
 import { withRLS } from '@sidekick/core/db';
 import { createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { relationships } from '../../src/db/schema/relationships';
-import { registerEntity } from '../../src/repository/entities';
+import { registerEntity } from '../../src/entity/register-entity';
+import { relationships } from '../../src/relationship/db-schema/relationships';
+import { withTestContext } from '../helpers';
 
 // The database alone refuses a bad list row: these tests write rows as
 // app_runtime, with no API in between, and read the constraint's name off the
@@ -26,13 +27,12 @@ function refusedBy(constraintName: string) {
 
 async function registerNewEntity() {
    const id = randomUUID();
-   await withRLS(owner, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(owner, (context) =>
+      registerEntity(context, {
          id,
          provider: 'sandbox-notes',
          type: 'note',
          displayName: 'an entity',
-         actor: { kind: 'human', id: owner },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/integration/relationship-lists.test.ts`

Change these lines. From #115, #117, #118, #120.

```diff
@@ -5,58 +5,39 @@ import { afterAll, beforeAll, describe, expect, it } from 'vitest';
 import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { SYNERGY_ERROR_CODE } from '../../src/contracts/errors';
-import type { UpdateRelationshipRequest } from '../../src/contracts/relationship';
+import { SYNERGY_ERROR_CODE } from '../../src/commons/contracts/errors';
+import { listOutgoingReferences } from '../../src/entity/commons/roll-up';
+import { registerEntity } from '../../src/entity/register-entity';
+import { addListMember } from '../../src/relationship/commons/add-list-member';
+import type { UpdateRelationshipRequest } from '../../src/relationship/commons/contracts/relationship';
+import { createRelationship } from '../../src/relationship/commons/create-solo-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import {
-   addListMember,
-   createRelationship,
-   createRelationshipList,
-   deleteRelationship,
-   getLiveRelationshipDetail,
    getRelationship,
    listMembers,
-   listOutgoingReferences,
-   updateRelationship,
-} from '../../src/repository/relationships';
-
-// Proves the repository's list functions as a provider's route calls them:
+} from '../../src/relationship/commons/relationships';
+import { createRelationshipList } from '../../src/relationship/create-relationship/create-relationship-list';
+import { deleteRelationship } from '../../src/relationship/delete-relationship';
+import { getLiveRelationshipDetail } from '../../src/relationship/read-relationship';
+import { updateRelationship } from '../../src/relationship/update-relationship';
+import { NOTES, TASKS, withTestContext } from '../helpers';
+
+// Proves Synergy's list functions as a provider's route calls them:
 // through withRLS as app_runtime, with no HTTP layer in between. A thrown
 // error rolls the transaction back (D268), so "nothing is written" is read
 // back with a second transaction.
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
-
 const owner = randomUUID();
-const actor = { kind: 'human', id: owner } as const;
 
 async function newEntity(provider = NOTES, type = 'note'): Promise<string> {
    const id = randomUUID();
-   await withRLS(owner, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(owner, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type,
          displayName: 'An entity',
-         actor,
       }),
    );
    return id;
@@ -74,19 +55,19 @@ function createList(
    } = {},
 ) {
    const { id = randomUUID(), type = 'cites', memberIds = [] } = options;
-   return withRLS(owner, (tx) =>
-      createRelationshipList(tx, {
-         id,
-         fromId,
-         type,
-         members: toIds.map((toId, index) => ({
-            id: memberIds[index] ?? randomUUID(),
-            toId,
-         })),
-         actor,
-         linkableTypes: LINKABLE_TYPES,
-         enabledFeatures: options.enabledFeatures ?? [NOTES, TASKS],
-      }),
+   return withTestContext(
+      owner,
+      (context) =>
+         createRelationshipList(context, {
+            id,
+            fromId,
+            type,
+            members: toIds.map((toId, index) => ({
+               id: memberIds[index] ?? randomUUID(),
+               toId,
+            })),
+         }),
+      options.enabledFeatures,
    );
 }
 
@@ -100,16 +81,16 @@ function addMember(
       enabledFeatures?: string[];
    } = {},
 ) {
-   return withRLS(owner, (tx) =>
-      addListMember(tx, {
-         id: options.id ?? randomUUID(),
-         parentId,
-         toId,
-         after: options.after,
-         actor,
-         linkableTypes: LINKABLE_TYPES,
-         enabledFeatures: options.enabledFeatures ?? [NOTES, TASKS],
-      }),
+   return withTestContext(
+      owner,
+      (context) =>
+         addListMember(context, {
+            id: options.id ?? randomUUID(),
+            parentId,
+            toId,
+            after: options.after,
+         }),
+      options.enabledFeatures,
    );
 }
 
@@ -139,7 +120,7 @@ describe('createRelationshipList', () => {
 
       const created = await createList(note, targets, { id });
 
-      expect(created.list).toMatchObject({
+      expect(created).toMatchObject({
          id,
          role: 'list',
          fromId: note,
@@ -174,12 +155,12 @@ describe('createRelationshipList', () => {
       const events = await testAdminDb`
          SELECT subject_id FROM outbox
          WHERE kind = 'relationship.created'
-            AND subject_id IN ${testAdminDb([created.list.id, ...created.members.map((member) => member.id)])}
+            AND subject_id IN ${testAdminDb([created.id, ...created.members.map((member) => member.id)])}
          ORDER BY id
       `;
 
       expect(events.map((event) => event.subject_id)).toEqual([
-         created.list.id,
+         created.id,
          ...created.members.map((member) => member.id),
       ]);
    });
@@ -188,16 +169,13 @@ describe('createRelationshipList', () => {
       const a = await newEntity();
       const b = await newEntity();
       // b already points at a, so a -> b would close a loop
-      await withRLS(owner, (tx) =>
-         createRelationship(tx, {
+      await withTestContext(owner, (context) =>
+         createRelationship(context, {
             id: randomUUID(),
             fromId: b,
             toId: a,
             type: 'cites',
             holder: 'attached',
-            actor,
-            linkableTypes: LINKABLE_TYPES,
-            enabledFeatures: [NOTES, TASKS],
          }),
       );
       const id = randomUUID();
@@ -216,16 +194,13 @@ describe('createRelationshipList', () => {
    it('lets an association list loop: only a reference closes one', async () => {
       const a = await newEntity();
       const b = await newEntity();
-      await withRLS(owner, (tx) =>
-         createRelationship(tx, {
+      await withTestContext(owner, (context) =>
+         createRelationship(context, {
             id: randomUUID(),
             fromId: b,
             toId: a,
             type: 'related-to',
             holder: 'attached',
-            actor,
-            linkableTypes: LINKABLE_TYPES,
-            enabledFeatures: [NOTES, TASKS],
          }),
       );
 
@@ -242,7 +217,7 @@ describe('createRelationshipList', () => {
          createList(note, [note], { type: 'related-to' }),
       ).rejects.toMatchObject(refused);
 
-      const { list } = await createList(note, [await newEntity()], {
+      const list = await createList(note, [await newEntity()], {
          type: 'related-to',
       });
       await expect(addMember(list.id, note)).rejects.toMatchObject(refused);
@@ -295,7 +270,7 @@ describe('addListMember', () => {
       const note = await newEntity();
       const targets = [await newEntity(), await newEntity(), await newEntity()];
       const created = await createList(note, targets);
-      return { note, targets, created, listId: created.list.id };
+      return { note, targets, created, listId: created.id };
    }
 
    it('adds a member last when `after` is left out', async () => {
@@ -380,16 +355,13 @@ describe('addListMember', () => {
    it('answers cycle for a target that would close a loop', async () => {
       const { note, listId } = await newList();
       const loopTarget = await newEntity();
-      await withRLS(owner, (tx) =>
-         createRelationship(tx, {
+      await withTestContext(owner, (context) =>
+         createRelationship(context, {
             id: randomUUID(),
             fromId: loopTarget,
             toId: note,
             type: 'cites',
             holder: 'attached',
-            actor,
-            linkableTypes: LINKABLE_TYPES,
-            enabledFeatures: [NOTES, TASKS],
          }),
       );
 
@@ -422,7 +394,7 @@ describe('updateRelationship on the members of a list', () => {
       const note = await newEntity();
       const targets = [await newEntity(), await newEntity(), await newEntity()];
       const created = await createList(note, targets);
-      return { note, targets, created, listId: created.list.id };
+      return { note, targets, created, listId: created.id };
    }
 
    // Moves one relationship as the owner
@@ -431,14 +403,14 @@ describe('updateRelationship on the members of a list', () => {
       changes: UpdateRelationshipRequest,
       enabledFeatures: string[] = [NOTES, TASKS],
    ) {
-      return withRLS(owner, (tx) =>
-         updateRelationship(tx, {
-            relationshipId,
-            changes,
-            actor,
-            linkableTypes: LINKABLE_TYPES,
-            enabledFeatures,
-         }),
+      return withTestContext(
+         owner,
+         (context) =>
+            updateRelationship(context, {
+               relationshipId,
+               changes,
+            }),
+         enabledFeatures,
       );
    }
 
@@ -527,16 +499,13 @@ describe('updateRelationship on the members of a list', () => {
    it('answers not_a_member for an `after` outside the list, or on a row that is no member', async () => {
       const { note, created, listId } = await newList();
       const other = await newList();
-      const solo = await withRLS(owner, (tx) =>
-         createRelationship(tx, {
+      const solo = await withTestContext(owner, (context) =>
+         createRelationship(context, {
             id: randomUUID(),
             fromId: note,
             toId: other.targets[0] ?? '',
             type: 'cites',
             holder: 'attached',
-            actor,
-            linkableTypes: LINKABLE_TYPES,
-            enabledFeatures: [NOTES, TASKS],
          }),
       );
       const member = created.members[0]?.id ?? '';
@@ -583,13 +552,13 @@ describe('deleting a list and its members', () => {
       const note = await newEntity();
       const targets = [await newEntity(), await newEntity(), await newEntity()];
       const created = await createList(note, targets);
-      return { targets, created, listId: created.list.id };
+      return { targets, created, listId: created.id };
    }
 
    // Deletes one relationship as the owner
    function deleteAsOwner(relationshipId: string) {
-      return withRLS(owner, (tx) =>
-         deleteRelationship(tx, { relationshipId, actor }),
+      return withTestContext(owner, (context) =>
+         deleteRelationship(context, relationshipId),
       );
    }
 
@@ -680,20 +649,16 @@ describe('deleting a list and its members', () => {
          getLiveRelationshipDetail(tx, listId),
       );
 
-      expect(detail?.relationship.deletedAt).toBeNull();
-      expect(detail?.members).toEqual([]);
+      expect(detail).toMatchObject({ deletedAt: null, members: [] });
    });
 
    it('takes the members too when a PATCH detaches the list', async () => {
       const { created, listId } = await newList();
 
-      await withRLS(owner, (tx) =>
-         updateRelationship(tx, {
+      const detached = await withTestContext(owner, (context) =>
+         updateRelationship(context, {
             relationshipId: listId,
             changes: { attached: false },
-            actor,
-            linkableTypes: LINKABLE_TYPES,
-            enabledFeatures: [NOTES, TASKS],
          }),
       );
 
@@ -703,7 +668,7 @@ describe('deleting a list and its members', () => {
       );
       expect(list?.deletedAt).not.toBeNull();
       expect(member?.deletionBatchId).toBe(list?.deletionBatchId);
-      expect(await readTargets(listId)).toEqual([]);
+      expect(detached).toMatchObject({ id: listId, members: [] });
    });
 });
 
```

### `packages/platform/synergy/tests/integration/relationship-types.test.ts`

Change these lines. From #117, #118.

```diff
@@ -7,13 +7,13 @@ import { withRLS } from '@sidekick/core/db';
 import { createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { listRelationshipTypesHandler } from '../../src/api/list-relationship-types';
 import {
    relationshipTypeSchema,
    type RelationshipType,
-} from '../../src/contracts/relationship-type';
-import { relationshipTypes } from '../../src/db/schema/relationship-types';
-import { signInAs } from '../helpers';
+} from '../../src/relationship/commons/contracts/relationship-type';
+import { relationshipTypes } from '../../src/relationship/db-schema/relationship-types';
+import { listRelationshipTypesEndpoint } from '../../src/relationship/list-relationship-types';
+import { signInAs, withSynergyContext } from '../helpers';
 
 // Proves GET /api/synergy/relationship-types end to end: the real guard, handler
 // and database, with only the Supabase session faked (see signInAs).
@@ -26,7 +26,7 @@ const testAuthDb = createTestAuthDb();
 const user = randomUUID();
 
 // The same guard options as apps/app's route file: none
-const GET = withApiGuard(listRelationshipTypesHandler);
+const GET = withApiGuard(withSynergyContext(listRelationshipTypesEndpoint));
 
 async function list(): Promise<RelationshipType[]> {
    const response = await GET(
```

### `packages/platform/synergy/tests/integration/staleness.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,27 +3,26 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { createListRelationshipsHandler } from '../../src/api/list-relationships';
-import { createMoveRelationshipSnapshotHandler } from '../../src/api/move-relationship-snapshot';
-import { createReadEntityHandler } from '../../src/api/read-entity';
-import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
-import { entityReadSchema } from '../../src/contracts/entity';
-import { relationshipsPageSchema } from '../../src/contracts/relationship';
+import { changeEntityStatusEndpoint } from '../../src/entity/change-entity-status';
+import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
+import { readEntityEndpoint } from '../../src/entity/read-entity';
+import { registerEntity } from '../../src/entity/register-entity';
+import { saveEntityContent } from '../../src/entity/save-entity-content';
+import { relationshipsPageSchema } from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { listRelationshipsEndpoint } from '../../src/relationship/list-relationships';
+import { moveRelationshipSnapshotEndpoint } from '../../src/relationship/move-relationship-snapshot';
+import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import {
-   registerEntity,
-   saveEntityContent,
-} from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // The lesson's rules from a reader's view: a note cites a task, the task
 // moves on, and the note's author sees the dots and clears them. Every call
@@ -36,51 +35,31 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
 
 const owner = randomUUID();
 
 // The same guard options as apps/app's route files
-const CREATE = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const READ = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
-const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
+const CREATE = withApiGuard(withSynergyContext(createRelationshipEndpoint));
+const UPDATE = withApiGuard(withSynergyContext(updateRelationshipEndpoint));
+const READ = withApiGuard(withSynergyContext(readEntityEndpoint));
+const LIST = withApiGuard(withSynergyContext(listRelationshipsEndpoint));
 const CHANGE_STATUS = withApiGuard(
-   createChangeEntityStatusHandler(LINKABLE_TYPES),
-   { lockUser: true },
+   withSynergyContext(changeEntityStatusEndpoint),
 );
 const MOVE_SNAPSHOT = withApiGuard(
-   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
-   { lockUser: true },
+   withSynergyContext(moveRelationshipSnapshotEndpoint),
 );
 
 async function registerNewEntity(provider: typeof NOTES | typeof TASKS) {
    const id = randomUUID();
-   await withRLS(owner, (tx) => {
-      return registerEntity(tx, {
+   await withTestContext(owner, (context) => {
+      return registerEntity(context, {
          id,
          provider,
          type: provider === NOTES ? 'note' : 'task',
          displayName: 'an entity',
-         actor: { kind: 'human', id: owner },
       });
    });
    return id;
@@ -102,13 +81,12 @@ async function relate(fromId: string, toId: string, type: string) {
 
 // The first save of a fresh entity (its content_seq is still 0)
 async function saveFirstTime(id: string, bump: 'version' | 'revision') {
-   await withRLS(owner, (tx) =>
-      saveEntityContent(tx, {
+   await withTestContext(owner, (context) =>
+      saveEntityContent(context, {
          id,
          baselineContentSeq: 0,
          bump,
          displayName: 'saved',
-         actor: { kind: 'human', id: owner },
       }),
    );
 }
```

### `packages/platform/synergy/tests/integration/supersede.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -7,16 +7,18 @@ import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { deleteRelationshipHandler } from '../../src/api/delete-relationship';
-import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
-import { supersedeConfirmationBodySchema } from '../../src/contracts/errors';
+import { supersedeConfirmationBodySchema } from '../../src/commons/contracts/errors';
+import { getEntity } from '../../src/commons/entities';
+import { registerEntity } from '../../src/entity/register-entity';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { deleteRelationshipEndpoint } from '../../src/relationship/delete-relationship';
+import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { getEntity, registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves supersede end to end: the real guard, handler and database, with
 // only the Supabase session faked (see signInAs).
@@ -27,20 +29,9 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-]);
-
 const owner = randomUUID();
 
-const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const PATCH = withApiGuard(withSynergyContext(updateRelationshipEndpoint));
 function patch(id: string, body: object) {
    return PATCH(
       new Request(`http://localhost/api/synergy/relationships/${id}`, {
@@ -51,7 +42,7 @@ function patch(id: string, body: object) {
    );
 }
 
-const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
+const DELETE = withApiGuard(withSynergyContext(deleteRelationshipEndpoint));
 function remove(id: string) {
    return DELETE(
       new Request(`http://localhost/api/synergy/relationships/${id}`, {
@@ -62,9 +53,7 @@ function remove(id: string) {
 }
 
 // The same guard options as apps/app's route file
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
 function post(body: object) {
    return POST(
       new Request('http://localhost/api/synergy/relationships', {
@@ -86,13 +75,12 @@ function supersede(oldId: string, newId: string, confirm?: boolean) {
 
 async function newNote(): Promise<string> {
    const id = randomUUID();
-   await withRLS(owner, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(owner, (context) =>
+      registerEntity(context, {
          id,
          provider: NOTES,
          type: 'note',
          displayName: 'A note',
-         actor: { kind: 'human', id: owner },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/integration/tags.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -11,28 +11,29 @@ import {
 } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 
-import { createApplyTagHandler } from '../../src/api/apply-tag';
-import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
-import { listTagsHandler } from '../../src/api/list-tags';
-import { createReadEntityHandler } from '../../src/api/read-entity';
-import { createRemoveTagHandler } from '../../src/api/remove-tag';
-import { renameTagHandler } from '../../src/api/rename-tag';
-import { entityReadSchema } from '../../src/contracts/entity';
+import { changeEntityStatusEndpoint } from '../../src/entity/change-entity-status';
+import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
+import { readEntityEndpoint } from '../../src/entity/read-entity';
+import { registerEntity } from '../../src/entity/register-entity';
+import { applyTagEndpoint } from '../../src/tag/apply-tag';
 import {
    tagSchema,
    tagsPageSchema,
    type Tag,
    type TagsPage,
-} from '../../src/contracts/tag';
+} from '../../src/tag/commons/contracts/tag';
+import { listTagsEndpoint } from '../../src/tag/list-tags';
+import { removeTagEndpoint } from '../../src/tag/remove-tag';
+import { renameTagEndpoint } from '../../src/tag/rename-tag';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // The real guard, handlers and database; only the Supabase session is faked
 // (see signInAs).
@@ -45,35 +46,16 @@ const testAdminDb = createTestAdminDb();
 
 const stranger = randomUUID();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
-
 // The same guard options as apps/app's route files
-const POST_TAG = withApiGuard(createApplyTagHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const DELETE_TAG = withApiGuard(createRemoveTagHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const POST_TAG = withApiGuard(withSynergyContext(applyTagEndpoint));
+const DELETE_TAG = withApiGuard(withSynergyContext(removeTagEndpoint));
 
-const GET_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
+const GET_ENTITY = withApiGuard(withSynergyContext(readEntityEndpoint));
 const PATCH_STATUS = withApiGuard(
-   createChangeEntityStatusHandler(LINKABLE_TYPES),
-   { lockUser: true },
+   withSynergyContext(changeEntityStatusEndpoint),
 );
-const GET_TAGS = withApiGuard(listTagsHandler);
-const PATCH_TAG = withApiGuard(renameTagHandler, { lockUser: true });
+const GET_TAGS = withApiGuard(withSynergyContext(listTagsEndpoint));
+const PATCH_TAG = withApiGuard(withSynergyContext(renameTagEndpoint));
 
 // A new owner for each test, so no test sees another one's tags
 let owner: string;
@@ -145,13 +127,12 @@ async function createEntity(
    type: string,
 ): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type,
          displayName: 'Tagged entity',
-         actor: { kind: 'human', id: user },
       }),
    );
 
```

### `packages/platform/synergy/tests/integration/update-relationship.test.ts`

Change these lines. From #117, #118, #120.

```diff
@@ -3,19 +3,21 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { requireRow, withRLS } from '@sidekick/core/db';
+import { requireRow } from '@sidekick/core/db';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
-import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
-import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
-import { relationshipSchema } from '../../src/contracts/relationship';
+import { registerEntity } from '../../src/entity/register-entity';
+import { relationshipSchema } from '../../src/relationship/commons/contracts/relationship';
+import { createRelationshipEndpoint } from '../../src/relationship/create-relationship/create-relationship';
+import { updateRelationshipEndpoint } from '../../src/relationship/update-relationship';
 import {
-   buildLinkableTypeKey,
-   type LinkableTypes,
-} from '../../src/registration/linkable-type';
-import { registerEntity } from '../../src/repository/entities';
-import { signInAs } from '../helpers';
+   NOTES,
+   signInAs,
+   TASKS,
+   withSynergyContext,
+   withTestContext,
+} from '../helpers';
 
 // Proves PATCH /api/synergy/relationships/:id end to end: the real guard, handler and
 // database, with only the Supabase session faked (see signInAs).
@@ -26,33 +28,16 @@ vi.mock('@sidekick/core/supabase/server', () => ({
 const testAuthDb = createTestAuthDb();
 const testAdminDb = createTestAdminDb();
 
-const NOTES = 'sandbox-notes';
-const TASKS = 'sandbox-tasks';
-
 // What the features registry builds for the app; Synergy's tests can't
 // import the registry (the registry sits above Synergy).
-const LINKABLE_TYPES: LinkableTypes = new Map([
-   [
-      buildLinkableTypeKey(NOTES, 'note'),
-      { provider: NOTES, type: 'note', entitlement: NOTES },
-   ],
-   [
-      buildLinkableTypeKey(TASKS, 'task'),
-      { provider: TASKS, type: 'task', entitlement: TASKS },
-   ],
-]);
 
 const owner = randomUUID();
 const revoked = randomUUID();
 const stranger = randomUUID();
 
 // The same guard options as apps/app's route files
-const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
-const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
-   lockUser: true,
-});
+const POST = withApiGuard(withSynergyContext(createRelationshipEndpoint));
+const PATCH = withApiGuard(withSynergyContext(updateRelationshipEndpoint));
 
 interface RelationshipBody {
    fromId: string;
@@ -93,13 +78,12 @@ async function newEntity(
    type = 'note',
 ): Promise<string> {
    const id = randomUUID();
-   await withRLS(user, (tx) =>
-      registerEntity(tx, {
+   await withTestContext(user, (context) =>
+      registerEntity(context, {
          id,
          provider,
          type,
          displayName: 'An entity',
-         actor: { kind: 'human', id: user },
       }),
    );
    return id;
```

### `packages/platform/synergy/tests/race.ts`

Change these lines. From #120.

```diff
@@ -1,6 +1,9 @@
-import { withRLS, type RlsTx } from '@sidekick/core/db';
+import { withRLS } from '@sidekick/core/db';
 import type { createTestAdminDb } from '@sidekick/test-utils/db';
 
+import type { SynergyContext } from '../src/commons/context';
+import { createTestContext } from './helpers';
+
 type AdminDb = ReturnType<typeof createTestAdminDb>;
 
 /** How a held transaction ended: its work returned a value, or threw an error */
@@ -19,13 +22,13 @@ export interface HeldTransaction<T> {
 
 /**
  * Starts a transaction for `userId` that runs `work` and then stays open until
- * `release()`. A test uses two of them to force an order that sequential
+ * `release()`, with the context an entity endpoint gets. A test uses two of them to force an order that sequential
  * calls never produce: A does its work and holds its locks, B starts while A is
  * still open, and only then A commits.
  */
 export function holdTransaction<T>(
    userId: string,
-   work: (tx: RlsTx) => Promise<T>,
+   work: (context: SynergyContext) => Promise<T>,
 ): HeldTransaction<T> {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
@@ -38,7 +41,7 @@ export function holdTransaction<T>(
 
    const ended = withRLS(userId, async (tx): Promise<T> => {
       try {
-         return await work(tx);
+         return await work(createTestContext(tx, userId));
       } finally {
          markWorked();
          await gate;
@@ -101,8 +104,8 @@ export async function waitUntilBlockedOrDone(
 export async function runRace<A, B>(
    adminDb: AdminDb,
    userId: string,
-   first: (tx: RlsTx) => Promise<A>,
-   second: (tx: RlsTx) => Promise<B>,
+   first: (context: SynergyContext) => Promise<A>,
+   second: (context: SynergyContext) => Promise<B>,
 ): Promise<{ a: RaceOutcome<A>; b: RaceOutcome<B> }> {
    const a = holdTransaction(userId, first);
    await a.worked;
```

## Notes and tasks

The same helpers, with the types of each feature.

### `packages/features/_sandbox/notes/tests/helpers.ts`

Replace the whole file. From #118, #120, #122.

```ts
import { vi } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createServerClient } from '@sidekick/core/supabase/server';
import {
   buildLinkableTypes,
   createEntity,
   createSynergyContextWrapper,
} from '@sidekick/synergy/server';

import { FEATURE_KEY } from '../src';
import { LINKABLE_TYPES } from '../src/server';

/**
 * The registry's `withSynergyContext`, for this package's own linkable types:
 * a feature package may not import the registry, which sits above it.
 */
export const withSynergyContext = createSynergyContextWrapper(LINKABLE_TYPES);

/**
 * Creates an entity of another feature, such as a task, as `userId`: only its
 * entry in Synergy, with no row of that feature. Through createEntity, the
 * call that every feature makes (D337).
 */
export async function createForeignEntity(
   userId: string,
   entity: { id: string; provider: string; type: string; displayName: string },
): Promise<void> {
   await withRLS(userId, (tx) =>
      createEntity(
         {
            tx,
            userId,
            actor: { kind: 'human', id: userId },
            linkableTypes: buildLinkableTypes(LINKABLE_TYPES),
            enabledFeatures: [FEATURE_KEY],
         },
         {
            ...entity,
            refs: 'none',
            find: async () => undefined,
            matches: () => false,
            insert: async () => undefined,
         },
      ),
   );
}

/**
 * Makes the next requests arrive signed in as this user. The test file must
 * mock `@sidekick/core/supabase/server` first, so the guard's real
 * resolveApiCaller reads this stand-in session instead of Supabase Auth.
 */
export function signInAs(userId: string): void {
   const session = {
      auth: {
         getUser: async () => ({ data: { user: { id: userId } }, error: null }),
      },
   };

   // The one cast in our tests: a stand-in for Supabase's client, which has
   // hundreds of members; resolveApiCaller only ever calls auth.getUser().
   vi.mocked(createServerClient).mockResolvedValue(
      session as unknown as Awaited<ReturnType<typeof createServerClient>>,
   );
}
```

### `packages/features/_sandbox/notes/tests/integration/delete-note.test.ts`

Change these lines. From #116, #118, #120, #122.

```diff
@@ -3,31 +3,26 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import {
    deleteBlockedBodySchema,
    relationshipsPageSchema,
 } from '@sidekick/synergy/contracts';
 import {
-   buildLinkableTypeKey,
-   createCreateRelationshipHandler,
-   createListRelationshipsHandler,
-   createReadEntityHandler,
-   deleteRelationshipHandler,
-   registerEntity,
-   type LinkableTypes,
+   createRelationshipEndpoint,
+   deleteRelationshipEndpoint,
+   listRelationshipsEndpoint,
+   readEntityEndpoint,
 } from '@sidekick/synergy/server';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
 import { FEATURE_KEY } from '../../src';
 import {
-   createCreateNoteHandler,
-   createSaveNoteHandler,
-   deleteNoteHandler,
-   LINKABLE_TYPES,
+   createNoteEndpoint,
+   deleteNoteEndpoint,
+   saveNoteEndpoint,
 } from '../../src/server';
-import { signInAs } from '../helpers';
+import { createForeignEntity, signInAs, withSynergyContext } from '../helpers';
 
 // A delete is refused while a live reference points at the note, and takes the
 // note's own links with it (lesson 11). Every call goes through the real guard,
@@ -42,39 +37,26 @@ const testAdminDb = createTestAdminDb();
 const owner = randomUUID();
 const stranger = randomUUID();
 
-// What the features registry builds for the app, from this package's own
-// types: the notes package may not import the registry
-const LINKABLE: LinkableTypes = new Map(
-   LINKABLE_TYPES.map((linkable) => [
-      buildLinkableTypeKey(linkable.provider, linkable.type),
-      linkable,
-   ]),
-);
-
 // The same guard options as apps/app's route files
-const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
+const POST_NOTE = withApiGuard(withSynergyContext(createNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
+const PUT_NOTE = withApiGuard(withSynergyContext(saveNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const DELETE_NOTE = withApiGuard(deleteNoteHandler, {
+const DELETE_NOTE = withApiGuard(withSynergyContext(deleteNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
+const READ_ENTITY = withApiGuard(withSynergyContext(readEntityEndpoint));
 const LIST_RELATIONSHIPS = withApiGuard(
-   createListRelationshipsHandler(LINKABLE),
+   withSynergyContext(listRelationshipsEndpoint),
 );
 const POST_RELATIONSHIP = withApiGuard(
-   createCreateRelationshipHandler(LINKABLE),
-   { lockUser: true },
+   withSynergyContext(createRelationshipEndpoint),
+);
+const DELETE_RELATIONSHIP = withApiGuard(
+   withSynergyContext(deleteRelationshipEndpoint),
 );
-const DELETE_RELATIONSHIP = withApiGuard(deleteRelationshipHandler, {
-   lockUser: true,
-});
 
 const EMPTY_BODY = { type: 'doc', content: [{ type: 'paragraph' }] };
 
@@ -297,9 +279,9 @@ describe('DELETE /api/sandbox/notes/:id', () => {
          expect(relationships).toEqual([
             expect.objectContaining({
                id: linkId,
-               state: 'deleted',
                relatedEntity: expect.objectContaining({
                   displayName: 'Fix sink',
+                  availability: 'deleted',
                }),
             }),
          ]);
@@ -374,15 +356,12 @@ describe('DELETE /api/sandbox/notes/:id', () => {
       const foreign = await createNote();
       signInAs(owner);
       const task = randomUUID();
-      await withRLS(owner, (tx) =>
-         registerEntity(tx, {
-            id: task,
-            provider: 'sandbox-tasks',
-            type: 'task',
-            displayName: 'A task',
-            actor: { kind: 'human', id: owner },
-         }),
-      );
+      await createForeignEntity(owner, {
+         id: task,
+         provider: 'sandbox-tasks',
+         type: 'task',
+         displayName: 'A task',
+      });
 
       for (const id of [task, foreign, randomUUID(), 'not-a-uuid']) {
          const response = await remove(id);
```

### `packages/features/_sandbox/notes/tests/integration/note-anchors.test.ts`

Change these lines. From #118.

```diff
@@ -11,25 +11,19 @@ import {
    TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
 } from '@sidekick/synergy/contracts';
 import {
-   buildLinkableTypeKey,
-   createCreateRelationshipHandler,
-   createListRelationshipsHandler,
-   createMoveRelationshipSnapshotHandler,
-   createReadEntityHandler,
-   deleteRelationshipHandler,
-   type LinkableTypes,
+   createRelationshipEndpoint,
+   deleteRelationshipEndpoint,
+   listRelationshipsEndpoint,
+   moveRelationshipSnapshotEndpoint,
+   readEntityEndpoint,
 } from '@sidekick/synergy/server';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
 import { FEATURE_KEY } from '../../src';
 import { noteSchema } from '../../src/contracts';
-import {
-   createCreateNoteHandler,
-   createSaveNoteHandler,
-   LINKABLE_TYPES,
-} from '../../src/server';
-import { signInAs } from '../helpers';
+import { createNoteEndpoint, saveNoteEndpoint } from '../../src/server';
+import { signInAs, withSynergyContext } from '../helpers';
 
 // A link can point at words of a note: the note's own save carries the anchor
 // and declares the link (lesson 10). In these tests A is the source and B the
@@ -45,39 +39,26 @@ const testAdminDb = createTestAdminDb();
 const owner = randomUUID();
 const stranger = randomUUID();
 
-// What the features registry builds for the app, from this package's own
-// types: the notes package may not import the registry
-const LINKABLE: LinkableTypes = new Map(
-   LINKABLE_TYPES.map((linkable) => [
-      buildLinkableTypeKey(linkable.provider, linkable.type),
-      linkable,
-   ]),
-);
-
 // The same guard options as apps/app's route files
-const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
+const POST_NOTE = withApiGuard(withSynergyContext(createNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
+const PUT_NOTE = withApiGuard(withSynergyContext(saveNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 const POST_RELATIONSHIP = withApiGuard(
-   createCreateRelationshipHandler(LINKABLE),
-   { lockUser: true },
+   withSynergyContext(createRelationshipEndpoint),
 );
 const LIST_RELATIONSHIPS = withApiGuard(
-   createListRelationshipsHandler(LINKABLE),
+   withSynergyContext(listRelationshipsEndpoint),
 );
-const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
+const READ_ENTITY = withApiGuard(withSynergyContext(readEntityEndpoint));
 const MOVE_SNAPSHOT = withApiGuard(
-   createMoveRelationshipSnapshotHandler(LINKABLE),
-   { lockUser: true },
+   withSynergyContext(moveRelationshipSnapshotEndpoint),
+);
+const DELETE_RELATIONSHIP = withApiGuard(
+   withSynergyContext(deleteRelationshipEndpoint),
 );
-const DELETE_RELATIONSHIP = withApiGuard(deleteRelationshipHandler, {
-   lockUser: true,
-});
 
 /** Text under the anchor of one or more links */
 const anchored = (text: string, ...relationshipIds: string[]) => ({
```

### `packages/features/_sandbox/notes/tests/integration/note-mentions.test.ts`

Change these lines. From #118, #121.

```diff
@@ -5,22 +5,16 @@ import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 import { withApiGuard } from '@sidekick/core/api';
 import { TIPTAP_MARK_TYPE_FOR_RELATIONSHIP } from '@sidekick/synergy/contracts';
 import {
-   buildLinkableTypeKey,
-   createCreateRelationshipHandler,
-   createUpdateRelationshipHandler,
-   type LinkableTypes,
+   createRelationshipEndpoint,
+   updateRelationshipEndpoint,
 } from '@sidekick/synergy/server';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
 import { FEATURE_KEY } from '../../src';
 import { noteSchema } from '../../src/contracts';
-import {
-   createCreateNoteHandler,
-   createSaveNoteHandler,
-   LINKABLE_TYPES,
-} from '../../src/server';
-import { signInAs } from '../helpers';
+import { createNoteEndpoint, saveNoteEndpoint } from '../../src/server';
+import { signInAs, withSynergyContext } from '../helpers';
 
 // A note's save reports its marks, and Synergy keeps `mentioned` equal to the
 // source's marks (lesson 9). Every call goes through the real guard,
@@ -35,31 +29,18 @@ const testAdminDb = createTestAdminDb();
 const owner = randomUUID();
 const stranger = randomUUID();
 
-// What the features registry builds for the app, from this package's own
-// types: the notes package may not import the registry
-const LINKABLE: LinkableTypes = new Map(
-   LINKABLE_TYPES.map((linkable) => [
-      buildLinkableTypeKey(linkable.provider, linkable.type),
-      linkable,
-   ]),
-);
-
 // The same guard options as apps/app's route files
-const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
+const POST_NOTE = withApiGuard(withSynergyContext(createNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
+const PUT_NOTE = withApiGuard(withSynergyContext(saveNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 const POST_RELATIONSHIP = withApiGuard(
-   createCreateRelationshipHandler(LINKABLE),
-   { lockUser: true },
+   withSynergyContext(createRelationshipEndpoint),
 );
 const PATCH_RELATIONSHIP = withApiGuard(
-   createUpdateRelationshipHandler(LINKABLE),
-   { lockUser: true },
+   withSynergyContext(updateRelationshipEndpoint),
 );
 
 /** A note body with one marked word for each relationship id */
@@ -402,6 +383,31 @@ describe('a note save reports its marks', () => {
       expect(await errorCode(response)).toBe('validation_failed');
    });
 
+   it('answers 400 for a mark with no id, and changes nothing', async () => {
+      signInAs(owner);
+      const note = await createNoteWith();
+
+      const response = await save(note, {
+         type: 'doc',
+         content: [
+            {
+               type: 'paragraph',
+               content: [
+                  {
+                     type: 'text',
+                     text: 'linked',
+                     marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP }],
+                  },
+               ],
+            },
+         ],
+      });
+
+      expect(response.status).toBe(400);
+      expect(await errorCode(response)).toBe('validation_failed');
+      expect(await storedBody(note.id)).toEqual(markedBody());
+   });
+
    it("refuses a source mark on its own list's member (D290)", async () => {
       signInAs(owner);
       const source = await createNoteWith();
```

### `packages/features/_sandbox/notes/tests/integration/notes.test.ts`

Change these lines. From #118.

```diff
@@ -3,17 +3,13 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import type { LinkableTypes } from '@sidekick/synergy/server';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
 import { ENTITY_TYPE, FEATURE_KEY } from '../../src';
 import { noteSchema } from '../../src/contracts';
-import {
-   createCreateNoteHandler,
-   createSaveNoteHandler,
-} from '../../src/server';
-import { signInAs } from '../helpers';
+import { createNoteEndpoint, saveNoteEndpoint } from '../../src/server';
+import { signInAs, withSynergyContext } from '../helpers';
 
 // Proves the notes routes end to end: the real guard, handlers, Synergy and
 // database, with only the Supabase session faked (see signInAs). Runs inside
@@ -29,17 +25,12 @@ const owner = randomUUID();
 const otherEntitled = randomUUID();
 const notEntitled = randomUUID();
 
-const NO_LINKABLE_TYPES: LinkableTypes = new Map();
-
-// The same guard options as apps/app's route files. No test here creates a link,
-// so no type is linkable.
-const POST = withApiGuard(createCreateNoteHandler(NO_LINKABLE_TYPES), {
+// The same guard options as apps/app's route files. No test here creates a link.
+const POST = withApiGuard(withSynergyContext(createNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT = withApiGuard(createSaveNoteHandler(NO_LINKABLE_TYPES), {
+const PUT = withApiGuard(withSynergyContext(saveNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 
 const NOTE_BODY = { type: 'doc', content: [{ type: 'paragraph' }] };
```

### `packages/features/_sandbox/notes/tests/integration/save-conflict.test.ts`

Change these lines. From #118, #120, #122.

```diff
@@ -3,17 +3,14 @@ import { randomUUID } from 'node:crypto';
 import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
 
 import { withApiGuard } from '@sidekick/core/api';
-import { withRLS } from '@sidekick/core/db';
 import {
    saveConflictBodySchema,
    TIPTAP_MARK_TYPE_FOR_ANCHOR,
    TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
 } from '@sidekick/synergy/contracts';
 import {
-   buildLinkableTypeKey,
-   createCreateRelationshipHandler,
-   registerEntity,
-   type LinkableTypes,
+   createRelationshipEndpoint,
+   createSynergyContextWrapper,
 } from '@sidekick/synergy/server';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
@@ -21,12 +18,12 @@ import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 import { FEATURE_KEY } from '../../src';
 import { noteSchema } from '../../src/contracts';
 import {
-   createCreateNoteHandler,
-   createSaveNoteHandler,
-   deleteNoteHandler,
+   createNoteEndpoint,
+   deleteNoteEndpoint,
    LINKABLE_TYPES,
+   saveNoteEndpoint,
 } from '../../src/server';
-import { signInAs } from '../helpers';
+import { createForeignEntity, signInAs } from '../helpers';
 
 // A save names the links it can't create, because the entity at their other end
 // is deleted or locked (D320). Every call goes through the real guard, handlers
@@ -41,39 +38,30 @@ const testAdminDb = createTestAdminDb();
 const owner = randomUUID();
 const stranger = randomUUID();
 
-// The registry's map as the app builds it, with a second module that the owner
-// does not have
+// The registry's wrapper as the app builds it, with a second module that the
+// owner does not have
 const TASKS_FEATURE_KEY = 'sandbox-tasks';
-const LINKABLE: LinkableTypes = new Map(
-   [
-      ...LINKABLE_TYPES,
-      {
-         provider: TASKS_FEATURE_KEY,
-         type: 'task',
-         entitlement: TASKS_FEATURE_KEY,
-      },
-   ].map((linkable) => [
-      buildLinkableTypeKey(linkable.provider, linkable.type),
-      linkable,
-   ]),
-);
+const withContextAndTasks = createSynergyContextWrapper([
+   ...LINKABLE_TYPES,
+   {
+      provider: TASKS_FEATURE_KEY,
+      type: 'task',
+      entitlement: TASKS_FEATURE_KEY,
+   },
+]);
 
 // The same guard options as apps/app's route files
-const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
+const POST_NOTE = withApiGuard(withContextAndTasks(createNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
+const PUT_NOTE = withApiGuard(withContextAndTasks(saveNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 const POST_RELATIONSHIP = withApiGuard(
-   createCreateRelationshipHandler(LINKABLE),
-   { lockUser: true },
+   withContextAndTasks(createRelationshipEndpoint),
 );
-const DELETE_NOTE = withApiGuard(deleteNoteHandler, {
+const DELETE_NOTE = withApiGuard(withContextAndTasks(deleteNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 
 /** Text under the anchor of one or more links */
@@ -267,15 +255,12 @@ describe('a save that declares links it cannot create', () => {
       const source = await createNote();
       await deleteNote(source);
       const task = randomUUID();
-      await withRLS(owner, (tx) =>
-         registerEntity(tx, {
-            id: task,
-            provider: TASKS_FEATURE_KEY,
-            type: 'task',
-            displayName: 'A task',
-            actor: { kind: 'human', id: owner },
-         }),
-      );
+      await createForeignEntity(owner, {
+         id: task,
+         provider: TASKS_FEATURE_KEY,
+         type: 'task',
+         displayName: 'A task',
+      });
       const [toTask, fromSource] = [randomUUID(), randomUUID()];
 
       const response = await save(
```

### `packages/features/_sandbox/notes/tests/integration/untyped-association.test.ts`

Change these lines. From #118.

```diff
@@ -10,23 +10,17 @@ import {
    TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
 } from '@sidekick/synergy/contracts';
 import {
-   buildLinkableTypeKey,
-   createListRelationshipsHandler,
-   createReadEntityHandler,
-   createUpdateRelationshipHandler,
-   type LinkableTypes,
+   listRelationshipsEndpoint,
+   readEntityEndpoint,
+   updateRelationshipEndpoint,
 } from '@sidekick/synergy/server';
 import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
 import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 
 import { FEATURE_KEY } from '../../src';
 import { noteSchema } from '../../src/contracts';
-import {
-   createCreateNoteHandler,
-   createSaveNoteHandler,
-   LINKABLE_TYPES,
-} from '../../src/server';
-import { signInAs } from '../helpers';
+import { createNoteEndpoint, saveNoteEndpoint } from '../../src/server';
+import { signInAs, withSynergyContext } from '../helpers';
 
 // A link without a type is an association (D325): "@Fix sink" names the task,
 // it does not depend on it. Every call goes through the real guard, handlers
@@ -40,31 +34,19 @@ const testAdminDb = createTestAdminDb();
 
 const owner = randomUUID();
 
-// What the features registry builds for the app, from this package's own
-// types: the notes package may not import the registry
-const LINKABLE: LinkableTypes = new Map(
-   LINKABLE_TYPES.map((linkable) => [
-      buildLinkableTypeKey(linkable.provider, linkable.type),
-      linkable,
-   ]),
-);
-
 // The same guard options as apps/app's route files
-const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
+const POST_NOTE = withApiGuard(withSynergyContext(createNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
+const PUT_NOTE = withApiGuard(withSynergyContext(saveNoteEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 const LIST_RELATIONSHIPS = withApiGuard(
-   createListRelationshipsHandler(LINKABLE),
+   withSynergyContext(listRelationshipsEndpoint),
 );
-const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
+const READ_ENTITY = withApiGuard(withSynergyContext(readEntityEndpoint));
 const PATCH_RELATIONSHIP = withApiGuard(
-   createUpdateRelationshipHandler(LINKABLE),
-   { lockUser: true },
+   withSynergyContext(updateRelationshipEndpoint),
 );
 
 /** Text under the anchor of one or more links */
```

### `packages/features/_sandbox/tasks/tests/helpers.ts`

Replace the whole file. From #118.

```ts
import { vi } from 'vitest';

import { createServerClient } from '@sidekick/core/supabase/server';
import { createSynergyContextWrapper } from '@sidekick/synergy/server';

import { LINKABLE_TYPES } from '../src/server';

/**
 * The registry's `withSynergyContext`, for this package's own linkable types:
 * a feature package may not import the registry, which sits above it.
 */
export const withSynergyContext = createSynergyContextWrapper(LINKABLE_TYPES);

/**
 * Makes the next requests arrive signed in as this user. The test file must
 * mock `@sidekick/core/supabase/server` first, so the guard's real
 * resolveApiCaller reads this stand-in session instead of Supabase Auth.
 */
export function signInAs(userId: string): void {
   const session = {
      auth: {
         getUser: async () => ({ data: { user: { id: userId } }, error: null }),
      },
   };

   // The one cast in our tests: a stand-in for Supabase's client, which has
   // hundreds of members; resolveApiCaller only ever calls auth.getUser().
   vi.mocked(createServerClient).mockResolvedValue(
      session as unknown as Awaited<ReturnType<typeof createServerClient>>,
   );
}
```

### `packages/features/_sandbox/tasks/tests/integration/tasks.test.ts`

Change these lines. From #118.

```diff
@@ -9,11 +9,11 @@ import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';
 import { ENTITY_TYPE, FEATURE_KEY } from '../../src';
 import { taskSchema } from '../../src/contracts';
 import {
-   createTaskHandler,
-   deleteTaskHandler,
-   saveTaskHandler,
+   createTaskEndpoint,
+   deleteTaskEndpoint,
+   saveTaskEndpoint,
 } from '../../src/server';
-import { signInAs } from '../helpers';
+import { signInAs, withSynergyContext } from '../helpers';
 
 // Proves the tasks routes end to end: the real guard, handlers, Synergy and
 // database, with only the Supabase session faked (see signInAs). Runs inside
@@ -30,18 +30,15 @@ const otherEntitled = randomUUID();
 const notEntitled = randomUUID();
 
 // The same guard options as apps/app's route files
-const POST = withApiGuard(createTaskHandler, {
+const POST = withApiGuard(withSynergyContext(createTaskEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
-const PUT = withApiGuard(saveTaskHandler, {
+const PUT = withApiGuard(withSynergyContext(saveTaskEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 
-const DELETE = withApiGuard(deleteTaskHandler, {
+const DELETE = withApiGuard(withSynergyContext(deleteTaskEndpoint), {
    feature: FEATURE_KEY,
-   lockUser: true,
 });
 
 function remove(id: string) {
```

## Verify

This is the last part. Run all checks from the repo root:

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: each task passes, and the integration tests count **core 53, synergy 262 (and 1 skipped), sandbox-notes 82, sandbox-tasks 14**.

Then migrate your dev database, because core has a new migration:

```bash
pnpm db:migrate
```

Compare your code with the code of this repo:

```bash
git fetch https://github.com/mehtapratik/sidekick.git 9b69404022e718c02d467ebca177c92fe326cf17
git add -A && git diff --cached --stat FETCH_HEAD -- . ':!content'
```

Expected: only `meta/0011_snapshot.json` and `meta/_journal.json`, with the random id and the time of your migration.
