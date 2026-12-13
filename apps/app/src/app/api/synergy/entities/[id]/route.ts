import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createReadEntityHandler } from '@sidekick/synergy/server';

/** Reads an entity's index fields and roll-up, with an ETag and 304
 * (see createReadEntityHandler) */
export const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
