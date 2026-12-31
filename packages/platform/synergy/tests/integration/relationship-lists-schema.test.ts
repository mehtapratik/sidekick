import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAuthDb } from '@sidekick/test-utils/db';

import { registerEntity } from '../../src/entity/register-entity';
import { relationships } from '../../src/relationship/db-schema/relationships';
import { withTestContext } from '../helpers';

// The database alone refuses a bad list row: these tests write rows as
// app_runtime, with no API in between, and read the constraint's name off the
// error (Drizzle wraps the Postgres error as its `cause`).
const testAuthDb = createTestAuthDb();

const owner = randomUUID();

type NewRow = typeof relationships.$inferInsert;

function refusedBy(constraintName: string) {
   return {
      cause: expect.objectContaining({ constraint_name: constraintName }),
   };
}

async function registerNewEntity() {
   const id = randomUUID();
   await withTestContext(owner, (context) =>
      registerEntity(context, {
         id,
         provider: 'sandbox-notes',
         type: 'note',
         displayName: 'an entity',
      }),
   );
   return id;
}

// Inserts one row with the columns every row needs; a test names only what it is about
function insertRow(row: Pick<NewRow, 'role' | 'fromId'> & Partial<NewRow>) {
   const id = row.id ?? randomUUID();
   return withRLS(owner, async (tx) => {
      await tx.insert(relationships).values({
         type: 'cites',
         userId: owner,
         attached: true,
         actorKind: 'human',
         actorId: owner,
         ...row,
         id,
      });
      return id;
   });
}

// A solo or a member points at a target, so it carries that target's snapshot
function pointAt(toId: string) {
   return { toId, toVersion: 1, toRevision: 0 };
}

// A list of `cites` from a fresh note, and a target to point members at
async function insertList() {
   const fromId = await registerNewEntity();
   const toId = await registerNewEntity();
   const listId = await insertRow({ role: 'list', fromId });
   return { fromId, toId, listId };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'lists-schema-owner@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
});

describe('relationships table: lists and members', () => {
   it('accepts a list with members and sorts their positions by bytes', async () => {
      const { fromId, toId, listId } = await insertList();
      const insertMember = (position: string) =>
         insertRow({
            role: 'member',
            fromId,
            parentId: listId,
            position,
            ...pointAt(toId),
         });

      // 'Zz' is the key before 'a0'; the default collation would put it last
      const first = await insertMember('a1');
      const second = await insertMember('a0');
      const third = await insertMember('Zz');

      const members = await withRLS(owner, (tx) =>
         tx
            .select({ id: relationships.id })
            .from(relationships)
            .where(eq(relationships.parentId, listId))
            .orderBy(asc(relationships.position)),
      );
      expect(members.map((member) => member.id)).toEqual([
         third,
         second,
         first,
      ]);
   });

   it('refuses a member whose parent is a member', async () => {
      const { fromId, toId, listId } = await insertList();
      const memberId = await insertRow({
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      });

      await expect(
         insertRow({
            role: 'member',
            fromId,
            parentId: memberId,
            position: 'a0',
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_parent_fk'));
   });

   it('refuses a member with another from or another type than its list', async () => {
      const { fromId, toId, listId } = await insertList();
      const otherFromId = await registerNewEntity();
      const member = {
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      } as const;

      await expect(
         insertRow({ ...member, fromId: otherFromId }),
      ).rejects.toMatchObject(refusedBy('relationships_parent_fk'));
      await expect(
         insertRow({ ...member, type: 'violates' }),
      ).rejects.toMatchObject(refusedBy('relationships_parent_fk'));
   });

   it('refuses a list with a target, and a solo or a member without one', async () => {
      const { fromId, toId, listId } = await insertList();

      await expect(
         insertRow({ role: 'list', fromId, ...pointAt(toId) }),
      ).rejects.toMatchObject(refusedBy('relationships_target_check'));
      await expect(insertRow({ role: 'solo', fromId })).rejects.toMatchObject(
         refusedBy('relationships_target_check'),
      );
      await expect(
         insertRow({
            role: 'member',
            fromId,
            parentId: listId,
            position: 'a0',
         }),
      ).rejects.toMatchObject(refusedBy('relationships_target_check'));
   });

   it('refuses a member without a parent or a position, and a solo with either', async () => {
      const { fromId, toId, listId } = await insertList();

      await expect(
         insertRow({
            role: 'member',
            fromId,
            position: 'a0',
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_member_check'));
      await expect(
         insertRow({
            role: 'member',
            fromId,
            parentId: listId,
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_member_check'));
      await expect(
         insertRow({
            role: 'solo',
            fromId,
            position: 'a0',
            ...pointAt(toId),
         }),
      ).rejects.toMatchObject(refusedBy('relationships_member_check'));
   });

   it('refuses two live members at one position, but a tombstone may share it', async () => {
      const { fromId, toId, listId } = await insertList();
      const member = {
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      } as const;
      await insertRow(member);

      await expect(insertRow(member)).rejects.toMatchObject(
         refusedBy('relationships_parent_position_idx'),
      );
      await expect(
         insertRow({ ...member, deletedAt: new Date() }),
      ).resolves.toBeTypeOf('string');
   });

   it('refuses a type change on a member, and on a list that has members', async () => {
      const { fromId, toId, listId } = await insertList();
      const memberId = await insertRow({
         role: 'member',
         fromId,
         parentId: listId,
         position: 'a0',
         ...pointAt(toId),
      });
      const changeType = (id: string) =>
         withRLS(owner, (tx) =>
            tx
               .update(relationships)
               .set({ type: 'violates' })
               .where(eq(relationships.id, id)),
         );

      await expect(changeType(memberId)).rejects.toMatchObject(
         refusedBy('relationships_parent_fk'),
      );
      await expect(changeType(listId)).rejects.toMatchObject(
         refusedBy('relationships_parent_fk'),
      );
   });
});

describe('relationships table: anchors', () => {
   it('accepts an anchor on a solo, and the version that removed it', async () => {
      const fromId = await registerNewEntity();
      const toId = await registerNewEntity();
      const anchored: Parameters<typeof insertRow>[0] = {
         role: 'solo',
         fromId,
         ...pointAt(toId),
         anchoredText: 'ships in May',
      };

      await insertRow(anchored);
      await insertRow({ ...anchored, anchorRemovedInVersion: 2 });
   });

   it('refuses an anchor on a list, and a removed version without an anchor', async () => {
      const fromId = await registerNewEntity();
      const toId = await registerNewEntity();

      await expect(
         insertRow({ role: 'list', fromId, anchoredText: 'ships in May' }),
      ).rejects.toMatchObject(refusedBy('relationships_anchor_check'));
      await expect(
         insertRow({
            role: 'solo',
            fromId,
            ...pointAt(toId),
            anchorRemovedInVersion: 2,
         }),
      ).rejects.toMatchObject(refusedBy('relationships_anchor_check'));
   });
});
