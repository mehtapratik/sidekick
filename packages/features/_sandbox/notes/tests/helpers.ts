import { vi } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createServerClient } from '@sidekick/core/supabase/server';
import {
   buildLinkableTypes,
   createSynergyContextWrapper,
   type SynergyContext,
} from '@sidekick/synergy/server';

import { FEATURE_KEY } from '../src';
import { LINKABLE_TYPES } from '../src/server';

/**
 * The registry's `withSynergyContext`, for this package's own linkable types:
 * a feature package may not import the registry, which sits above it.
 */
export const withSynergyContext = createSynergyContextWrapper(LINKABLE_TYPES);

/** Runs work in a transaction of this user, with the context a notes endpoint gets */
export function withTestContext<T>(
   userId: string,
   work: (context: SynergyContext) => Promise<T>,
): Promise<T> {
   return withRLS(userId, (tx) =>
      work({
         tx,
         userId,
         actor: { kind: 'human', id: userId },
         linkableTypes: buildLinkableTypes(LINKABLE_TYPES),
         enabledFeatures: [FEATURE_KEY],
      }),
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
