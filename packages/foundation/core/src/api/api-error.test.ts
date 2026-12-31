import { describe, expect, it } from 'vitest';

import { HTTP_STATUS } from '../http/status';
import { ApiError } from './api-error';

describe('ApiError', () => {
   it('has a body of its code only', () => {
      const error = new ApiError('not_found', HTTP_STATUS.NOT_FOUND);

      expect(error.status).toBe(404);
      expect(error.toBody()).toEqual({ code: 'not_found' });
   });

   it('puts the details beside the code', () => {
      const error = new ApiError('cycle', HTTP_STATUS.CONFLICT, {
         referencedBy: 2,
      });

      expect(error.toBody()).toEqual({ code: 'cycle', referencedBy: 2 });
   });

   it('never lets a detail replace the code', () => {
      const error = new ApiError('not_found', HTTP_STATUS.NOT_FOUND, {
         code: 'something_else',
      });

      expect(error.toBody()).toEqual({ code: 'not_found' });
   });
});
