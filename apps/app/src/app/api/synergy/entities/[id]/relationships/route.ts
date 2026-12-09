import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createListRelationshipsHandler } from '@sidekick/synergy/server';

/** Lists an entity's relationships, a page at a time (see createListRelationshipsHandler) */
export const GET = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
