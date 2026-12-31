import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { listTagsEndpoint } from '@sidekick/synergy/server';

/** Lists the tags in use, a page at a time (see listTagsEndpoint) */
export const GET = withApiGuard(withSynergyContext(listTagsEndpoint));
