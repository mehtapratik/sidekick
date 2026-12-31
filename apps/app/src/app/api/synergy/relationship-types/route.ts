import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listRelationshipTypesEndpoint } from '@sidekick/synergy/server';

/** Lists the relationship-type vocabulary (see listRelationshipTypesEndpoint) */
export const GET = withApiGuard(
   withSynergyContext(listRelationshipTypesEndpoint),
);
