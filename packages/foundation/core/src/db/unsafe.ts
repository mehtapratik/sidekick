import 'server-only';

import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import * as profilesSchema from './schema/profiles';
import * as userFeatureEntitlementsSchema from './schema/user-feature-entitlements';

function createUnsafeDb() {
   const url = process.env.DATABASE_URL;

   if (!url) {
      throw new Error('Missing DATABASE_URL environment variable');
   }

   // DATABASE_URL points at Supavisor in transaction mode (port 6543), which does
   // not keep you on one Postgres connection between transactions, so named
   // prepared statements must be off (Supabase requirement).
   // Do NOT set max_pipeline: 0 — postgres.js then never reserves a connection
   // for a transaction, and every transaction (including withRLS) fails with
   // UNSAFE_TRANSACTION. Caught by tests/integration/rls.test.ts.
   const client = postgres(url, { prepare: false });

   return drizzle(client, {
      schema: { ...profilesSchema, ...userFeatureEntitlementsSchema },
   });
}

type UnsafeDb = ReturnType<typeof createUnsafeDb>;

// Created on first use, not when the module loads: `next build` imports every
// route module to read its config, and the build has no DATABASE_URL.
let unsafeDb: UnsafeDb | undefined;

/**
 * UNSAFE: returns the shared Drizzle client, whose queries run without a user context.
 * As app_runtime they fail closed (RLS returns zero rows), but nothing ties them to a caller.
 * Only for building safe wrappers such as withRLS — ESLint enforces this, and
 * the package `exports` map deliberately does not expose this file.
 */
export function getUnsafeDb(): UnsafeDb {
   unsafeDb ??= createUnsafeDb();

   return unsafeDb;
}
