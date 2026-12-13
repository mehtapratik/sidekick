import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createMoveRelationshipSnapshotHandler } from '@sidekick/synergy/server';

/** Moves a reference's snapshot to the counters the author saw (see createMoveRelationshipSnapshotHandler) */
export const PATCH = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
   {
      lockUser: true,
   },
);
