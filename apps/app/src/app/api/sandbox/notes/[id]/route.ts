import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import {
   createSaveNoteHandler,
   deleteNoteHandler,
} from '@sidekick/sandbox-notes/server';

/** Saves a note, refusing a stale save with 409 (see createSaveNoteHandler) */
export const PUT = withApiGuard(createSaveNoteHandler(LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});

/** Deletes a note, unless a live reference points at it (see deleteNoteHandler) */
export const DELETE = withApiGuard(deleteNoteHandler, {
   feature: FEATURE_KEY,
   lockUser: true,
});
