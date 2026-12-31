import { createErrorResponse } from '@sidekick/core/api';

import { SYNERGY_ERROR_STATUS } from '../contracts/errors';
import { SynergyError } from '../repository/errors';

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
