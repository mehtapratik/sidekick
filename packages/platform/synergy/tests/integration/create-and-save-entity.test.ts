import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { getEntity } from '../../src/commons/entities';
import { createEntity } from '../../src/create-entity';
import { NOTES, withTestContext } from '../helpers';

// createEntity, the call a feature makes to create an entity with its own row
// (D337). Everything else about a create and a save is proved through the
// endpoints of the notes and tasks packages.

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();

beforeAll(async () => {
   await testAuthDb`INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'owner@example.com')`;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

function readEntity(id: string) {
   return withRLS(owner, (tx) => getEntity(tx, id, { includeDeleted: true }));
}

describe('createEntity', () => {
   it('leaves no entity when the feature insert throws', async () => {
      const id = randomUUID();

      await expect(
         withTestContext(owner, (context) =>
            createEntity(context, {
               id,
               provider: NOTES,
               type: 'note',
               displayName: 'A note',
               refs: 'none',
               find: async () => undefined,
               matches: () => false,
               insert: async () => {
                  throw new Error('the feature row failed');
               },
            }),
         ),
      ).rejects.toThrow('the feature row failed');

      expect(await readEntity(id)).toBeUndefined();
   });
});
