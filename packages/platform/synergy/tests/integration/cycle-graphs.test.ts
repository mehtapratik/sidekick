import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { getEntity } from '../../src/entities/repository/entities';
import { registerEntity } from '../../src/entity/register-entity';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { createUpdateRelationshipHandler } from '../../src/relationship/update-relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/shared/linkable-type';
import { signInAs } from '../helpers';

// Proves the two cycle graphs (D295) through the real guard, handlers and
// database, with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
]);

const owner = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
function post(body: object) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
function patch(id: string, body: object) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
   );
}

// A solo relationship of `type` from `fromId` to `toId`. `confirm` is only
// read for the first superseded-by link of an entity.
function link(fromId: string, toId: string, type: string) {
   return post({ id: randomUUID(), fromId, toId, type, confirm: true });
}

// A link that must be created; returns its id
async function createLink(
   fromId: string,
   toId: string,
   type: string,
): Promise<string> {
   const response = await link(fromId, toId, type);
   expect(response.status).toBe(201);
   return (await response.json()).id;
}

async function newNotes(count: number): Promise<string[]> {
   const ids = Array.from({ length: count }, () => randomUUID());
   await withRLS(owner, async (tx) => {
      for (const id of ids) {
         await registerEntity(tx, {
            id,
            provider: NOTES,
            type: 'note',
            displayName: 'A note',
            actor: { kind: 'human', id: owner },
         });
      }
   });
   return ids;
}

async function statusOf(id: string) {
   const entity = await withRLS(owner, (tx) =>
      getEntity(tx, id, { includeDeleted: true }),
   );
   return entity?.status;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'cycle-graphs-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a superseded-by link walks only superseded-by links', () => {
   it('supersedes an entity that its replacement derives from', async () => {
      const [pricingV1 = '', pricingV2 = ''] = await newNotes(2);
      await createLink(pricingV2, pricingV1, 'derived-from');

      const response = await link(pricingV1, pricingV2, 'superseded-by');

      expect(response.status).toBe(201);
      expect(await statusOf(pricingV1)).toBe('superseded');
   });

   it('answers cycle for a loop of three supersedes', async () => {
      const [a = '', b = '', c = ''] = await newNotes(3);
      await createLink(a, b, 'superseded-by');
      await createLink(b, c, 'superseded-by');

      const response = await link(c, a, 'superseded-by');

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'cycle' });
      expect(await statusOf(c)).toBe('active');
   });
});

describe('any other reference walks only the other references', () => {
   it('allows a reference back along a supersede', async () => {
      const [pricingV1 = '', pricingV2 = ''] = await newNotes(2);
      await createLink(pricingV1, pricingV2, 'superseded-by');

      const response = await link(pricingV2, pricingV1, 'derived-from');

      expect(response.status).toBe(201);
   });

   it('does not walk through a supersede in the middle of a path', async () => {
      const [a = '', b = '', c = ''] = await newNotes(3);
      await createLink(a, b, 'cites');
      await createLink(b, c, 'superseded-by');

      const response = await link(c, a, 'cites');

      expect(response.status).toBe(201);
   });

   it('allows a list and a new member back along supersedes', async () => {
      const [replacement = '', oldA = '', oldB = ''] = await newNotes(3);
      await createLink(oldA, replacement, 'superseded-by');
      await createLink(oldB, replacement, 'superseded-by');
      const listId = randomUUID();

      const list = await post({
         role: 'list',
         id: listId,
         fromId: replacement,
         type: 'cites',
         members: [{ id: randomUUID(), toId: oldA }],
      });
      const member = await post({
         role: 'member',
         id: randomUUID(),
         parentId: listId,
         toId: oldB,
      });

      expect([list.status, member.status]).toEqual([201, 201]);
   });

   it('allows a retype to a reference back along a supersede', async () => {
      const [pricingV1 = '', pricingV2 = ''] = await newNotes(2);
      await createLink(pricingV1, pricingV2, 'superseded-by');
      const related = await createLink(pricingV2, pricingV1, 'related-to');

      const response = await patch(related, { type: 'derived-from' });

      expect(response.status).toBe(200);
   });
});
