import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/commons/linkable-type';
import { createChangeEntityStatusHandler } from '../../src/entity/change-entity-status';
import { entityReadSchema } from '../../src/entity/commons/contracts/entity';
import { createReadEntityHandler } from '../../src/entity/read-entity';
import { registerEntity } from '../../src/entity/register-entity';
import { saveEntityContent } from '../../src/entity/save-entity-content';
import { relationshipsPageSchema } from '../../src/relationship/commons/contracts/relationship';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { createListRelationshipsHandler } from '../../src/relationship/list-relationships';
import { createMoveRelationshipSnapshotHandler } from '../../src/relationship/move-relationship-snapshot';
import { createUpdateRelationshipHandler } from '../../src/relationship/update-relationship';
import { signInAs } from '../helpers';

// The lesson's rules from a reader's view: a note cites a task, the task
// moves on, and the note's author sees the dots and clears them. Every call
// goes through the real guard, handlers and database; only the Supabase
// session is faked (see signInAs). The route files hold the edge cases.
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, type: 'task', entitlement: TASKS },
   ],
]);

const owner = randomUUID();

// The same guard options as apps/app's route files
const CREATE = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const READ = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
const CHANGE_STATUS = withApiGuard(
   createChangeEntityStatusHandler(LINKABLE_TYPES),
   { lockUser: true },
);
const MOVE_SNAPSHOT = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
   { lockUser: true },
);

async function registerNewEntity(provider: typeof NOTES | typeof TASKS) {
   const id = randomUUID();
   await withRLS(owner, (tx) => {
      return registerEntity(tx, {
         id,
         provider,
         type: provider === NOTES ? 'note' : 'task',
         displayName: 'an entity',
         actor: { kind: 'human', id: owner },
      });
   });
   return id;
}

async function relate(fromId: string, toId: string, type: string) {
   const id = randomUUID();
   const response = await CREATE(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, fromId, toId, type }),
      }),
      NO_ROUTE_CONTEXT,
   );

   expect(response.status).toBe(201);
   return id;
}

// The first save of a fresh entity (its content_seq is still 0)
async function saveFirstTime(id: string, bump: 'version' | 'revision') {
   await withRLS(owner, (tx) =>
      saveEntityContent(tx, {
         id,
         baselineContentSeq: 0,
         bump,
         displayName: 'saved',
         actor: { kind: 'human', id: owner },
      }),
   );
}

