import { withApiGuard } from '@sidekick/core/api';
import { listTagsHandler } from '@sidekick/synergy/server';

/** Lists the tags in use, a page at a time (see listTagsHandler) */
export const GET = withApiGuard(listTagsHandler);
