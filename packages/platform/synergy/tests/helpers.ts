import { vi } from 'vitest';

import { createServerClient } from '@sidekick/core/supabase/server';

import { createSynergyContextWrapper } from '../src/commons/entity-endpoint';
import {
   buildLinkableTypes,
   type LinkableTypes,
   type LinkableTypeServer,
} from '../src/commons/linkable-type';

/** The provider and feature key of the sandbox notes */
export const NOTES = 'sandbox-notes';
/** The provider and feature key of the sandbox tasks */
export const TASKS = 'sandbox-tasks';

/**
 * What the features registry collects for the app. Synergy's tests can't
 * import the registry, which sits above Synergy, so this is its one copy.
 */
export const LINKABLE_TYPE_REGISTRATIONS: ReadonlyArray<LinkableTypeServer> = [
   { provider: NOTES, type: 'note', entitlement: NOTES },
   { provider: TASKS, type: 'task', entitlement: TASKS },
];

/** The map Synergy reads, for a test that calls a function below the endpoints */
export const LINKABLE_TYPES: LinkableTypes = buildLinkableTypes(
   LINKABLE_TYPE_REGISTRATIONS,
);

/** The registry's `withSynergyContext`, for the two sandbox types */
export const withSynergyContext = createSynergyContextWrapper(
   LINKABLE_TYPE_REGISTRATIONS,
);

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
