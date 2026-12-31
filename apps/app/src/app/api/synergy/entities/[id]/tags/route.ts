import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { applyTagEndpoint } from '@sidekick/synergy/server';

/** Puts a tag on an entity, by its name (see applyTagEndpoint) */
export const POST = withApiGuard(withSynergyContext(applyTagEndpoint));
