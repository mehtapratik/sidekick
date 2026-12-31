import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listEntityVersionsEndpoint } from '@sidekick/synergy/server';

/** Lists an entity's versions, a page at a time (see listEntityVersionsEndpoint) */
export const GET = withApiGuard(withSynergyContext(listEntityVersionsEndpoint));
