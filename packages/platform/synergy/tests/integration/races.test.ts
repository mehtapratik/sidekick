import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { getEntity } from '../../src/entities/repository/entities';
import { deleteEntity } from '../../src/entity/delete-entity';
import { registerEntity } from '../../src/entity/register-entity';
import { saveEntityContent } from '../../src/entity/save-entity-content';
import { createRelationship } from '../../src/relationship/commons/create-solo-relationship';
import { saveEntityRefs } from '../../src/relationship/save-entity-refs/save-entity-refs';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/shared/linkable-type';
import type { Actor } from '../../src/shared/repository/actor';
import { SynergyError } from '../../src/shared/repository/errors';
import { holdTransaction, runRace, type RaceOutcome } from '../race';

// Races need two transactions open at the same time, so these tests call the
// repository inside withRLS directly. A request through the guard holds its
// transaction from start to finish and gives a test no way to pause it.
// See tests/race.ts for how an order is forced.

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';
const ENABLED_FEATURES = [NOTES, TASKS];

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
const actor: Actor = { kind: 'human', id: owner };

async function newEntity(provider: string, type: string): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor,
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
      run: (tx: Parameters<typeof createRelationship>[0]) =>
         createRelationship(tx, {
            id,
            fromId,
            toId,
            type,
            holder: 'attached',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: ENABLED_FEATURES,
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
      return withRLS(owner, async (tx) => {
         await saveEntityContent(tx, {
            id: noteId,
            baselineContentSeq,
            bump: 'revision',
            displayName: 'A note',
            actor,
         });
         await saveEntityRefs(tx, {
            entityId: noteId,
            refs: {
               mentions: [],
               anchors: [
                  { relationshipId: link.id, anchoredText: 'a passage' },
               ],
            },
            isNewVersion: false,
            newMentionedRelationships: [],
            newAnchoredRelationships: [
               {
                  role: 'solo',
                  id: link.id,
                  fromId: link.fromId,
                  type: 'cites',
               },
            ],
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: ENABLED_FEATURES,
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
         (tx) =>
            saveEntityContent(tx, {
               id: note,
               baselineContentSeq: baseline,
               bump: 'revision',
               displayName: 'B saved',
               actor,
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
      await withRLS(owner, (tx) =>
         saveEntityContent(tx, {
            id: noteId,
            baselineContentSeq,
            bump: 'revision',
            displayName: 'B saved',
            actor,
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
         (tx) =>
            deleteEntity(tx, {
               id: task,
               provider: TASKS,
               type: 'task',
               actor,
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

      const { a, b } = await runRace(testAdminDb, owner, reference.run, (tx) =>
         deleteEntity(tx, { id: task, provider: TASKS, type: 'task', actor }),
      );

      expect(a.committed).toBe(true);
      expect(failedWith(b)).toBe('delete_blocked');
      expect(await countLinks(note, task)).toBe(1);
   });

   it('never lets both commit', async () => {
      const task = await newEntity(TASKS, 'task');
      const note = await newEntity(NOTES, 'note');
      const reference = cite(note, task);

      const deleting = holdTransaction(owner, (tx) =>
         deleteEntity(tx, { id: task, provider: TASKS, type: 'task', actor }),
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
