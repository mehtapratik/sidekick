import 'server-only';

import { LINKABLE_TYPES as SANDBOX_NOTES } from '@sidekick/sandbox-notes/server';
import { LINKABLE_TYPES as SANDBOX_TASKS } from '@sidekick/sandbox-tasks/server';
import {
   createSynergyContextWrapper,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

/** Every package's linkable types: the registry is the only place that knows them all (D200) */
export const LINKABLE_TYPE_REGISTRATIONS: ReadonlyArray<LinkableTypeServer> = [
   ...SANDBOX_NOTES,
   ...SANDBOX_TASKS,
];

/**
 * Gives an entity endpoint (defineEntityEndpoint) its context, for every
 * linkable type in the system. Every route of an entity endpoint uses it:
 * `withApiGuard(withSynergyContext(renameTagEndpoint))`. It throws when the app
 * loads if two packages register the same provider and type.
 */
export const withSynergyContext = createSynergyContextWrapper(
   LINKABLE_TYPE_REGISTRATIONS,
);
