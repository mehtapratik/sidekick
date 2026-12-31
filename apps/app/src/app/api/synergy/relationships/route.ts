import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { createRelationshipEndpoint } from '@sidekick/synergy/server';

/** Creates a solo relationship, a list, or one more member of a list (see createRelationshipEndpoint) */
export const POST = withApiGuard(
   withSynergyContext(createRelationshipEndpoint),
);
