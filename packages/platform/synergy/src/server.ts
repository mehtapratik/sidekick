import 'server-only';

/**
 * Synergy's server entry point: its endpoints, the way any package makes an
 * endpoint that works with entities (defineEntityEndpoint), and the functions
 * providers call inside their transaction. server-only makes a browser bundle that imports it
 * fail to build (D199).
 */
export {
   decideEntityAvailability,
   getEntity,
   type EntityIndexRow,
   type GetEntityOptions,
   type LinkableEntity,
} from './commons/entities';
export { SynergyError } from './commons/errors';
export type { EntityAccess, SynergyContext } from './commons/context';
export {
   createSynergyContextWrapper,
   defineEntityEndpoint,
} from './commons/entity-endpoint';
export { identifyActor, type Actor } from './commons/actor';
export {
   buildLinkableTypeKey,
   buildLinkableTypes,
   type LinkableTypeServer,
   type LinkableTypes,
} from './commons/linkable-type';
export { toEntity } from './entity/commons/entity-response';
export {
   registerEntity,
   type RegisterEntityPayload,
} from './entity/register-entity';
export {
   saveEntityContent,
   type SaveEntityContentPayload,
} from './entity/save-entity-content';
export { readEntityEndpoint } from './entity/read-entity';
export { changeEntityStatusEndpoint } from './entity/change-entity-status';
export { deleteEntity, type DeleteEntityPayload } from './entity/delete-entity';
export { listEntityVersionsEndpoint } from './version-history/list-versions';
export { listRelationshipTypesEndpoint } from './relationship/list-relationship-types';
export { createRelationshipEndpoint } from './relationship/create-relationship/create-relationship';
export { readRelationshipEndpoint } from './relationship/read-relationship';
export { updateRelationshipEndpoint } from './relationship/update-relationship';
export { deleteRelationshipEndpoint } from './relationship/delete-relationship';
export { listRelationshipsEndpoint } from './relationship/list-relationships';
export { moveRelationshipSnapshotEndpoint } from './relationship/move-relationship-snapshot';
export {
   saveEntityRefs,
   type SaveEntityRefsPayload,
} from './relationship/save-entity-refs/save-entity-refs';
export { applyTagEndpoint } from './tag/apply-tag';
export { removeTagEndpoint } from './tag/remove-tag';
export { renameTagEndpoint } from './tag/rename-tag';
export { listTagsEndpoint } from './tag/list-tags';
