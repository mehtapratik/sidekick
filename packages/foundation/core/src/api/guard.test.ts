import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
   createMockHttpRequest,
   NO_ROUTE_CONTEXT,
} from '@sidekick/test-utils/http';

import {
   MOCK_KEY_CALLER,
   MOCK_RLS_TX,
   MOCK_SESSION_CALLER,
} from '../../tests/helpers/mocks';
import { withRLS } from '../db/rls';
import { getEnabledFeatures } from '../features/entitlements';
import { logEvent, type LogEvent } from '../observability/log';
import { ApiError } from './api-error';
import { resolveApiCaller } from './auth';
import { defineEndpoint, type EndpointInput } from './endpoint';
import { withApiGuard, type ApiContext } from './guard';

vi.mock('./auth', () => ({ resolveApiCaller: vi.fn() }));
vi.mock('../db/rls', () => ({ withRLS: vi.fn() }));
vi.mock('../features/entitlements', () => ({ getEnabledFeatures: vi.fn() }));
// Spies that keep the real code: toLoggedError runs for real, logEvent is silenced below
vi.mock('../observability/log', { spy: true });

type MockInput = EndpointInput<ApiContext, unknown, unknown, unknown>;

/** The work of the endpoint under test: answers `{ ok: true }` unless a test says otherwise */
const mockHandler = vi.fn<(input: MockInput) => Promise<unknown>>();

/** An endpoint whose work is mockHandler, with whatever schemas a test names */
function createMockEndpoint(
   schemas: { params?: z.ZodType; body?: z.ZodType } = {},
) {
   return defineEndpoint<ApiContext, unknown, unknown, unknown>({
      ...schemas,
      handle: mockHandler,
   });
}

const mockEndpoint = createMockEndpoint();

/** Every event the guard logged, in order */
function loggedEvents(): LogEvent[] {
   return vi.mocked(logEvent).mock.calls.map(([event]) => event);
}

/** The fields every event for createMockHttpRequest() carries */
const MOCK_REQUEST_FIELDS = { method: 'GET', path: '/api/test' };

