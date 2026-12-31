import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { ApiError } from './api-error';
import {
   idParamsSchema,
   parseQueryParams,
   parseRequestBody,
   parseRouteParams,
} from './validation';

const schema = z.object({ title: z.string().min(1) });

/** The ApiError that `parse` throws */
function catchApiError(parse: () => unknown): ApiError {
   try {
      parse();
   } catch (error) {
      return error as ApiError;
   }
   throw new Error('expected a throw');
}

describe('parseRequestBody', () => {
   it('returns the parsed data for a valid body', () => {
      expect(parseRequestBody('{"title":"Hello"}', schema)).toEqual({
         title: 'Hello',
      });
   });

   it('throws 400 with one keyed issue per problem', () => {
      const error = catchApiError(() =>
         parseRequestBody('{"title":""}', schema),
      );

      expect(error.status).toBe(400);
      const body = error.toBody() as unknown as {
         issues: { message: { values: object } }[];
      };
      expect(body).toEqual({
         code: 'validation_failed',
         issues: [
            {
               path: ['title'],
               message: {
                  key: 'common.validation.too_small',
                  values: expect.objectContaining({ minimum: 1 }),
               },
            },
         ],
      });
      // Never echoes what the user sent
      expect(body.issues[0]?.message.values).not.toHaveProperty('input');
   });

   it.each([
      ['is not JSON', 'not json'],
      ['is empty', ''],
      ['is missing', undefined],
   ])('throws 400 validation_failed when the body %s', (_, rawBody) => {
      const error = catchApiError(() => parseRequestBody(rawBody, schema));

      expect(error.status).toBe(400);
      expect(error.code).toBe('validation_failed');
   });
});

describe('parseQueryParams', () => {
   const querySchema = z.object({
      direction: z.enum(['out', 'in']).default('out'),
      type: z.string().min(1).optional(),
   });

   function urlOf(query: string): URL {
      return new URL(`http://localhost/api/test${query}`);
   }

   it('returns the parsed data, with defaults for what is left out', () => {
      expect(parseQueryParams(urlOf(''), querySchema)).toEqual({
         direction: 'out',
      });

      expect(
         parseQueryParams(urlOf('?direction=in&type=violates'), querySchema),
      ).toEqual({ direction: 'in', type: 'violates' });
   });

   it('throws 400 with a keyed issue for a value the schema refuses', () => {
      const error = catchApiError(() =>
         parseQueryParams(urlOf('?direction=sideways'), querySchema),
      );

      expect(error.status).toBe(400);
      expect(error.toBody()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['direction'] }],
      });
   });
});

describe('parseRouteParams', () => {
   const id = '0b5c1c0e-6f0e-4c0e-8a3e-4b3c2d1e0f9a';

   it('returns the typed segments', () => {
      expect(parseRouteParams({ id }, idParamsSchema)).toEqual({ id });
   });

   it.each([
      ['an id that is not a UUID', { id: 'not-a-uuid' }],
      ['a missing id', {}],
   ])('throws 404 not_found for %s (D282)', (_, params) => {
      const error = catchApiError(() =>
         parseRouteParams(params, idParamsSchema),
      );

      expect(error.status).toBe(404);
      expect(error.toBody()).toEqual({ code: 'not_found' });
   });
});
