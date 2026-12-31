import {
   defineEndpoint,
   mapEndpointContext,
   type ApiContext,
   type Endpoint,
   type EndpointDefinition,
} from '@sidekick/core/api';

import { identifyActor } from './actor';
import type { SynergyContext } from './context';
import { buildLinkableTypes, type LinkableTypeServer } from './linkable-type';

/**
 * Makes an endpoint that works with entities, in any package (D333). Its
 * `handle` gets a SynergyContext: the transaction, the user, the actor, the
 * linkable types and the caller's enabled features. A route file gives it to
 * withApiGuard through the registry's `withSynergyContext`.
 * @param definition The schemas, the status, the ETag, and the work (see defineEndpoint)
 * @returns The endpoint, for `withSynergyContext`
 */
export function defineEntityEndpoint<
   Params = undefined,
   Query = undefined,
   Body = undefined,
>(
   definition: EndpointDefinition<SynergyContext, Params, Query, Body>,
): Endpoint<SynergyContext> {
   return defineEndpoint(definition);
}

/**
 * Creates `withSynergyContext`, which gives an entity endpoint its context, for
 * one set of linkable types. The features registry calls it once for the app,
 * because only the registry knows every type (D200).
 * @param registrations Every package's linkable types
 * @returns The wrapper that turns an entity endpoint into one withApiGuard takes
 */
export function createSynergyContextWrapper(
   registrations: ReadonlyArray<LinkableTypeServer>,
): (endpoint: Endpoint<SynergyContext>) => Endpoint<ApiContext> {
   const linkableTypes = buildLinkableTypes(registrations);

   return function withSynergyContext(endpoint) {
      return mapEndpointContext(
         endpoint,
         async ({ tx, caller, readEnabledFeatures }: ApiContext) => ({
            tx,
            userId: caller.userId,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
      );
   };
}
