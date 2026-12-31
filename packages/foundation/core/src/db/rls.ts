import { sql } from 'drizzle-orm';

import { getUnsafeDb } from './unsafe';

type UnsafeDbTx = Parameters<
   Parameters<ReturnType<typeof getUnsafeDb>['transaction']>[0]
>[0];

/** A database transaction scoped to one user, so RLS policies apply to every query in it */
export interface RlsTx extends UnsafeDbTx {}

/** Work to run inside withRLS's transaction */
export type RlsTxHandler<T> = (tx: RlsTx) => Promise<T>;

/**
 * What carries the RLS transaction to the work that needs it (D335). A package
 * extends it with what its work needs, such as Synergy's SynergyContext.
 */
export interface TxContext {
   /** The caller's RLS transaction */
   tx: RlsTx;
}

/** Work that takes its context first, then its own arguments */
export type TxContextWork<
   Context extends TxContext,
   Args extends unknown[],
   Result,
> = (context: Context, ...args: Args) => Promise<Result>;

/** How withRLS opens its transaction */
export interface RlsOptions {
   /**
    * Only read: every query in fn sees the database at one moment
    * (`REPEATABLE READ`), and a write is a database error (`READ ONLY`, D336).
    * A read-only transaction at this level never fails with a serialization
    * error, so it needs no retry. withApiGuard sets it for `GET` and `HEAD`.
    */
   readOnly?: boolean;
   /** Take the user's lock before fn runs. withApiGuard sets it for every method except `GET` and `HEAD`. */
   lockUser?: boolean;
}

/** Takes the current user's lock, and holds it until the transaction ends */
async function lockCurrentUser(tx: RlsTx): Promise<void> {
   // The key is the user withRLS set, so the lock can't name another user.
   // Without withRLS, current_setting raises an error instead of locking nothing.
   await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(current_setting('app.current_user_id'), 0))`,
   );
}

/**
 * Wraps work so it takes the current user's lock before anything else. The lock
 * is held until the transaction ends, so one user's locked work runs one at a
 * time. The work takes its context first (D335).
 */
export function withUserLock<
   Context extends TxContext,
   Args extends unknown[],
   Result,
>(
   work: TxContextWork<Context, Args, Result>,
): TxContextWork<Context, Args, Result> {
   return async function lockedWork(context, ...args) {
      await lockCurrentUser(context.tx);
      return work(context, ...args);
   };
}

/**
 * Opens a transaction as the given user, so RLS filters every query to that
 * user's rows, and runs fn in it. The only public way into user data.
 */
export async function withRLS<T>(
   userId: string,
   fn: RlsTxHandler<T>,
   options: RlsOptions = {},
): Promise<T> {
   return getUnsafeDb().transaction(
      async (tx) => {
         // is_local = true: the user ends with the transaction, so it can't leak
         // to the next request on the pooled connection
         await tx.execute(
            sql`select set_config('app.current_user_id', ${userId}, true)`,
         );
         // Before fn touches a row, so two of the user's requests can't take
         // locks in opposite orders and deadlock
         if (options.lockUser) {
            await lockCurrentUser(tx);
         }
         return fn(tx);
      },
      options.readOnly
         ? { isolationLevel: 'repeatable read', accessMode: 'read only' }
         : undefined,
   );
}
