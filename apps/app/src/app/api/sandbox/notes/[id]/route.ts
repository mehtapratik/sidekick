import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import {
   deleteNoteEndpoint,
   saveNoteEndpoint,
} from '@sidekick/sandbox-notes/server';

/** Saves a note, refusing a stale save with 409 (see saveNoteEndpoint) */
export const PUT = withApiGuard(withSynergyContext(saveNoteEndpoint), {
   feature: FEATURE_KEY,
});

/** Deletes a note, unless a live reference points at it (see deleteNoteEndpoint) */
export const DELETE = withApiGuard(withSynergyContext(deleteNoteEndpoint), {
   feature: FEATURE_KEY,
});
