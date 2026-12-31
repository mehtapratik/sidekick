import { defineEndpoint, withApiGuard } from '@sidekick/core/api';

/** Health check for a signed-in caller: answers `{ status: 'ok' }` */
const healthEndpoint = defineEndpoint({
   async handle(): Promise<{ status: 'ok' }> {
      return { status: 'ok' };
   },
});

export const GET = withApiGuard(healthEndpoint);
