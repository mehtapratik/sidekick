import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';
import {
   afterAll,
   beforeAll,
   beforeEach,
   describe,
   expect,
   it,
   vi,
} from 'vitest';

import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import {
   createMockHttpRequest,
   NO_ROUTE_CONTEXT,
} from '@sidekick/test-utils/http';

import { ApiError } from '../../src/api/api-error';
import { resolveApiCaller } from '../../src/api/auth';
import { defineEndpoint } from '../../src/api/endpoint';
import { withApiGuard } from '../../src/api/guard';
import { requireRow } from '../../src/db/rows';
import { profiles } from '../../src/db/schema/profiles';

// Proves the guard end to end on a database built from our migrations. Only the caller
// is mocked (there is no Supabase Auth here); withRLS, the RLS policies, entitlements,
// commit and rollback all run for real. Runs inside pnpm test:integration.
vi.mock('../../src/api/auth', () => ({ resolveApiCaller: vi.fn() }));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const entitledUserId = randomUUID();
const otherUserId = randomUUID();

function mockSignedInAs(userId: string) {
   vi.mocked(resolveApiCaller).mockResolvedValue({ kind: 'session', userId });
}

function createWriteRequest(): Request {
   return new Request('http://localhost/api/test', { method: 'POST' });
}

// Reads as postgres, which bypasses RLS, so the check doesn't depend on the code under test
async function getProfileEmail(userId: string) {
   const row = requireRow(
      await testAdminDb`SELECT email FROM profiles WHERE id = ${userId}`,
   );
   return row.email;
}

beforeAll(async () => {
   // The 0005 trigger creates each user's profile
   await testAuthDb`INSERT INTO auth.users ${testAuthDb(
      [
         { id: entitledUserId, email: 'entitled@example.com' },
         { id: otherUserId, email: 'other@example.com' },
      ],
      'id',
      'email',
   )}`;

   await testAdminDb`INSERT INTO user_feature_entitlements (user_id, feature_key)
    VALUES (${entitledUserId}, 'core-drive')`;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

beforeEach(() => {
   vi.resetAllMocks();
});

describe('withApiGuard on a real database', () => {
   it('lets an entitled user reach a feature route', async () => {
      mockSignedInAs(entitledUserId);
      const guarded = withApiGuard(
         defineEndpoint({ handle: async () => ({ ok: true }) }),
         { feature: 'core-drive' },
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(200);
   });

   it('responds 403 to a user who is not entitled to the feature', async () => {
      mockSignedInAs(otherUserId);
      const mockHandler = vi.fn(async () => ({ ok: true }));
      const guarded = withApiGuard(defineEndpoint({ handle: mockHandler }), {
         feature: 'core-drive',
      });

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
         error: 'Feature disabled',
         code: 'FEATURE_DISABLED',
      });
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('gives the endpoint a transaction that sees only the caller’s profile', async () => {
      mockSignedInAs(entitledUserId);
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx } }) =>
               tx.select({ id: profiles.id }).from(profiles),
         }),
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(await response.json()).toEqual([{ id: entitledUserId }]);
   });

   it('answers a GET from one moment of the database, whatever commits meanwhile', async () => {
      mockSignedInAs(entitledUserId);
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx } }) => {
               const [before] = await tx.select().from(profiles);
               await testAdminDb`UPDATE profiles SET email = 'meanwhile@example.com' WHERE id = ${entitledUserId}`;
               const [after] = await tx.select().from(profiles);
               return [before?.email, after?.email];
            },
         }),
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      await testAdminDb`UPDATE profiles SET email = 'entitled@example.com' WHERE id = ${entitledUserId}`;
      expect(await response.json()).toEqual([
         'entitled@example.com',
         'entitled@example.com',
      ]);
   });

   it('refuses a write in a GET and changes nothing', async () => {
      mockSignedInAs(entitledUserId);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx, caller } }) => {
               await tx
                  .update(profiles)
                  .set({ email: 'changed@example.com' })
                  .where(eq(profiles.id, caller.userId));
               return { ok: true };
            },
         }),
      );

      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(500);
      expect(await getProfileEmail(entitledUserId)).toBe(
         'entitled@example.com',
      );
   });

   it('rolls back the endpoint’s write when it throws', async () => {
      mockSignedInAs(entitledUserId);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx, caller } }) => {
               await tx
                  .update(profiles)
                  .set({ email: 'changed@example.com' })
                  .where(eq(profiles.id, caller.userId));
               throw new Error('failed after the write');
            },
         }),
      );

      const response = await guarded(createWriteRequest(), NO_ROUTE_CONTEXT);
      expect(response.status).toBe(500);
      expect(await getProfileEmail(entitledUserId)).toBe(
         'entitled@example.com',
      );
   });

   it('rolls back the endpoint’s write when it throws an ApiError (D268)', async () => {
      mockSignedInAs(otherUserId);
      const guarded = withApiGuard(
         defineEndpoint({
            handle: async ({ context: { tx, caller } }) => {
               await tx
                  .update(profiles)
                  .set({ email: 'changed@example.com' })
                  .where(eq(profiles.id, caller.userId));
               throw new ApiError('stale_content', 409);
            },
         }),
      );

      const response = await guarded(createWriteRequest(), NO_ROUTE_CONTEXT);
      // The error's status and body reach the client...
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'stale_content' });
      // ...and its write is gone
      expect(await getProfileEmail(otherUserId)).toBe('other@example.com');
   });

   it.each([
      ['GET', 0],
      ['HEAD', 0],
      ['POST', 1],
      ['PUT', 1],
      ['PATCH', 1],
      ['DELETE', 1],
   ])(
      'for a %s, holds %i user lock when the endpoint runs',
      async (method, expected) => {
         mockSignedInAs(entitledUserId);
         let held: number | undefined;
         const guarded = withApiGuard(
            defineEndpoint({
               handle: async ({ context: { tx } }) => {
                  const row = requireRow(
                     await tx.execute<{ held: number }>(
                        sql`select count(*)::int as held from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`,
                     ),
                  );
                  held = row.held;
               },
            }),
         );

         const response = await guarded(
            new Request('http://localhost/api/test', { method }),
            NO_ROUTE_CONTEXT,
         );
         expect(response.status).toBe(200);
         expect(held).toBe(expected);
      },
   );
});
