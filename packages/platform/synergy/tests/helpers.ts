import { vi } from 'vitest';

import { withRLS, type RlsTx } from '@sidekick/core/db';
import { createServerClient } from '@sidekick/core/supabase/server';

import type { SynergyContext } from '../src/commons/context';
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
 * The context an entity endpoint gets, for a test that calls a function below
 * the endpoints: the user is the actor, and both sandbox features are on
 * unless the test names others.
 */
export function createTestContext(
   tx: RlsTx,
   userId: string,
   enabledFeatures: ReadonlyArray<string> = [NOTES, TASKS],
): SynergyContext {
   return {
      tx,
      userId,
      actor: { kind: 'human', id: userId },
      linkableTypes: LINKABLE_TYPES,
      enabledFeatures,
   };
}

/** Runs work in a transaction of this user, with the context an entity endpoint gets */
export function withTestContext<T>(
   userId: string,
   work: (context: SynergyContext) => Promise<T>,
   enabledFeatures?: ReadonlyArray<string>,
): Promise<T> {
   return withRLS(userId, (tx) =>
      work(createTestContext(tx, userId, enabledFeatures)),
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
