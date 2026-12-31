/**
 * Synergy's Drizzle tables. drizzle-kit reads this file to generate
 * migrations, so every table must be exported from here.
 */
export * from '../../entities/db/entity-index';
export * from '../../entities/db/version-log';
export * from '../../outbox/db/outbox';
export * from '../../relationships/db/relationship-types';
export * from '../../relationships/db/relationships';
export * from '../../idempotency/db/idempotency-keys';
export * from '../../tag/db-schema/tags';
export * from '../../tag/db-schema/tag-applications';
