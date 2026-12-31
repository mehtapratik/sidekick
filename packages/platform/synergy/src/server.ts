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
} from './repository/entities';
export { createSynergyErrorResponse } from './api/error-response';
export { SynergyError } from './repository/errors';
export { identifyActor } from './api/actor';
export { toEntity, type EntityRouteParams } from './api/entity';
export { createReadEntityHandler } from './api/read-entity';
export { type Actor } from './repository/actor';
export { createChangeEntityStatusHandler } from './api/change-entity-status';
export { createListEntityVersionsHandler } from './api/list-versions';
export { listRelationshipTypesHandler } from './api/list-relationship-types';
export {
   buildLinkableTypeKey,
   type LinkableTypeServer,
   type LinkableTypes,
} from './registration/linkable-type';
export {
   decideEntityAvailability,
   type LinkableEntity,
} from './api/entity-availability';
export { createCreateRelationshipHandler } from './api/create-relationship';
export { createUpdateRelationshipHandler } from './api/update-relationship';
export { deleteRelationshipHandler } from './api/delete-relationship';
export { createListRelationshipsHandler } from './api/list-relationships';
export { createMoveRelationshipSnapshotHandler } from './api/move-relationship-snapshot';
export { createReadRelationshipHandler } from './api/read-relationship';
export {
   saveEntityRefs,
   type SaveEntityRefsPayload,
} from './repository/entity-refs';
export {
   deleteEntity,
   type DeleteEntityPayload,
} from './repository/entity-deletion';
export { createApplyTagHandler } from './api/apply-tag';
export { createRemoveTagHandler } from './api/remove-tag';
export { listTagsHandler } from './api/list-tags';
export { renameTagHandler } from './api/rename-tag';
