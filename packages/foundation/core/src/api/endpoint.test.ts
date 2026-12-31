import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HTTP_STATUS } from '../http/status';
import { ApiError } from './api-error';
import {
   createETag,
   defineEndpoint,
   runEndpoint,
   type Endpoint,
   type EndpointDefinition,
   type EndpointInput,
} from './endpoint';
import { idParamsSchema, type RouteParams } from './validation';

const ID = '0b5c1c0e-6f0e-4c0e-8a3e-4b3c2d1e0f9a';
const CONTEXT = { userId: 'user-1' };

type TestContext = typeof CONTEXT;

/** What a test sends: the method, the route's segments, the body as text and the headers */
interface TestRequest {
   method?: string;
   query?: string;
   params?: RouteParams;
   rawBody?: string;
   headers?: HeadersInit;
}

/** Runs an endpoint the way the guard does, with a request a test describes */
function call(
   endpoint: Endpoint<TestContext>,
   {
      method = 'GET',
      query = '',
      params = {},
      rawBody,
      headers,
   }: TestRequest = {},
): Promise<Response> {
   return runEndpoint(endpoint, {
      context: CONTEXT,
      req: new Request(`http://localhost/api/test${query}`, {
         method,
         headers,
      }),
      params,
      rawBody,
   });
}

/** What the guard answers for the ApiError an endpoint throws: its status and body */
async function callAndCatch(
   endpoint: Endpoint<TestContext>,
   request: TestRequest,
): Promise<{ status: number; body: unknown }> {
   try {
      await call(endpoint, request);
   } catch (error) {
      if (error instanceof ApiError) {
         return { status: error.status, body: error.toBody() };
      }
      throw error;
   }
   throw new Error('expected an ApiError');
}

function define<Params = undefined, Query = undefined, Body = undefined>(
   definition: EndpointDefinition<TestContext, Params, Query, Body>,
): Endpoint<TestContext> {
   return defineEndpoint(definition);
}

const bodySchema = z.object({ title: z.string().min(1) });

describe('defineEndpoint: input', () => {
   it('answers 404 for a bad id, also when the body is bad (D282)', async () => {
      const handle = vi.fn(async () => ({ ok: true }));
      const endpoint = define({
         params: idParamsSchema,
         body: bodySchema,
         handle,
      });

      const answer = await callAndCatch(endpoint, {
         method: 'PUT',
         params: { id: 'not-a-uuid' },
         rawBody: 'not json',
      });

      expect(answer).toEqual({ status: 404, body: { code: 'not_found' } });
      expect(handle).not.toHaveBeenCalled();
   });

   it.each([
      ['a bad query', { query: '?direction=sideways' }],
      ['a bad body', { rawBody: '{"title":""}' }],
      ['a body that is not JSON', { rawBody: 'not json' }],
      ['no body', { rawBody: undefined }],
   ])('answers 400 validation_failed for %s', async (_, request) => {
      const handle = vi.fn(async () => ({ ok: true }));
      const endpoint = define({
         query: z.object({ direction: z.enum(['out', 'in']).default('out') }),
         body: bodySchema,
         handle,
      });

      const answer = await callAndCatch(endpoint, {
         method: 'POST',
         rawBody: '{"title":"Hello"}',
         ...request,
      });

      expect(answer).toMatchObject({
         status: 400,
         body: { code: 'validation_failed' },
      });
      expect(handle).not.toHaveBeenCalled();
   });

   it('gives the work the parsed values, defaults included, and the context', async () => {
      const handle =
         vi.fn<
            (
               input: EndpointInput<TestContext, unknown, unknown, unknown>,
            ) => Promise<undefined>
         >();
      const endpoint = define({
         params: idParamsSchema,
         query: z.object({ direction: z.enum(['out', 'in']).default('out') }),
         body: bodySchema,
         handle,
      });

      await call(endpoint, {
         method: 'PATCH',
         params: { id: ID },
         rawBody: '{"title":"Hello","extra":1}',
         headers: { 'Idempotency-Key': 'k-1' },
      });

      expect(handle).toHaveBeenCalledWith({
         context: CONTEXT,
         params: { id: ID },
         query: { direction: 'out' },
         body: { title: 'Hello' },
         headers: expect.any(Headers),
      });
      expect(handle.mock.calls[0]?.[0].headers.get('idempotency-key')).toBe(
         'k-1',
      );
   });

   it('gives `undefined` for a part without a schema', async () => {
      const handle = vi.fn(async () => undefined);

      await call(define({ handle }), {
         method: 'POST',
         query: '?any=thing',
         params: { id: ID },
         rawBody: '{"title":"Hello"}',
      });

      expect(handle).toHaveBeenCalledWith(
         expect.objectContaining({
            params: undefined,
            query: undefined,
            body: undefined,
         }),
      );
   });
});

