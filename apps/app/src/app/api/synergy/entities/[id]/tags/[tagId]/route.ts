import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { removeTagEndpoint } from '@sidekick/synergy/server';

/** Takes a tag off an entity (see removeTagEndpoint) */
export const DELETE = withApiGuard(withSynergyContext(removeTagEndpoint));
