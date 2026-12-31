import { withRLS } from '@sidekick/core/db';
import type { createTestAdminDb } from '@sidekick/test-utils/db';

import type { SynergyContext } from '../src/commons/context';
import { createTestContext } from './helpers';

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
 * `release()`, with the context an entity endpoint gets. A test uses two of them to force an order that sequential
 * calls never produce: A does its work and holds its locks, B starts while A is
 * still open, and only then A commits.
 */
export function holdTransaction<T>(
   userId: string,
   work: (context: SynergyContext) => Promise<T>,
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
         return await work(createTestContext(tx, userId));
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
   first: (context: SynergyContext) => Promise<A>,
   second: (context: SynergyContext) => Promise<B>,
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
