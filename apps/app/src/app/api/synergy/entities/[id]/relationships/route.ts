import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createListEntityRelationshipsHandler } from '@sidekick/synergy/server';

/** Lists an entity's relationships, a page at a time (see createListEntityRelationshipsHandler) */
export const GET = withApiGuard(
   createListEntityRelationshipsHandler(LINKABLE_TYPES),
);
