import { describe, expect, it } from 'vitest';

import { HTTP_STATUS } from '../http/status';
import { createErrorResponse } from './error-response';

describe('createErrorResponse', () => {
   it('answers a code-only body when there are no details', async () => {
      const response = createErrorResponse('not_found', HTTP_STATUS.NOT_FOUND);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
   });

   it('puts the details beside the code, and keeps the code on a clash', async () => {
      const response = createErrorResponse('cycle', HTTP_STATUS.CONFLICT, {
         code: 'something_else',
         count: 2,
      });

      expect(await response.json()).toEqual({ code: 'cycle', count: 2 });
   });

   it('answers a list of items beside the code', async () => {
      const items = [{ id: 'a', count: 1 }];
      const response = createErrorResponse(
         'passage_referenced',
         HTTP_STATUS.CONFLICT,
         { items },
      );

      expect(await response.json()).toEqual({
         code: 'passage_referenced',
         items,
      });
   });
});
