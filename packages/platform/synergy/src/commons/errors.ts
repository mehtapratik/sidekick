import { createErrorResponse, type ApiErrorDetails } from '@sidekick/core/api';

import {
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
} from './contracts/errors';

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

/**
 * Turns a SynergyError into its HTTP response, with the status from the error
 * map and the error's details in the body. Anything else is rethrown, so
 * withApiGuard rolls the transaction back and answers 500.
 */
export function createSynergyErrorResponse(error: unknown): Response {
   if (!(error instanceof SynergyError)) {
      throw error;
   }

   return createErrorResponse(
      error.code,
      SYNERGY_ERROR_STATUS[error.code],
      error.details,
   );
}
