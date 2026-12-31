import 'server-only';

/**
 * Synergy's server entry point: the repository providers call inside their
 * withRLS transaction. server-only makes a browser bundle that imports it
 * fail to build (D199).
 */
export {
   getEntity,
   type EntityIndexRow,
   type GetEntityOptions,
} from './entities/repository/entities';
export {
   registerEntity,
   type RegisterEntityPayload,
} from './entity/register-entity';
export {
   saveEntityContent,
   type SaveEntityContentPayload,
} from './entity/save-entity-content';
export { createSynergyErrorResponse } from './shared/api/error-response';
export { SynergyError } from './shared/repository/errors';
export { identifyActor } from './shared/api/actor';
export { toEntity } from './entity/commons/entity-response';
export { type EntityRouteParams } from './entities/api/entity';
export { createReadEntityHandler } from './entity/read-entity';
export { type Actor } from './shared/repository/actor';
export { createChangeEntityStatusHandler } from './entity/change-entity-status';
export { createListEntityVersionsHandler } from './version-history/list-versions';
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
export { deleteEntity, type DeleteEntityPayload } from './entity/delete-entity';
export { createApplyTagHandler } from './tag/apply-tag';
export { createRemoveTagHandler } from './tag/remove-tag';
export { listTagsHandler } from './tag/list-tags';
export { renameTagHandler } from './tag/rename-tag';
