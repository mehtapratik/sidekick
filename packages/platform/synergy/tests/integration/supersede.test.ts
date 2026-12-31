import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { getEntity } from '../../src/entities/repository/entities';
import { registerEntity } from '../../src/entity/register-entity';
import { createCreateRelationshipHandler } from '../../src/relationship/create-relationship/create-relationship';
import { deleteRelationshipHandler } from '../../src/relationship/delete-relationship';
import { createUpdateRelationshipHandler } from '../../src/relationship/update-relationship';
import { supersedeConfirmationBodySchema } from '../../src/shared/contracts/errors';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/shared/linkable-type';
import { signInAs } from '../helpers';

// Proves supersede end to end: the real guard, handler and database, with
// only the Supabase session faked (see signInAs).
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

const DELETE = withApiGuard(deleteRelationshipHandler, { lockUser: true });
function remove(id: string) {
   return DELETE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'DELETE',
      }),
      { params: Promise.resolve({ id }) },
   );
}

// The same guard options as apps/app's route file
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

// A solo relationship of `type` from `fromId` to `toId`
function link(fromId: string, toId: string, type: string, confirm?: boolean) {
   return post({ id: randomUUID(), fromId, toId, type, confirm });
}

function supersede(oldId: string, newId: string, confirm?: boolean) {
   return link(oldId, newId, 'superseded-by', confirm);
}

async function newNote(): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider: NOTES,
         type: 'note',
         displayName: 'A note',
         actor: { kind: 'human', id: owner },
      }),
   );
   return id;
}

// A confirmed superseded-by link; returns its id. `confirm` is ignored once
// the old entity is superseded, so every link can send it.
async function createSupersede(oldId: string, newId: string): Promise<string> {
   const response = await supersede(oldId, newId, true);
   expect(response.status).toBe(201);
   return (await response.json()).id;
}

async function statusOf(id: string) {
   const entity = await withRLS(owner, (tx) =>
      getEntity(tx, id, { includeDeleted: true }),
   );
   return entity?.status;
}

async function countLinksFrom(id: string): Promise<number> {
   const rows = await testAdminDb`
      SELECT id FROM relationships WHERE from_id = ${id}
   `;
   return rows.length;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'supersede-owner@example.com')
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

describe('the first superseded-by link', () => {
   it('asks for confirmation with the number of entities that reference the old one, and writes nothing', async () => {
      const [oldNote, replacement, a, b, c, d] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
         newNote(),
         newNote(),
         newNote(),
      ]);
      // Counted: a (twice, counts once) and b. Not counted: c's association
      // and d's deleted reference.
      await link(a, oldNote, 'cites');
      await link(a, oldNote, 'derived-from');
      await link(b, oldNote, 'cites');
      await link(c, oldNote, 'violates');
      await link(d, oldNote, 'cites');
      await testAdminDb`
         UPDATE relationships SET deleted_at = now(), deletion_batch_id = gen_random_uuid()
         WHERE from_id = ${d}
      `;

      const response = await supersede(oldNote, replacement);

      expect(response.status).toBe(409);
      expect(
         supersedeConfirmationBodySchema.parse(await response.json()),
      ).toEqual({ code: 'confirmation_required', referencedBy: 2 });
      expect(await countLinksFrom(oldNote)).toBe(0);
      expect(await statusOf(oldNote)).toBe('active');
   });

   it('asks for an entity nobody references, with referencedBy 0', async () => {
      const response = await supersede(await newNote(), await newNote());

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
         code: 'confirmation_required',
         referencedBy: 0,
      });
   });

   it('creates the link with confirm and marks the old entity superseded, in one transaction', async () => {
      const [oldNote, replacement] = await Promise.all([newNote(), newNote()]);

      const response = await supersede(oldNote, replacement, true);
      const { id } = await response.json();

      expect(response.status).toBe(201);
      expect(await statusOf(oldNote)).toBe('superseded');
      const events = await testAdminDb`
         SELECT kind, xact_id FROM outbox
         WHERE subject_id IN (${id}, ${oldNote}) AND kind <> 'entity.created'
         ORDER BY xact_id, id
      `;
      expect(events.map((event) => event.kind)).toEqual([
         'relationship.created',
         'entity.status_changed',
      ]);
      expect(events[0]?.xact_id).toBe(events[1]?.xact_id);
   });
});