async function setStatus(id: string, status: 'active' | 'deprecated') {
   const response = await CHANGE_STATUS(
      new Request(`http://localhost/api/synergy/entities/${id}/status`, {
         method: 'PATCH',
         body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

async function retype(id: string, type: string) {
   const response = await UPDATE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify({ type }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

// "Still holds": the author confirms the counters they looked at
async function confirmSnapshot(
   id: string,
   toVersion: number,
   toRevision: number,
) {
   const response = await MOVE_SNAPSHOT(
      new Request(`http://localhost/api/synergy/relationships/${id}/snapshot`, {
         method: 'PATCH',
         body: JSON.stringify({ toVersion, toRevision }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

/** What the author sees on the note: the title dot and each link's dot */
async function viewNote(noteId: string) {
   const readResponse = await READ(
      new Request(`http://localhost/api/synergy/entities/${noteId}`),
      {
         params: Promise.resolve({ id: noteId }),
      },
   );

   const listResponse = await LIST(
      new Request(
         `http://localhost/api/synergy/entities/${noteId}/relationships?direction=out`,
      ),
      {
         params: Promise.resolve({ id: noteId }),
      },
   );

   expect(readResponse.status).toBe(200);
   expect(listResponse.status).toBe(200);

   const { rollUp } = entityReadSchema.parse(await readResponse.json());
   const { relationships: links } = relationshipsPageSchema.parse(
      await listResponse.json(),
   );

   return {
      rollUp,
      links,
   };
}

/** A note and a task it relates to with this type, nothing saved yet */
async function relateNewNoteToNewTask(type: string) {
   const noteId = await registerNewEntity(NOTES);
   const taskId = await registerNewEntity(TASKS);
   const relationshipId = await relate(noteId, taskId, type);
   return { noteId, taskId, relationshipId };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'staleness-owner@example.com')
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

describe('staleness: a note cites a task that moves on', () => {
   it('shows an urgent dot after a version save with a change note', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');
      expect(await viewNote(noteId)).toMatchObject({
         rollUp: { relationshipIds: [] },
         links: [{ id: relationshipId }],
      });
      await saveFirstTime(taskId, 'version');
      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, mark: 'changed', attention: 'urgent' },
      ]);
      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });
   it('shows a standard dot after a revision save', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');

      await saveFirstTime(taskId, 'revision');

      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, mark: 'edited', attention: 'standard' },
      ]);
      expect(rollUp).toEqual({
         attention: 'standard',
         relationshipIds: [relationshipId],
      });
   });

   it('shows an urgent dot, with no mark, once the task is deprecated', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');

      await setStatus(taskId, 'deprecated');

      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, attention: 'urgent' },
      ]);
      expect(links[0]?.mark).toBeUndefined();
      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });

   // Nothing sets `superseded` before lesson 8, so the test sets it as the
   // database owner would
   it('shows an urgent dot once the task is superseded', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');

      await testAdminDb`UPDATE entity_index SET status = 'superseded' WHERE id = ${taskId}`;

      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, attention: 'urgent' },
      ]);
      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });
   it('clears the dots when the author confirms what they saw', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');
      await saveFirstTime(taskId, 'version');
      expect((await viewNote(noteId)).rollUp.attention).toBe('urgent');

      // The task is at version 2, revision 0 now
      await confirmSnapshot(relationshipId, 2, 0);

      const { rollUp, links } = await viewNote(noteId);
      expect(links[0]?.mark).toBeUndefined();
      expect(links[0]?.attention).toBeUndefined();
      expect(rollUp).toEqual({ relationshipIds: [] });
   });
   describe('staleness: associations and exceptions', () => {
      it('never marks an association, `violates` included', async () => {
         signInAs(owner);
         const { noteId, taskId } = await relateNewNoteToNewTask('related-to');
         await relate(noteId, taskId, 'violates');

         await saveFirstTime(taskId, 'version');
         await setStatus(taskId, 'deprecated');

         const { rollUp, links } = await viewNote(noteId);
         expect(links).toHaveLength(2);
         for (const link of links) {
            expect(link.mark).toBeUndefined();
            expect(link.attention).toBeUndefined();
         }
         expect(rollUp).toEqual({ relationshipIds: [] });
      });

      it('shows an urgent dot on an `exception-to` link when its rule gets a new version', async () => {
         signInAs(owner);
         const { noteId, taskId, relationshipId } =
            await relateNewNoteToNewTask('exception-to');

         await saveFirstTime(taskId, 'version');

         const { rollUp, links } = await viewNote(noteId);
         expect(links).toMatchObject([
            { id: relationshipId, mark: 'changed', attention: 'urgent' },
         ]);
         expect(rollUp).toEqual({
            attention: 'urgent',
            relationshipIds: [relationshipId],
         });
      });

      it('starts a retyped `violates` link fresh: no dot right after it becomes an `exception-to`', async () => {
         signInAs(owner);
         const { noteId, taskId, relationshipId } =
            await relateNewNoteToNewTask('violates');
         // The rule moves while the link is still an association
         await saveFirstTime(taskId, 'version');
         expect((await viewNote(noteId)).rollUp).toEqual({
            relationshipIds: [],
         });

         await retype(relationshipId, 'exception-to');

         const { rollUp, links } = await viewNote(noteId);
         expect(links[0]?.mark).toBeUndefined();
         expect(links[0]?.attention).toBeUndefined();
         expect(rollUp).toEqual({ relationshipIds: [] });
      });
   });
});
