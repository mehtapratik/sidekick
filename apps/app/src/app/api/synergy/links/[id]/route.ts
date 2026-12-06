import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createUpdateLinkHandler, deleteLink } from '@sidekick/synergy/server';

/** Changes a link's label, type or `attached` flag (see createUpdateLinkHandler) */
export const PATCH = withApiGuard(createUpdateLinkHandler(LINKABLE_TYPES), {
   lockUser: true,
});

/** Deletes a link; a repeat answers 200 again (see deleteLink) */
export const DELETE = withApiGuard(deleteLink, { lockUser: true });
