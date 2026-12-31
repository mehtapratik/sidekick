/**
 * Synergy's Drizzle tables. drizzle-kit reads this file to generate
 * migrations, so every table must be exported from here.
 */
export * from '../../entity/db-schema/entity-index';
export * from '../../version-history/db-schema/version-log';
export * from '../../outbox/db/outbox';
export * from '../../relationship/db-schema/relationship-types';
export * from '../../relationship/db-schema/relationships';
export * from '../../relationship/db-schema/idempotency-keys';
export * from '../../tag/db-schema/tags';
export * from '../../tag/db-schema/tag-applications';
