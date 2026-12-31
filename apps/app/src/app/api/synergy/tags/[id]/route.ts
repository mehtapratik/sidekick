import { withApiGuard } from '@sidekick/core/api';
import { withSynergyContext } from '@sidekick/features-registry/server';
import { renameTagEndpoint } from '@sidekick/synergy/server';

/** Renames a tag on every entity that has it (see renameTagEndpoint) */
export const PATCH = withApiGuard(withSynergyContext(renameTagEndpoint));
