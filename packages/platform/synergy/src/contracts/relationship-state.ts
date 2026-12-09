/**
 * What a relationship's target looks like to the caller, decided on the server before
 * any resolver runs: `live` (shown in full), `unknown` (no provider
 * registered the target's type; shown like locked), `locked` (the caller
 * lacks the type's entitlement) or `deleted`.
 */
export const RELATIONSHIP_STATES = [
   'live',
   'unknown',
   'locked',
   'deleted',
] as const;

/** A relationship's state. One of `RELATIONSHIP_STATES` values. */
export type RelationshipState = (typeof RELATIONSHIP_STATES)[number];
