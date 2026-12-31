import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { readEntityEndpoint } from '@sidekick/synergy/server';

/** Reads an entity's index fields and roll-up, with an ETag and 304 (see readEntityEndpoint) */
export const GET = withApiGuard(withSynergyContext(readEntityEndpoint));