describe('withApiGuard', () => {
   beforeEach(() => {
      vi.resetAllMocks();
      vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_SESSION_CALLER);
      // Run the callback the way withRLS does, minus the database
      vi.mocked(withRLS).mockImplementation(async (_userId, fn) =>
         fn(MOCK_RLS_TX),
      );
      vi.mocked(getEnabledFeatures).mockResolvedValue(['core-drive']);
      vi.mocked(logEvent).mockImplementation(() => {});
      mockHandler.mockResolvedValue({ ok: true });
   });

   it('responds 401 without opening a transaction when there is no caller', async () => {
      vi.mocked(resolveApiCaller).mockResolvedValue(undefined);
      const response = await withApiGuard(mockEndpoint)(
         createMockHttpRequest(),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
         code: 'unauthenticated',
      });
      expect(withRLS).not.toHaveBeenCalled();
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('responds 403 without opening a transaction when a key caller lacks the scope', async () => {
      vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_KEY_CALLER);
      const guarded = withApiGuard(mockEndpoint, {
         requireScope: 'notes:write',
      });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
         code: 'scope_missing',
      });
      expect(withRLS).not.toHaveBeenCalled();
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('lets a key caller with the scope through', async () => {
      vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_KEY_CALLER);
      const guarded = withApiGuard(mockEndpoint, {
         requireScope: 'notes:read',
      });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(200);
      expect(mockHandler).toHaveBeenCalledOnce();
   });

   it('skips the scope check for session callers', async () => {
      const guarded = withApiGuard(mockEndpoint, {
         requireScope: 'notes:write',
      });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(200);
      expect(mockHandler).toHaveBeenCalledOnce();
   });

   it('responds 403 when the caller is not entitled to the feature', async () => {
      const guarded = withApiGuard(mockEndpoint, { feature: 'taxila' });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
         code: 'feature_disabled',
      });
      expect(getEnabledFeatures).toHaveBeenCalledWith(MOCK_RLS_TX);
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it('does not read entitlements when no feature is required', async () => {
      const response = await withApiGuard(mockEndpoint)(
         createMockHttpRequest(),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(200);
      expect(getEnabledFeatures).not.toHaveBeenCalled();
   });

   it('runs the endpoint in the caller’s transaction with the awaited params', async () => {
      const mockCtx = { params: Promise.resolve({ id: 'note-1' }) };
      const guarded = withApiGuard(
         createMockEndpoint({ params: z.object({ id: z.string() }) }),
         { feature: 'core-drive' },
      );
      const response = await guarded(createMockHttpRequest(), mockCtx);

      expect(withRLS).toHaveBeenCalledWith(
         MOCK_SESSION_CALLER.userId,
         expect.any(Function),
         { readOnly: true },
      );
      expect(mockHandler).toHaveBeenCalledWith(
         expect.objectContaining({
            context: {
               tx: MOCK_RLS_TX,
               caller: MOCK_SESSION_CALLER,
               readEnabledFeatures: expect.any(Function),
            },
            params: { id: 'note-1' },
         }),
      );
      expect(await response.json()).toEqual({ ok: true });
   });

   it('gives the endpoint empty params when the route has no dynamic segments', async () => {
      await withApiGuard(
         createMockEndpoint({
            params: z.object({ id: z.string().optional() }),
         }),
      )(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(mockHandler).toHaveBeenCalledWith(
         expect.objectContaining({ params: {} }),
      );
   });

   it('reads entitlements once when the guard and the handler both need them', async () => {
      mockHandler.mockImplementation(
         async ({ context: { readEnabledFeatures } }) => {
            await readEnabledFeatures();
            return readEnabledFeatures();
         },
      );
      const guarded = withApiGuard(mockEndpoint, { feature: 'core-drive' });
      const response = await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(await response.json()).toEqual(['core-drive']);
      expect(getEnabledFeatures).toHaveBeenCalledOnce();
   });

   it('reads entitlements again on the next request', async () => {
      mockHandler.mockImplementation(
         async ({ context: { readEnabledFeatures } }) => readEnabledFeatures(),
      );
      const guarded = withApiGuard(mockEndpoint);
      await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);
      await guarded(createMockHttpRequest(), NO_ROUTE_CONTEXT);

      expect(getEnabledFeatures).toHaveBeenCalledTimes(2);
   });

   it.each([
      ['GET', { readOnly: true }],
      ['HEAD', { readOnly: true }],
      ['POST', { lockUser: true }],
      ['PUT', { lockUser: true }],
      ['PATCH', { lockUser: true }],
      ['DELETE', { lockUser: true }],
   ])('for a %s, opens the transaction with %o', async (method, options) => {
      await withApiGuard(mockEndpoint)(
         new Request('http://localhost/api/test', { method }),
         NO_ROUTE_CONTEXT,
      );

      expect(withRLS).toHaveBeenCalledWith(
         MOCK_SESSION_CALLER.userId,
         expect.any(Function),
         options,
      );
   });

   it('reads the body before it opens the transaction', async () => {
      const mockRequest = new Request('http://localhost/api/test', {
         method: 'POST',
         body: '{"title":"Hello"}',
      });
      let bodyReadFirst: boolean | undefined;
      vi.mocked(withRLS).mockImplementation(async (_userId, fn) => {
         bodyReadFirst = mockRequest.bodyUsed;
         return fn(MOCK_RLS_TX);
      });

      await withApiGuard(
         createMockEndpoint({ body: z.object({ title: z.string() }) }),
      )(mockRequest, NO_ROUTE_CONTEXT);

      expect(bodyReadFirst).toBe(true);
      expect(mockHandler).toHaveBeenCalledWith(
         expect.objectContaining({ body: { title: 'Hello' } }),
      );
   });

   it('reads no body for a GET', async () => {
      const mockRequest = createMockHttpRequest();
      await withApiGuard(mockEndpoint)(mockRequest, NO_ROUTE_CONTEXT);

      expect(mockRequest.bodyUsed).toBe(false);
   });

   it('answers 403 for a missing feature before it checks the body (D324)', async () => {
      const response = await withApiGuard(
         createMockEndpoint({ body: z.object({ title: z.string() }) }),
         { feature: 'taxila' },
      )(
         new Request('http://localhost/api/test', {
            method: 'POST',
            body: 'not json',
         }),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(403);
   });

   it('answers with the status and body of an ApiError the endpoint throws, and logs no error', async () => {
      mockHandler.mockRejectedValue(
         new ApiError('stale_content', 409, { contentSeq: 4 }),
      );
      const response = await withApiGuard(mockEndpoint)(
         createMockHttpRequest(),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
         code: 'stale_content',
         contentSeq: 4,
      });
      expect(loggedEvents()).toEqual([
         expect.objectContaining({
            event: 'api.request',
            status: 409,
            code: 'stale_content',
         }),
      ]);
   });

   it('answers the ApiError of a bad route segment with 404', async () => {
      const response = await withApiGuard(
         createMockEndpoint({ params: z.object({ id: z.uuid() }) }),
      )(createMockHttpRequest(), { params: Promise.resolve({ id: 'nope' }) });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
      expect(mockHandler).not.toHaveBeenCalled();
   });

   it.each([
      [
         'the endpoint',
         () =>
            mockHandler.mockRejectedValue(
               new Error('relation "notes" does not exist'),
            ),
         MOCK_SESSION_CALLER.userId,
      ],
      [
         'resolveApiCaller',
         () =>
            vi.mocked(resolveApiCaller).mockRejectedValue(new Error('no env')),
         null,
      ],
   ])(
      'turns a throw in %s into a generic 500',
      async (_where, makeItThrow, loggedUserId) => {
         makeItThrow();
         const response = await withApiGuard(mockEndpoint)(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(response.status).toBe(500);
         // Exactly the generic body: no message, stack or SQL reaches the client
         expect(await response.json()).toEqual({
            code: 'internal',
         });

         // The details go to the server log instead
         expect(loggedEvents()).toEqual([
            {
               event: 'api.error',
               ...MOCK_REQUEST_FIELDS,
               userId: loggedUserId,
               error: expect.objectContaining({ name: 'Error' }),
            },
            expect.objectContaining({
               event: 'api.request',
               status: 500,
               code: 'internal',
            }),
         ]);
      },
   );

   describe('logging', () => {
      it('logs one api.request with status and latency for an allowed request', async () => {
         await withApiGuard(mockEndpoint)(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()).toEqual([
            {
               event: 'api.request',
               ...MOCK_REQUEST_FIELDS,
               userId: MOCK_SESSION_CALLER.userId,
               status: 200,
               latencyMs: expect.any(Number),
            },
         ]);
      });

      it('logs api.denied with a null userId before the api.request for a 401', async () => {
         vi.mocked(resolveApiCaller).mockResolvedValue(undefined);
         await withApiGuard(mockEndpoint)(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()).toEqual([
            {
               event: 'api.denied',
               ...MOCK_REQUEST_FIELDS,
               userId: null,
               code: 'unauthenticated',
            },
            expect.objectContaining({
               event: 'api.request',
               status: 401,
               code: 'unauthenticated',
               userId: null,
            }),
         ]);
      });

      it('logs the missing scope for a scope denial', async () => {
         vi.mocked(resolveApiCaller).mockResolvedValue(MOCK_KEY_CALLER);
         await withApiGuard(mockEndpoint, { requireScope: 'notes:write' })(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()[0]).toEqual({
            event: 'api.denied',
            ...MOCK_REQUEST_FIELDS,
            userId: MOCK_KEY_CALLER.userId,
            code: 'scope_missing',
            scope: 'notes:write',
         });
      });

      it('logs the missing feature for a feature denial', async () => {
         await withApiGuard(mockEndpoint, { feature: 'taxila' })(
            createMockHttpRequest(),
            NO_ROUTE_CONTEXT,
         );

         expect(loggedEvents()[0]).toEqual({
            event: 'api.denied',
            ...MOCK_REQUEST_FIELDS,
            userId: MOCK_SESSION_CALLER.userId,
            code: 'feature_disabled',
            feature: 'taxila',
         });
      });

      it('logs the pathname only, and never a cookie, token or query value', async () => {
         const mockRequest = new Request(
            'http://localhost/api/test?email=jane%40example.com&token=query-secret',
            {
               headers: {
                  authorization: 'Bearer header-secret',
                  cookie: 'sb-access-token=cookie-secret',
               },
            },
         );
         await withApiGuard(mockEndpoint)(mockRequest, NO_ROUTE_CONTEXT);

         expect(loggedEvents()[0]).toMatchObject({ path: '/api/test' });
         expect(JSON.stringify(loggedEvents())).not.toMatch(
            /jane|query-secret|header-secret|cookie-secret/,
         );
      });
   });
});
