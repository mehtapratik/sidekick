import { withApiGuard } from '@sidekick/core/api';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import { createTaskHandler } from '@sidekick/sandbox-tasks/server';

/** Creates a task and its Synergy entity (see createTaskHandler) */
export const POST = withApiGuard(createTaskHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
