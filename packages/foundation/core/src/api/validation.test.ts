import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseQueryParams, parseRequestBody } from './validation';

const schema = z.object({ title: z.string().min(1) });

function jsonRequest(body: string): Request {
   return new Request('http://localhost/api/test', { method: 'POST', body });
}

describe('parseRequestBody', () => {
   it('returns the parsed data for a valid body', async () => {
      const parsed = await parseRequestBody(
         jsonRequest('{"title":"Hello"}'),
         schema,
      );

      expect(parsed).toEqual({ ok: true, data: { title: 'Hello' } });
   });

   it('answers 400 with one keyed issue per problem', async () => {
      const parsed = await parseRequestBody(
         jsonRequest('{"title":""}'),
         schema,
      );
      if (parsed.ok) throw new Error('expected a validation failure');

      expect(parsed.response.status).toBe(400);
      const body = await parsed.response.json();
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
      expect(body.issues[0].message.values).not.toHaveProperty('input');
   });

   it('answers 400, instead of throwing, when the body is not JSON', async () => {
      const parsed = await parseRequestBody(jsonRequest('not json'), schema);
      if (parsed.ok) throw new Error('expected a validation failure');

      expect(parsed.response.status).toBe(400);
   });
});

describe('parseQueryParams', () => {
   const querySchema = z.object({
      direction: z.enum(['out', 'in']).default('out'),
      type: z.string().min(1).optional(),
   });

   function getRequest(query: string): Request {
      return new Request(`http://localhost/api/test${query}`);
   }

   it('returns the parsed data, with defaults for what is left out', () => {
      expect(parseQueryParams(getRequest(''), querySchema)).toEqual({
         ok: true,
         data: { direction: 'out' },
      });

      expect(
         parseQueryParams(
            getRequest('?direction=in&type=violates'),
            querySchema,
         ),
      ).toEqual({ ok: true, data: { direction: 'in', type: 'violates' } });
   });

   it('answers 400 with a keyed issue for a value the schema refuses', async () => {
      const parsed = parseQueryParams(
         getRequest('?direction=sideways'),
         querySchema,
      );
      if (parsed.ok) throw new Error('expected a validation failure');

      expect(parsed.response.status).toBe(400);
      expect(await parsed.response.json()).toMatchObject({
         code: 'validation_failed',
         issues: [{ path: ['direction'] }],
      });
   });
});
