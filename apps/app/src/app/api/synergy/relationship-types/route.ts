import { withApiGuard } from '@sidekick/core/api';
import { listRelationshipTypesHandler } from '@sidekick/synergy/server';

/** Lists the relationship-type vocabulary (see listRelationshipTypesHandler) */
export const GET = withApiGuard(listRelationshipTypesHandler);
