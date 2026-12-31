import type { RlsTx } from '@sidekick/core/db';

import type { Actor } from './actor';
import type { LinkableTypes } from './linkable-type';

/** What decides which entities a caller may see and link (decideEntityAvailability) */
export interface EntityAccess {
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Who does the work, in which transaction, and what they may see: what every
 * endpoint made by defineEntityEndpoint gets as its context.
 */
export interface SynergyContext extends EntityAccess {
   /** The caller's RLS transaction */
   tx: RlsTx;
   /** The user who owns the data */
   userId: string;
   /** Who the rows and events of a write name as the writer */
   actor: Actor;
}
