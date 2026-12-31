import type { SynergyContext } from './commons/context';
import type { EntityIndexRow } from './commons/entities';
import {
   saveEntityContent,
   type SaveEntityContentPayload,
} from './entity/save-entity-content';
import {
   saveEntityRefs,
   type EntityRefsToSave,
} from './relationship/save-entity-refs/save-entity-refs';

/** What saveEntity needs to save an edit */
export interface SaveEntityPayload extends SaveEntityContentPayload {
   /**
    * What the content refers to now, with the relationships this save makes,
    * or `'none'` for an entity without rich text. Required, so that a feature
    * cannot store a text and forget its links (D337). A type that gets rich
    * text later changes `'none'` to its extracted refs in the same change: an
    * entity saved with `'none'` keeps the relationships it had.
    */
   refs: EntityRefsToSave | 'none';
}

/**
 * Saves an edit to an entity: checks `contentSeq` and bumps the revision or
 * version (saveEntityContent), then brings its relationships in line with what
 * the content refers to (saveEntityRefs), in the endpoint's transaction
 * (D337). A feature calls it from its save endpoint, then updates its own row:
 *
 * ```ts
 * const entity = await saveEntity(context, {
 *    id,
 *    baselineContentSeq,
 *    bump,
 *    changeNote,
 *    displayName: title,
 *    title,
 *    refs: toRefsToSave(request), // a task writes 'none'
 * });
 * ```
 *
 * Throws what saveEntityContent and saveEntityRefs throw, such as
 * SynergyError `stale_content` or `save_conflict`.
 * @param context The endpoint's SynergyContext (D335)
 * @param payload The save's baseline, bump, names and refs
 * @returns The entity's index row after the save
 */
export async function saveEntity(
   context: SynergyContext,
   { refs, ...content }: SaveEntityPayload,
): Promise<EntityIndexRow> {
   const entity = await saveEntityContent(context, content);

   if (refs !== 'none') {
      await saveEntityRefs(context, {
         entityId: content.id,
         refs,
         isNewVersion: content.bump === 'version',
      });
   }

   return entity;
}