describe('a later superseded-by link', () => {
   it('needs no confirmation and records no second status change', async () => {
      const [oldNote, first, second] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
      ]);
      await createSupersede(oldNote, first);

      const response = await supersede(oldNote, second);

      expect(response.status).toBe(201);
      expect(await statusOf(oldNote)).toBe('superseded');
      const statusChanges = await testAdminDb`
         SELECT id FROM outbox
         WHERE subject_id = ${oldNote} AND kind = 'entity.status_changed'
      `;
      expect(statusChanges).toHaveLength(1);
   });
});

describe('a superseded-by list', () => {
   it('is refused before anything is read: supersede is solo only', async () => {
      const [oldNote, replacement] = await Promise.all([newNote(), newNote()]);

      const response = await post({
         role: 'list',
         id: randomUUID(),
         fromId: oldNote,
         type: 'superseded-by',
         members: [{ id: randomUUID(), toId: replacement }],
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
         code: 'validation_failed',
      });
   });
});

describe('removing a superseded-by link', () => {
   it('keeps the entity superseded while another link is live, and marks it active with the last', async () => {
      const [oldNote, first, second] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
      ]);
      const firstLink = await createSupersede(oldNote, first);
      const secondLink = await createSupersede(oldNote, second);

      await remove(firstLink);
      const afterFirst = await statusOf(oldNote);
      await remove(secondLink);

      expect(afterFirst).toBe('superseded');
      expect(await statusOf(oldNote)).toBe('active');
   });

   it('marks the entity active when the last link is detached by PATCH, in one transaction', async () => {
      const [oldNote, replacement] = await Promise.all([newNote(), newNote()]);
      const supersedeLink = await createSupersede(oldNote, replacement);

      const response = await patch(supersedeLink, { attached: false });

      expect(response.status).toBe(200);
      expect(await statusOf(oldNote)).toBe('active');
      const events = await testAdminDb`
         SELECT xact_id FROM outbox
         WHERE (subject_id = ${supersedeLink} AND kind = 'relationship.deleted')
            OR (
               subject_id = ${oldNote}
               AND kind = 'entity.status_changed'
               AND payload->>'to' = 'active'
            )
      `;
      expect(events).toHaveLength(2);
      expect(events[0]?.xact_id).toBe(events[1]?.xact_id);
   });
});

describe('retyping', () => {
   it('refuses a retype to or from superseded-by with type_fixed, and allows a label', async () => {
      const [oldNote, replacement, other] = await Promise.all([
         newNote(),
         newNote(),
         newNote(),
      ]);
      const supersedeLink = await createSupersede(oldNote, replacement);
      const cites = await (await link(other, replacement, 'cites')).json();

      const toSupersede = await patch(cites.id, { type: 'superseded-by' });
      const fromSupersede = await patch(supersedeLink, { type: 'cites' });
      const label = await patch(supersedeLink, { label: 'see v2' });

      expect([toSupersede.status, fromSupersede.status, label.status]).toEqual([
         422, 422, 200,
      ]);
      expect(await toSupersede.json()).toEqual({ code: 'type_fixed' });
      expect(await statusOf(other)).toBe('active');
      expect(await statusOf(oldNote)).toBe('superseded');
   });
});

describe('a supersede loop', () => {
   it('is refused with cycle, before any confirmation is asked', async () => {
      const [noteA, noteB] = await Promise.all([newNote(), newNote()]);
      await createSupersede(noteA, noteB);

      const unconfirmed = await supersede(noteB, noteA);
      const confirmed = await supersede(noteB, noteA, true);

      expect([unconfirmed.status, confirmed.status]).toEqual([409, 409]);
      expect(await unconfirmed.json()).toEqual({ code: 'cycle' });
      expect(await confirmed.json()).toEqual({ code: 'cycle' });
      expect(await statusOf(noteB)).toBe('active');
   });
});
