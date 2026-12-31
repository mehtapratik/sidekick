import 'server-only';

/**
 * Synergy's server entry point: the repository providers call inside their
 * withRLS transaction. server-only makes a browser bundle that imports it
 * fail to build (D199).
 */
export {
   getEntity,
   registerEntity,
   saveEntityContent,
   type EntityIndexRow,
   type GetEntityOptions,
   type RegisterEntityPayload,
   type SaveEntityContentPayload,
} from './entities/repository/entities';
export { createSynergyErrorResponse } from './shared/api/error-response';
export { SynergyError } from './shared/repository/errors';
export { identifyActor } from './shared/api/actor';
export { toEntity, type EntityRouteParams } from './entities/api/entity';
export { createReadEntityHandler } from './entities/api/read-entity';
export { type Actor } from './shared/repository/actor';
export { createChangeEntityStatusHandler } from './entities/api/change-entity-status';
export { createListEntityVersionsHandler } from './entities/api/list-versions';
export { listRelationshipTypesHandler } from './relationships/api/list-relationship-types';
export {
   buildLinkableTypeKey,
   type LinkableTypeServer,
   type LinkableTypes,
} from './shared/linkable-type';
export {
   decideEntityAvailability,
   type LinkableEntity,
} from './entities/repository/entity-availability';
export { createCreateRelationshipHandler } from './relationships/api/create-relationship';
export { createUpdateRelationshipHandler } from './relationships/api/update-relationship';
export { deleteRelationshipHandler } from './relationships/api/delete-relationship';
export { createListRelationshipsHandler } from './relationships/api/list-relationships';
export { createMoveRelationshipSnapshotHandler } from './relationships/api/move-relationship-snapshot';
export { createReadRelationshipHandler } from './relationships/api/read-relationship';
export {
   saveEntityRefs,
   type SaveEntityRefsPayload,
} from './entity-refs/repository/entity-refs';
export {
   deleteEntity,
   type DeleteEntityPayload,
} from './entities/repository/entity-deletion';
export { createApplyTagHandler } from './tags/api/apply-tag';
export { createRemoveTagHandler } from './tags/api/remove-tag';
export { listTagsHandler } from './tags/api/list-tags';
export { renameTagHandler } from './tags/api/rename-tag';
