import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import {
   deleteTaskEndpoint,
   saveTaskEndpoint,
} from '@sidekick/sandbox-tasks/server';

/** Saves a task, refusing a stale save with 409 (see saveTaskEndpoint) */
export const PUT = withApiGuard(withSynergyContext(saveTaskEndpoint), {
   feature: FEATURE_KEY,
});

/** Deletes a task, unless a live reference points at it (see deleteTaskEndpoint) */
export const DELETE = withApiGuard(withSynergyContext(deleteTaskEndpoint), {
   feature: FEATURE_KEY,
});
