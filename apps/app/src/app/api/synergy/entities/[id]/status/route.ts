import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createChangeEntityStatusHandler } from '@sidekick/synergy/server';

/** Deprecates an entity or makes it active again
 * (see createChangeEntityStatusHandler) */
export const PATCH = withApiGuard(
   createChangeEntityStatusHandler(LINKABLE_TYPES),
   { lockUser: true },
);
