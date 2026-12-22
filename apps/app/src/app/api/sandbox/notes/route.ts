import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import { createCreateNoteHandler } from '@sidekick/sandbox-notes/server';

/** Creates a note and its Synergy entity (see createCreateNoteHandler) */
export const POST = withApiGuard(createCreateNoteHandler(LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});
