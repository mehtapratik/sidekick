import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createRemoveTagHandler } from '@sidekick/synergy/server';

/** Takes a tag off an entity (see createRemoveTagHandler) */
export const DELETE = withApiGuard(createRemoveTagHandler(LINKABLE_TYPES), {
   lockUser: true,
});
