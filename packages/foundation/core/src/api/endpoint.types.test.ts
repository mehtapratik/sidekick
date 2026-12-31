import { describe, expect, it } from 'vitest';

import { defineEndpoint } from './endpoint';
import { withApiGuard, type ApiContext } from './guard';

// These checks run when the package type-checks: each @ts-expect-error fails
// the typecheck if the line below it ever compiles.
describe('the types of an endpoint', () => {
   it('refuses what must not compile', () => {
      // @ts-expect-error a plain function is not an endpoint: only defineEndpoint makes one
      withApiGuard(async () => Response.json({ ok: true }));

      defineEndpoint<ApiContext>({
         // @ts-expect-error a part without a schema is `undefined`, so it has no `id`
         handle: async ({ params }) => params.id,
      });

      defineEndpoint<ApiContext>({
         // @ts-expect-error a success never answers with an error status
         status: 404,
         handle: async () => undefined,
      });

      expect(true).toBe(true);
   });
});
