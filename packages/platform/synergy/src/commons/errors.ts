import { ApiError, type ApiErrorDetails } from '@sidekick/core/api';

import {
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
} from './contracts/errors';

/**
 * An expected failure of a Synergy operation, identified by its code (D334).
 * withApiGuard answers with the status SYNERGY_ERROR_STATUS gives the code,
 * and with `details` in the body beside it (`referencedBy` for
 * `confirmation_required`).
 */
export class SynergyError extends ApiError<SynergyErrorCode> {
   constructor(code: SynergyErrorCode, details?: ApiErrorDetails) {
      super(code, SYNERGY_ERROR_STATUS[code], details);
      this.name = 'SynergyError';
   }
}
