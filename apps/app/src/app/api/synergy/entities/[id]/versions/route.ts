import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createListEntityVersionsHandler } from '@sidekick/synergy/server';

/** Lists an entity's versions, a page at a time (see createListEntityVersionsHandlerclear) */
export const GET = withApiGuard(
   createListEntityVersionsHandler(LINKABLE_TYPES),
);
