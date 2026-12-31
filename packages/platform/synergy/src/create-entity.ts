import { createOrReplay } from '@sidekick/core/api';

import type { SynergyContext } from './commons/context';
import type { EntityIndexRow } from './commons/entities';
import {
   registerEntity,
   type RegisterEntityPayload,
} from './entity/register-entity';
import {
   saveEntityRefs,
   type EntityRefsToSave,
} from './relationship/save-entity-refs/save-entity-refs';

/** What createEntity needs to create an entity together with the feature's own row */
export interface CreateEntityPayload<Row> extends RegisterEntityPayload {
   /** Reads the feature's row for the client's id, or `undefined` if there is none */
   find: () => Promise<Row | undefined>;
   /** Whether the row found is what this request would create; when it is not, the create answers 409 `id_in_use` */
   matches: (existing: Row) => boolean;
   /**
    * What the content refers to, with the relationships this create makes, or
    * `'none'` for an entity without rich text. Required, so that a feature
    * cannot store a text and forget its links (D337). A type that gets rich
    * text later changes `'none'` to its extracted refs in the same change: an
    * entity saved with `'none'` keeps the relationships it had.
    */
   refs: EntityRefsToSave | 'none';
   /** Inserts the feature's own row. Runs only for a new entity, after Synergy registered it. */
   insert: (entity: EntityIndexRow) => Promise<Row>;
}

/**
 * Creates an entity: registers it in Synergy, lets the feature insert its own
 * row, and saves what its content refers to, all in the endpoint's transaction
 * (D337). The notes package calls it from its create endpoint:
 *
 * ```ts
 * const { id, title, body } = request;
 *
 * return createEntity(context, {
 *    id,
 *    provider: FEATURE_KEY,
 *    type: ENTITY_TYPE.NOTE,
 *    displayName: title,
 *    title,
 *    refs: toRefsToSave(request), // a task passes 'none'
 *    find: () => findNote(context.tx, id),
 *    matches: (stored) =>
 *       stored.title === title && isDeepStrictEqual(stored.body, body),
 *    insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
 * });
 * ```
 *
 * Safe to repeat (D272): a repeated id gives the stored row when `matches`
 * says it is the same, and throws `id_in_use` when it is not. The refs are
 * saved also for a replay, because two texts can be equal while the
 * relationships they create differ: saveEntityRefs compares them.
 * @param context The endpoint's SynergyContext (D335)
 * @param payload The entity's names, its refs, and how to find, compare and insert the feature's row
 * @returns The feature's row, new or stored
 */
export async function createEntity<Row>(
   context: SynergyContext,
   payload: CreateEntityPayload<Row>,
): Promise<Row> {
   const { refs, find, matches, insert, ...registration } = payload;

   const row = await createOrReplay({
      find,
      matches,
      create: async () => insert(await registerEntity(context, registration)),
   });

   if (refs !== 'none') {
      await saveEntityRefs(context, {
         entityId: registration.id,
         refs,
         isNewVersion: false,
      });
   }

   return row;
}
