import { describe, expect, it } from 'vitest';

import {
   supersedeConfirmationBodySchema,
   SYNERGY_ERROR_CODE,
   type SynergyErrorCode,
} from '../contracts/errors';
import { SynergyError } from '../repository/errors';
import { createSynergyErrorResponse } from './error-response';

const CASES: [SynergyErrorCode, number][] = [
   [SYNERGY_ERROR_CODE.NOT_FOUND, 404],
   [SYNERGY_ERROR_CODE.STALE_CONTENT, 409],
];

describe('createSynergyErrorResponse', () => {
   it.each(CASES)(
      'answers %s with %i and a code-only body',
      async (code, status) => {
         const response = createSynergyErrorResponse(new SynergyError(code));

         expect(response.status).toBe(status);
         expect(await response.json()).toEqual({ code });
      },
   );

   it('puts the details in the body, beside the code', async () => {
      const response = createSynergyErrorResponse(
         new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
            referencedBy: 3,
         }),
      );

      expect(response.status).toBe(409);
      expect(
         supersedeConfirmationBodySchema.parse(await response.json()),
      ).toEqual({ code: 'confirmation_required', referencedBy: 3 });
   });

   it('rethrows anything that is not a SynergyError', () => {
      const error = new Error('database is down');

      expect(() => createSynergyErrorResponse(error)).toThrow(error);
   });
});
