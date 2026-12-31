import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listRelationshipsEndpoint } from '@sidekick/synergy/server';

/** Lists an entity's relationships, a page at a time (see listRelationshipsEndpoint) */
export const GET = withApiGuard(withSynergyContext(listRelationshipsEndpoint));
