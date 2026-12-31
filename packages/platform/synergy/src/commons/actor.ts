import { sql } from 'drizzle-orm';

import type { ApiCaller } from '@sidekick/core/api';

import type { ACTOR_KINDS } from './db-schema/columns';

type ActorKind = (typeof ACTOR_KINDS)[number];

/** The system writing on its own: it has no id */
interface SystemAsActor {
   kind: 'system';
   id?: never;
}

/** A human, agent or API key writing: each has an id */
interface NonSystemAsActor {
   kind: Exclude<ActorKind, 'system'>;
   /** The id of the user, agent or API key */
   id: string;
}

/** Who is writing. Mirrors the provenance CHECK: only the system has no id. */
export type Actor = SystemAsActor | NonSystemAsActor;

/** SQL for the user withRLS set. RLS's WITH CHECK refuses any other user_id anyway. */
export const currentUserId = sql`current_setting('app.current_user_id')::uuid`;

/** An actor as a row's actor_kind and actor_id store it */
export function toActorColumns(actor: Actor): {
   actorKind: ActorKind;
   actorId: string | null;
} {
   return {
      actorKind: actor.kind,
      actorId: actor.id ?? null,
   };
}

/**
 * Who Synergy records as the writer of a request: the signed-in human, or the
 * API key the request used.
 */
export function identifyActor(caller: ApiCaller): Actor {
   if (caller.kind === 'session') {
      return { kind: 'human', id: caller.userId };
   }

   return { kind: 'api_key', id: caller.keyId };
}
