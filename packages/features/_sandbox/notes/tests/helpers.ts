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
