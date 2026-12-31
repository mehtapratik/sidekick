import { describe, expect, it } from 'vitest';

import { ApiError } from '@sidekick/core/api';

import {
   supersedeConfirmationBodySchema,
   SYNERGY_ERROR_CODE,
   type SynergyErrorCode,
} from './contracts/errors';
import { SynergyError } from './errors';

const CASES: [SynergyErrorCode, number][] = [
   [SYNERGY_ERROR_CODE.NOT_FOUND, 404],
   [SYNERGY_ERROR_CODE.STALE_CONTENT, 409],
];

describe('SynergyError', () => {
   it.each(CASES)('answers %s with %i and a code-only body', (code, status) => {
      const error = new SynergyError(code);

      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(status);
      expect(error.toBody()).toEqual({ code });
   });

   it('puts the details in the body, beside the code', () => {
      const error = new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
         referencedBy: 3,
      });

      expect(error.status).toBe(409);
      expect(supersedeConfirmationBodySchema.parse(error.toBody())).toEqual({
         code: 'confirmation_required',
         referencedBy: 3,
      });
   });
});
