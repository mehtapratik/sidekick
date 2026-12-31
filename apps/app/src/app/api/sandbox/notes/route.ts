import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import { createNoteEndpoint } from '@sidekick/sandbox-notes/server';

/** Creates a note and its Synergy entity (see createNoteEndpoint) */
export const POST = withApiGuard(withSynergyContext(createNoteEndpoint), {
   feature: FEATURE_KEY,
});
