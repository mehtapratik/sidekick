import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import { createTaskEndpoint } from '@sidekick/sandbox-tasks/server';

/** Creates a task and its Synergy entity (see createTaskEndpoint) */
export const POST = withApiGuard(withSynergyContext(createTaskEndpoint), {
   feature: FEATURE_KEY,
});
