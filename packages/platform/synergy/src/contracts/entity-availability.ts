/**
 * What this caller may see of an entity, decided on the server before any
 * resolver runs: `live` (everything), `unknown` (no provider registered the
 * entity's type; shown like `locked`), `locked` (the caller lacks the type's
 * entitlement) or `deleted`. It belongs to the entity, not to the link that
 * points at it: a live link can point at a deleted entity.
 */
export const ENTITY_AVAILABILITIES = [
   'live',
   'unknown',
   'locked',
   'deleted',
] as const;

/** An entity's availability to the caller. One of `ENTITY_AVAILABILITIES` values. */
export type EntityAvailability = (typeof ENTITY_AVAILABILITIES)[number];
