import { withApiGuard } from '@sidekick/core/api';
import { FEATURE_KEY } from '@sidekick/sandbox-tasks';
import {
   deleteTaskHandler,
   saveTaskHandler,
} from '@sidekick/sandbox-tasks/server';

/** Saves a task, refusing a stale save with 409 (see saveTaskHandler) */
export const PUT = withApiGuard(saveTaskHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});

/** Deletes a task, unless a live reference points at it (see deleteTaskHandler) */
export const DELETE = withApiGuard(deleteTaskHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
