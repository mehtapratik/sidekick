import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createCreateRelationshipHandler } from '@sidekick/synergy/server';

export const POST = withApiGuard(
   createCreateRelationshipHandler(LINKABLE_TYPES),
   {
      lockUser: true,
   },
);
