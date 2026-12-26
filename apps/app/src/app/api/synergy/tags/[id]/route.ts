import { withApiGuard } from '@sidekick/core/api';
import { renameTagHandler } from '@sidekick/synergy/server';

/** Renames a tag on every entity that has it (see renameTagHandler) */
export const PATCH = withApiGuard(renameTagHandler, { lockUser: true });
