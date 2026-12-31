import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { wouldCloseCycle } from '../../src/relationships/repository/cycle-check';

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
