import 'server-only';

/**
 * Synergy's server entry point: the route handlers, and the functions providers
 * call inside their withRLS transaction. server-only makes a browser bundle that imports it
 * fail to build (D199).
 */
export {
   decideEntityAvailability,
   getEntity,
   type EntityIndexRow,
   type EntityRouteParams,
   type GetEntityOptions,
   type LinkableEntity,
} from './commons/entities';
export { createSynergyErrorResponse, SynergyError } from './commons/errors';
export { identifyActor, type Actor } from './commons/actor';
export {
   buildLinkableTypeKey,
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
export { createReadEntityHandler } from './entity/read-entity';
export { createChangeEntityStatusHandler } from './entity/change-entity-status';
export { deleteEntity, type DeleteEntityPayload } from './entity/delete-entity';
export { createListEntityVersionsHandler } from './version-history/list-versions';
export { listRelationshipTypesHandler } from './relationship/list-relationship-types';
export { createCreateRelationshipHandler } from './relationship/create-relationship/create-relationship';
export { createReadRelationshipHandler } from './relationship/read-relationship';
export { createUpdateRelationshipHandler } from './relationship/update-relationship';
export { deleteRelationshipHandler } from './relationship/delete-relationship';
export { createListRelationshipsHandler } from './relationship/list-relationships';
export { createMoveRelationshipSnapshotHandler } from './relationship/move-relationship-snapshot';
export {
   saveEntityRefs,
   type SaveEntityRefsPayload,
} from './relationship/save-entity-refs/save-entity-refs';
export { createApplyTagHandler } from './tag/apply-tag';
export { createRemoveTagHandler } from './tag/remove-tag';
export { renameTagHandler } from './tag/rename-tag';
export { listTagsHandler } from './tag/list-tags';
