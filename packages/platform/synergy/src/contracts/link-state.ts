/**
 * What a link's target looks like to the caller, decided on the server before
 * any resolver runs: `live` (shown in full), `unknown` (no provider
 * registered the target's type; shown like locked), `locked` (the caller
 * lacks the type's entitlement) or `deleted`.
 */
export const LINK_STATES = ['live', 'unknown', 'locked', 'deleted'] as const;

/** A link's state. One of `LINK_STATES` values. */
export type LinkState = (typeof LINK_STATES)[number];
