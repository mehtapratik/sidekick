import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createLink } from '@sidekick/synergy/server';

export const POST = withApiGuard(createLink(LINKABLE_TYPES), {
   lockUser: true,
});
