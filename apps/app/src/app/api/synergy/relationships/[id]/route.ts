import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import {
   deleteRelationshipEndpoint,
   readRelationshipEndpoint,
   updateRelationshipEndpoint,
} from '@sidekick/synergy/server';

/** Reads one relationship; a list comes with its members in order (see readRelationshipEndpoint) */
export const GET = withApiGuard(withSynergyContext(readRelationshipEndpoint));

/** Changes a relationship's label, type or `attached` flag (see updateRelationshipEndpoint) */
export const PATCH = withApiGuard(
   withSynergyContext(updateRelationshipEndpoint),
);

/** Deletes a relationship; a repeat answers 200 again (see deleteRelationshipEndpoint) */
export const DELETE = withApiGuard(
   withSynergyContext(deleteRelationshipEndpoint),
);
