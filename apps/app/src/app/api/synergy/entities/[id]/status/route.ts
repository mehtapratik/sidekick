import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { changeEntityStatusEndpoint } from '@sidekick/synergy/server';

/** Deprecates an entity or makes it active again (see changeEntityStatusEndpoint) */
export const PATCH = withApiGuard(
   withSynergyContext(changeEntityStatusEndpoint),
);
