import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import {
   createReadRelationshipHandler,
   createUpdateRelationshipHandler,
   deleteRelationshipHandler,
} from '@sidekick/synergy/server';

/** Reads one relationship; a list comes with its members in order (see createReadRelationshipHandler) */
export const GET = withApiGuard(createReadRelationshipHandler(LINKABLE_TYPES));

/** Changes a relationship's label, type or `attached` flag (see createUpdateRelationshipHandler) */
export const PATCH = withApiGuard(
   createUpdateRelationshipHandler(LINKABLE_TYPES),
   {
      lockUser: true,
   },
);

/** Deletes a relationship; a repeat answers 200 again (see deleteRelationshipHandler) */
export const DELETE = withApiGuard(deleteRelationshipHandler, {
   lockUser: true,
});
