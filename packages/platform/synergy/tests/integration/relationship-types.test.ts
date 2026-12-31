import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import {
   relationshipTypeSchema,
   type RelationshipType,
} from '../../src/relationship/commons/contracts/relationship-type';
import { relationshipTypes } from '../../src/relationship/db-schema/relationship-types';
import { listRelationshipTypesEndpoint } from '../../src/relationship/list-relationship-types';
import { signInAs, withSynergyContext } from '../helpers';

// Proves GET /api/synergy/relationship-types end to end: the real guard, handler
// and database, with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();

const user = randomUUID();

// The same guard options as apps/app's route file: none
const GET = withApiGuard(withSynergyContext(listRelationshipTypesEndpoint));

async function list(): Promise<RelationshipType[]> {
   const response = await GET(
      new Request('http://localhost/api/synergy/relationship-types'),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(200);
   return relationshipTypeSchema.array().parse(await response.json());
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${user}, 'user@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
});

describe('GET /api/synergy/relationship-types', () => {
   it('returns the 13 seeded types with their kinds, sorted by source key', async () => {
      signInAs(user);
      const types = await list();

      expect(types).toHaveLength(13);
      expect(types.map(({ sourceKey }) => sourceKey)).toEqual(
         types.map(({ sourceKey }) => sourceKey).sort(),
      );
      expect(types.filter(({ kind }) => kind === 'reference')).toHaveLength(6);
      expect(types.filter(({ kind }) => kind === 'association')).toHaveLength(
         7,
      );
      expect(types.find(({ sourceKey }) => sourceKey === 'violates')).toEqual({
         sourceKey: 'violates',
         targetKey: 'violated-by',
         kind: 'association',
         status: 'active',
         isSystem: false,
      });
   });

   it('makes untyped an association (D325)', async () => {
      signInAs(user);
      const untyped = (await list()).find(
         ({ sourceKey }) => sourceKey === 'untyped',
      );

      expect(untyped?.kind).toBe('association');
   });

   it('marks untyped and superseded-by as the only system rows', async () => {
      signInAs(user);
      const system = (await list())
         .filter(({ isSystem }) => isSystem)
         .map(({ sourceKey }) => sourceKey);

      expect(system.sort()).toEqual(['superseded-by', 'untyped']);
   });
});

describe('relationship_types as app_runtime', () => {
   it.each([
      [
         'insert',
         (tx: Parameters<Parameters<typeof withRLS>[1]>[0]) =>
            tx.insert(relationshipTypes).values({
               sourceKey: 'made-up',
               targetKey: 'made-up-by',
               kind: 'reference',
            }),
      ],
      [
         'update',
         (tx: Parameters<Parameters<typeof withRLS>[1]>[0]) =>
            tx.update(relationshipTypes).set({ status: 'deprecated' }),
      ],
      [
         'delete',
         (tx: Parameters<Parameters<typeof withRLS>[1]>[0]) =>
            tx.delete(relationshipTypes),
      ],
   ])('cannot %s a row', async (_operation, write) => {
      await expect(withRLS(user, write)).rejects.toMatchObject({
         cause: expect.objectContaining({
            message: 'permission denied for table relationship_types',
         }),
      });
   });
});