describe('defineEndpoint: answer', () => {
   it('answers 200 with the JSON the work returns', async () => {
      const response = await call(define({ handle: async () => ({ a: 1 }) }));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ a: 1 });
      expect(response.headers.get('ETag')).toBeNull();
   });

   it('answers with the status of the definition', async () => {
      const response = await call(
         define({
            status: HTTP_STATUS.CREATED,
            handle: async () => ({ a: 1 }),
         }),
         { method: 'POST' },
      );

      expect(response.status).toBe(201);
   });

   it('answers an empty body when the work returns nothing', async () => {
      const response = await call(define({ handle: async () => undefined }), {
         method: 'DELETE',
      });

      expect(response.status).toBe(200);
      expect(await response.text()).toBe('');
   });

   it('throws a plain Error, so the guard answers 500, when the work returns a Response', async () => {
      const endpoint = define({ handle: async () => Response.json({ a: 1 }) });

      await expect(call(endpoint)).rejects.toThrow(/never a Response/);
   });
});

describe('defineEndpoint: ETag', () => {
   const answer = { id: ID, title: 'A note' };
   const etag = createETag(answer);
   const endpoint = define({ etag: true, handle: async () => answer });

   it('answers with the ETag of the exact JSON, revalidated each time', async () => {
      const response = await call(endpoint);

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
      expect(await response.json()).toEqual(answer);
   });

   it('keeps the status of the definition', async () => {
      const response = await call(
         define({
            etag: true,
            status: HTTP_STATUS.CREATED,
            handle: async () => answer,
         }),
         { method: 'POST' },
      );

      expect(response.status).toBe(201);
      expect(response.headers.get('ETag')).toBe(etag);
   });

   it.each([
      ['the same ETag', etag],
      ['one of several ETags', `"other", ${etag}`],
      ['a weak ETag', `W/${etag}`],
      ['any ETag', '*'],
   ])('answers 304 with no body to a GET that names %s', async (_, header) => {
      const response = await call(endpoint, {
         headers: { 'If-None-Match': header },
      });

      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(await response.text()).toBe('');
   });

   it('answers 304 to a HEAD that names the ETag', async () => {
      const response = await call(endpoint, {
         method: 'HEAD',
         headers: { 'If-None-Match': etag },
      });

      expect(response.status).toBe(304);
   });

   it('answers 200 to a GET that names another ETag', async () => {
      const response = await call(endpoint, {
         headers: { 'If-None-Match': '"other"' },
      });

      expect(response.status).toBe(200);
   });

   it('answers 200 with the new ETag to a PATCH, whatever it names', async () => {
      const response = await call(endpoint, {
         method: 'PATCH',
         headers: { 'If-None-Match': etag },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(etag);
   });
});

describe('createETag', () => {
   it('is the same for the same JSON', () => {
      expect(createETag({ ...{ a: 1 } })).toBe(createETag({ a: 1 }));
   });

   it('changes when any field changes', () => {
      expect(createETag({ a: 1, status: 'deprecated' })).not.toBe(
         createETag({ a: 1, status: 'active' }),
      );
   });
});
