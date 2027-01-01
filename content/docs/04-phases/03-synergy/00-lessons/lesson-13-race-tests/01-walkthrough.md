---
publish: true
id: build.phase-3.lesson-13
title: "Synergy Lesson 13 Walkthrough: Race Tests"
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
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief]]"
---

# Synergy Lesson 13 Walkthrough — Race Tests

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|lesson 13]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Before this lesson, each test ran one request after another, so no test could show that the user lock matters. After it, seven tests run two transactions at the same time, in an order that the test chooses, and one more test measures the cycle check on large graphs.

You build three test files. No file in `src/` changes.

It implements the overview's Testing section ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]) and the measurement that [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]] asks for. It shipped as [sidekick#112](https://github.com/mehtapratik/sidekick/pull/112).

An agent wrote this lesson, and Pratik did not type it. This page was added later (2027-01-01), so that the lesson can be repeated like the others. The prompt was:

> Meanwhile you can also start working on lesson 13 as well. I will not be working on that lesson. You can ahead and write race tests, and raise PR.

Run every command from the Sidekick repo root (`~/Projects/sidekick`).

> **Post note (2027-01-01):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|Lesson 14]] brings your code to the layout of today, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now.

## Before you start

The branch comes from `main` after [sidekick#111](https://github.com/mehtapratik/sidekick/pull/111), the close-out of lesson 12.

```bash
git switch main && git pull && pnpm install && git switch -c test/synergy/race-tests
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: **core 45, synergy 252, sandbox-notes 81, sandbox-tasks 14**.

---

# Step 1 — The harness

> **What and why:** a sequential test cannot find a race, because request B starts only after request A has committed. The harness holds A open. A does its work and keeps its locks, B starts, and only then A commits.
>
> The test must know when B waits. It does not sleep for a guessed time. It reads `pg_locks` from a second connection until B is in the queue for the user's advisory lock. If B takes no lock, its work ends, and the wait ends too. So a missing lock shows as a failed assertion and not as a timeout.

The races call the repository inside `withRLS`, and not the HTTP handlers. The guard owns its transaction, and a test cannot pause it.

File: `packages/platform/synergy/tests/race.ts`. New.

```ts
import { withRLS, type RlsTx } from '@sidekick/core/db';
import type { createTestAdminDb } from '@sidekick/test-utils/db';

type AdminDb = ReturnType<typeof createTestAdminDb>;

/** How a held transaction ended: its work returned a value, or threw an error */
export type RaceOutcome<T> =
   { committed: true; value: T } | { committed: false; error: unknown };

/** A transaction that stays open after its work, until the test lets it end */
export interface HeldTransaction<T> {
   /** Settles when the work has run (or failed), while the transaction may still be open */
   worked: Promise<void>;
   /** Lets the transaction end: it commits when the work returned, and rolls back when it threw */
   release: () => void;
   /** Settles when the transaction has ended; never rejects */
   ended: Promise<RaceOutcome<T>>;
}

/**
 * Starts a transaction for `userId` that runs `work` and then stays open until
 * `release()`. A test uses two of them to force an order that sequential
 * calls never produce: A does its work and holds its locks, B starts while A is
 * still open, and only then A commits.
 */
export function holdTransaction<T>(
   userId: string,
   work: (tx: RlsTx) => Promise<T>,
): HeldTransaction<T> {
   let release = () => {};
   const gate = new Promise<void>((resolve) => {
      release = resolve;
   });
   let markWorked = () => {};
   const worked = new Promise<void>((resolve) => {
      markWorked = resolve;
   });

   const ended = withRLS(userId, async (tx): Promise<T> => {
      try {
         return await work(tx);
      } finally {
         markWorked();
         await gate;
      }
   }).then(
      (value): RaceOutcome<T> => ({ committed: true, value }),
      (error: unknown): RaceOutcome<T> => ({ committed: false, error }),
   );

   return { worked, release, ended };
}

const POLL_MS = 20;
const GIVE_UP_MS = 5000;

/**
 * Waits until a transaction of `userId` is queued for the user's advisory lock
 * (the lock withUserLock takes). Looks at pg_locks from a second connection:
 * an explicit wait, so no test sleeps for a guessed time.
 */
async function waitForQueuedLock(
   adminDb: AdminDb,
   userId: string,
): Promise<void> {
   const deadline = Date.now() + GIVE_UP_MS;
   while (Date.now() < deadline) {
      const [row] = await adminDb<{ queued: number }[]>`
         SELECT count(*)::int AS queued
         FROM pg_locks
         WHERE locktype = 'advisory'
           AND NOT granted
           AND ((classid::bigint << 32) | objid::bigint) = hashtextextended(${userId}, 0)
      `;
      if ((row?.queued ?? 0) > 0) {
         return;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
   }

   throw new Error(`No transaction queued for the lock of user ${userId}`);
}

/**
 * Waits until B can no longer overtake A: B is queued behind the user's lock,
 * or B already ran its work. The second case is a write that takes no lock;
 * the test then goes on and its own assertions show what that cost.
 */
export async function waitUntilBlockedOrDone(
   adminDb: AdminDb,
   userId: string,
   second: HeldTransaction<unknown>,
): Promise<void> {
   await Promise.race([second.worked, waitForQueuedLock(adminDb, userId)]);
}

/**
 * Runs the race: A works and holds its transaction, B starts, then A commits and B
 * is let go. Returns both outcomes.
 */
export async function runRace<A, B>(
   adminDb: AdminDb,
   userId: string,
   first: (tx: RlsTx) => Promise<A>,
   second: (tx: RlsTx) => Promise<B>,
): Promise<{ a: RaceOutcome<A>; b: RaceOutcome<B> }> {
   const a = holdTransaction(userId, first);
   await a.worked;

   const b = holdTransaction(userId, second);
   await waitUntilBlockedOrDone(adminDb, userId, b);

   a.release();
   const outcomeA = await a.ended;
   b.release();

   return { a: outcomeA, b: await b.ended };
}
```

**Verify:**

```bash
pnpm turbo typecheck lint --filter=@sidekick/synergy --force --output-logs=errors-only
```

Expected: no error.

---

# Step 2 — The races

Three races, seven tests:

| Race | What must be true |
| --- | --- |
| A save on an old copy | A answers `stale_content`, and the link that it declares does not exist ([[D301]]) |
| A delete against a new reference | Exactly one commits: `not_found` when the delete is first, `delete_blocked` when the reference is first ([[D325]]) |
| Two references that close a loop | One commits, and the other answers `cycle` ([[D295]]). Two associations commit both |

File: `packages/platform/synergy/tests/integration/races.test.ts`. New.

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import type { Actor } from '../../src/repository/actor';
import {
   getEntity,
   registerEntity,
   saveEntityContent,
} from '../../src/repository/entities';
import { deleteEntity } from '../../src/repository/entity-deletion';
import { saveEntityRefs } from '../../src/repository/entity-refs';
import { SynergyError } from '../../src/repository/errors';
import { createRelationship } from '../../src/repository/relationships';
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
```

**Verify:**

```bash
scripts/test-db/with-test-db.sh pnpm -C packages/platform/synergy exec vitest run tests/integration/races.test.ts --reporter=verbose
```

Expected: 7 tests pass.

---

# Step 3 — Break it

A test that never failed proves little. Take the lock off the delete and watch the race.

File: `packages/platform/synergy/src/repository/entity-deletion.ts`. Change the first and the last line of `deleteEntity`, for this step only:

```diff
-export const deleteEntity = withUserLock(async function deleteEntity(
+export async function deleteEntity(
```

```diff
-});
+}
```

Run the command of step 2 again. Expected: **2 tests fail and 5 pass**. The two are "the reference first: the delete is refused and the entity stays" and "never lets both commit". Both writes committed, so a live reference points at a deleted task.

Put the lock back, and run the command once more. Expected: 7 tests pass.

```bash
git checkout -- packages/platform/synergy/src/repository/entity-deletion.ts
```

---

# Step 4 — Measure the cycle check

> **What and why:** each create of a reference runs a recursive query that looks for a loop. A closure table makes that check fast and makes each write more expensive. So measure first. The test is skipped unless you ask for it, and it asserts nothing, because a time is not a pass or a fail.

File: `packages/platform/synergy/tests/integration/cycle-check-timing.test.ts`. New.

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { wouldCloseCycle } from '../../src/repository/cycle-check';

// Measures the cycle check (wouldCloseCycle) on big synthetic graphs, to decide
// whether a closure table is ever needed (synergy-store-choices). It prints a
// table (through console.warn, the one console method lint allows) and asserts nothing: a timing is not a pass or a fail, and it would be
// flaky in CI. Skipped unless CYCLE_TIMING=1:
//
//    CYCLE_TIMING=1 pnpm test:integration   (from the repo root)
//
// A bigger run: CYCLE_TIMING=1 CYCLE_TIMING_MAX=1000000

const RUNS_PER_SHAPE = 3;
const maxNodes = Number(process.env.CYCLE_TIMING_MAX ?? 100_000);

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

interface Shape {
   name: string;
   /** The number of entities (nodes) and which pairs of them link, in SQL over node numbers 1..n */
   nodes: number;
   edges: string;
}

/** A path through n entities: the walk from its head visits every other entity */
const chain = (nodes: number): Shape => ({
   name: `chain of ${nodes}`,
   nodes,
   edges: `SELECT i AS a, i + 1 AS b FROM generate_series(1, ${nodes - 1}) i`,
});

/** Every entity points to 10 more: the walk from the root visits the whole tree */
const tree = (nodes: number): Shape => ({
   name: `tree of ${nodes}, 10 children each`,
   nodes,
   edges: `SELECT (c - 2) / 10 + 1 AS a, c AS b FROM generate_series(2, ${nodes}) c`,
});

/**
 * Layers of two entities, each linking to both entities of the next layer: a
 * graph with few entities and 2^layers paths. A recursive walk follows every path.
 */
const diamonds = (layers: number): Shape => ({
   name: `${layers} layers of 2, all linked to the next`,
   nodes: layers * 2,
   edges: `
      SELECT l * 2 + x AS a, (l + 1) * 2 + y AS b
      FROM generate_series(0, ${layers - 2}) l, generate_series(1, 2) x, generate_series(1, 2) y
   `,
});

const shapes: Shape[] = [
   ...[1_000, 10_000, 100_000, 1_000_000]
      .filter((nodes) => nodes <= maxNodes)
      .flatMap((nodes) => [chain(nodes), tree(nodes)]),
   ...[8, 12, 16, 20].map(diamonds),
];

const owner = randomUUID();

async function buildGraph(
   shape: Shape,
): Promise<{ head: string; outsider: string }> {
   const [row] = await testAdminDb<{ head: string; outsider: string }[]>`
      WITH nodes AS (
         SELECT i, gen_random_uuid() AS id FROM generate_series(1, ${shape.nodes}) i
      ),
      inserted_entities AS (
         INSERT INTO entity_index (id, user_id, provider, type, display_name, actor_kind)
         SELECT id, ${owner}, 'sandbox-notes', 'note', 'A note', 'system' FROM nodes
         RETURNING id
      ),
      inserted_links AS (
         INSERT INTO relationships
            (id, user_id, from_id, to_id, type, to_version, to_revision, attached, actor_kind)
         SELECT gen_random_uuid(), ${owner}, source.id, target.id, 'cites', 1, 0, true, 'system'
         FROM (${testAdminDb.unsafe(shape.edges)}) AS edge
         JOIN nodes source ON source.i = edge.a
         JOIN nodes target ON target.i = edge.b
         RETURNING id
      ),
      outsider AS (
         INSERT INTO entity_index (id, user_id, provider, type, display_name, actor_kind)
         VALUES (gen_random_uuid(), ${owner}, 'sandbox-notes', 'note', 'Outsider', 'system')
         RETURNING id
      )
      SELECT
         (SELECT id FROM nodes WHERE i = 1) AS head,
         (SELECT id FROM outsider) AS outsider
   `;
   if (!row) {
      throw new Error('The graph was not built');
   }

   return row;
}

/** The median of the runs, in milliseconds */
async function timeCheck(fromId: string, toId: string): Promise<number> {
   const times: number[] = [];
   for (let run = 0; run < RUNS_PER_SHAPE; run++) {
      const start = performance.now();
      await withRLS(owner, (tx) =>
         wouldCloseCycle(tx, { fromId, toId }, 'cites'),
      );
      times.push(performance.now() - start);
   }
   times.sort((a, b) => a - b);

   return times[Math.floor(times.length / 2)] ?? 0;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'cycle-timing-owner@example.com')
   `;
});

afterAll(async () => {
   // No clean-up: a hard delete of entities is refused, and the database is thrown away
   await testAuthDb.end();
   await testAdminDb.end();
});

describe.skipIf(!process.env.CYCLE_TIMING)('cycle check timing', () => {
   it(
      'prints the time of a create on each graph',
      { timeout: 600_000 },
      async () => {
         const results: Array<Record<string, string | number>> = [];

         for (const shape of shapes) {
            const { head, outsider } = await buildGraph(shape);
            // A new link from an unrelated entity to the head: no loop, so the walk
            // runs to the end of everything the head reaches
            try {
               const ms = await timeCheck(outsider, head);
               results.push({
                  'graph': shape.name,
                  'check ms (median of 3)': Math.round(ms),
               });
            } catch (error) {
               // A walk that follows every path can fill the database's temp disk
               results.push({
                  'graph': shape.name,
                  'check ms (median of 3)': `failed: ${error instanceof Error ? error.cause : error}`,
               });
            }
            console.warn(results.at(-1));
         }

         console.warn(results);
      },
   );
});
```

**Run it** (some minutes, because the chain of 100,000 is slow and then fails):

```bash
CYCLE_TIMING=1 scripts/test-db/with-test-db.sh pnpm -C packages/platform/synergy exec vitest run tests/integration/cycle-check-timing.test.ts
```

To run a small version first, put `CYCLE_TIMING_MAX=1000` before the command.

The numbers of the lesson (PostgreSQL 16 on a small cloud machine, the median of three runs):

| Graph | Time of one check |
| --- | --- |
| Tree with 10 children for each entity: 1,000 / 10,000 / 100,000 entities | 100 ms / 27 ms / 317 ms |
| Chain: 1,000 / 10,000 entities deep | 1.2 s / 4.8 s |
| Chain: 100,000 entities deep | fails, because the temp disk is full |
| Diamonds: 8 / 12 / 16 / 20 layers | 2 ms / 15 ms / 266 ms / 5.0 s |

**Result: no closure table for the MVP.** A real graph is wide and shallow, and that costs milliseconds. The reasons and the trigger to look again are in [[03-system-design/functional-design/04-synergy/synergy-store-choices#Cycle check: a recursive query under a per-user lock|Synergy store choices]].

---

# The closing check

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: each task passes, and the integration tests count **core 45, synergy 259 (and 1 skipped), sandbox-notes 81, sandbox-tasks 14**. The skipped test is the measurement.

Next: [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief|lesson 14]].
