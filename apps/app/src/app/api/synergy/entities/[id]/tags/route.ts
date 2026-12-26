import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createApplyTagHandler } from '@sidekick/synergy/server';

/** Puts a tag on an entity, by its name (see createApplyTagHandler) */
export const POST = withApiGuard(createApplyTagHandler(LINKABLE_TYPES), {
   lockUser: true,
});
