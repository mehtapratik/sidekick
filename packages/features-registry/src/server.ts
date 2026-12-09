import 'server-only';

import { LINKABLE_TYPES as SANDBOX_NOTES } from '@sidekick/sandbox-notes/server';
import { LINKABLE_TYPES as SANDBOX_TASKS } from '@sidekick/sandbox-tasks/server';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
   type LinkableTypeServer,
} from '@sidekick/synergy/server';

/**
 * Collects registrations into the map Synergy receives (D200). Throws on two
 * registrations for the same provider and type: the second would silently
 * replace the first.
 * @param registrations Every package's linkable types
 */
export function buildLinkableTypes(
   registrations: ReadonlyArray<LinkableTypeServer>,
): LinkableTypes {
   const map = new Map<string, LinkableTypeServer>();

   for (const reg of registrations) {
      const key = buildLinkableTypeKey(reg.provider, reg.type);
      if (map.has(key)) {
         throw new Error(`Duplicate linkable type: ${key}`);
      }
      map.set(key, reg);
   }

   return map;
}

/** Every linkable type in the system, for Synergy's handlers */
export const LINKABLE_TYPES: LinkableTypes = buildLinkableTypes([
   ...SANDBOX_NOTES,
   ...SANDBOX_TASKS,
]);
