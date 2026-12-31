import type { ApiErrorDetails } from '@sidekick/core/api';

import type { SynergyErrorCode } from '../contracts/errors';

/**
 * An expected failure of a Synergy operation, identified by its code. `details`
 * go into the response body beside the code (`referencedBy` for
 * `confirmation_required`).
 */
export class SynergyError extends Error {
   constructor(
      readonly code: SynergyErrorCode,
      readonly details?: ApiErrorDetails,
   ) {
      super(code);
      this.name = 'SynergyError';
   }
}
