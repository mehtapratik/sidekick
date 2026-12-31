import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { moveRelationshipSnapshotEndpoint } from '@sidekick/synergy/server';

/** Moves a reference's snapshot to the counters the author saw (see moveRelationshipSnapshotEndpoint) */
export const PATCH = withApiGuard(
   withSynergyContext(moveRelationshipSnapshotEndpoint),
);
