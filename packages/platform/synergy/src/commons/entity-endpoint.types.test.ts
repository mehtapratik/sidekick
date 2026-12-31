import { describe, expect, it } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';

import { defineEntityEndpoint } from './entity-endpoint';

// This check runs when the package type-checks: the @ts-expect-error fails the
// typecheck if the line below it ever compiles.
describe('the types of an entity endpoint', () => {
   it('needs withSynergyContext before withApiGuard', () => {
      const endpoint = defineEntityEndpoint({
         handle: async ({ context }) => context.userId,
      });

      // @ts-expect-error the guard gives no SynergyContext: withSynergyContext makes it
      withApiGuard(endpoint);

      expect(endpoint).toBeDefined();
   });
});
