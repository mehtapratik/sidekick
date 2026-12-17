import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { SYNERGY_ERROR_CODE } from '../../src/contracts/errors';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import {
   addListMember,
   createRelationship,
   createRelationshipList,
   getRelationship,
   listMembers,
   listOutgoingReferences,
} from '../../src/repository/relationships';

// Proves the repository's list functions as a provider's route calls them:
// through withRLS as app_runtime, with no HTTP layer in between. A thrown
// error rolls the transaction back (D268), so "nothing is written" is read
// back with a second transaction.
const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, type: 'task', entitlement: TASKS },
   ],
]);

const owner = randomUUID();
const actor = { kind: 'human', id: owner } as const;

async function newEntity(provider = NOTES, type = 'note'): Promise<string> {
   const id = randomUUID();
   await withRLS(owner, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor,
      }),
   );
   return id;
}

// A list of `cites` unless the test says another type, from `fromId` to each target
function createList(
   fromId: string,
   toIds: string[],
   options: {
      id?: string;
      type?: string;
      memberIds?: string[];
      enabledFeatures?: string[];
   } = {},
) {
   const { id = randomUUID(), type = 'cites', memberIds = [] } = options;
   return withRLS(owner, (tx) =>
      createRelationshipList(tx, {
         id,
         fromId,
         type,
         members: toIds.map((toId, index) => ({
            id: memberIds[index] ?? randomUUID(),
            toId,
         })),
         actor,
         linkableTypes: LINKABLE_TYPES,
         enabledFeatures: options.enabledFeatures ?? [NOTES, TASKS],
      }),
   );
}

// Adds one member to a list as the owner
function addMember(
   parentId: string,
   toId: string,
   options: {
      id?: string;
      after?: string | null;
      enabledFeatures?: string[];
   } = {},
) {
   return withRLS(owner, (tx) =>
      addListMember(tx, {
         id: options.id ?? randomUUID(),
         parentId,
         toId,
         after: options.after,
         actor,
         linkableTypes: LINKABLE_TYPES,
         enabledFeatures: options.enabledFeatures ?? [NOTES, TASKS],
      }),
   );
}

// The list's members as target ids, in position order
async function readTargets(listId: string): Promise<string[]> {
   const members = await withRLS(owner, (tx) => listMembers(tx, listId));
   return members.map((member) => member.toId);
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'lists-owner@example.com')
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('createRelationshipList', () => {
   it('creates a list and its members in order, each a complete edge', async () => {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const id = randomUUID();

      const created = await createList(note, targets, { id });

      expect(created.list).toMatchObject({
         id,
         role: 'list',
         fromId: note,
         toId: null,
         type: 'cites',
         attached: true,
      });
      // The order of the request is the order of the positions
      expect(created.members.map((member) => member.toId)).toEqual(targets);
      expect(created.members).toEqual(
         await withRLS(owner, (tx) => listMembers(tx, id)),
      );
      for (const member of created.members) {
         expect(member).toMatchObject({
            role: 'member',
            fromId: note,
            type: 'cites',
            parentId: id,
            toVersion: 1,
            toRevision: 0,
         });
      }
   });

   it('records one relationship.created per row, the list first', async () => {
      const note = await newEntity();
      const created = await createList(note, [
         await newEntity(),
         await newEntity(),
      ]);

      const events = await testAdminDb`
         SELECT subject_id FROM outbox
         WHERE kind = 'relationship.created'
            AND subject_id IN ${testAdminDb([created.list.id, ...created.members.map((member) => member.id)])}
         ORDER BY id
      `;

      expect(events.map((event) => event.subject_id)).toEqual([
         created.list.id,
         ...created.members.map((member) => member.id),
      ]);
   });

   it('refuses a member whose target would close a loop, and writes nothing', async () => {
      const a = await newEntity();
      const b = await newEntity();
      // b already points at a, so a -> b would close a loop
      await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: b,
            toId: a,
            type: 'cites',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );
      const id = randomUUID();
      const memberId = randomUUID();

      await expect(
         createList(a, [await newEntity(), b], { id, memberIds: [memberId] }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.CYCLE });

      expect(await withRLS(owner, (tx) => getRelationship(tx, id))).toBe(
         undefined,
      );
      expect(await withRLS(owner, (tx) => listMembers(tx, id))).toEqual([]);
   });

   it('lets an association list loop: only a reference closes one', async () => {
      const a = await newEntity();
      const b = await newEntity();
      await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: b,
            toId: a,
            type: 'related-to',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      const created = await createList(a, [b], { type: 'related-to' });

      expect(created.members).toHaveLength(1);
   });

   it('answers locked for a target of a type the caller lacks, and writes nothing', async () => {
      const note = await newEntity();
      const task = await newEntity(TASKS, 'task');
      const id = randomUUID();

      await expect(
         createList(note, [await newEntity(), task], {
            id,
            enabledFeatures: [NOTES],
         }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.LOCKED });

      expect(await withRLS(owner, (tx) => getRelationship(tx, id))).toBe(
         undefined,
      );
   });

   it('answers not_found for a source that does not exist', async () => {
      await expect(
         createList(randomUUID(), [await newEntity()]),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_FOUND });
   });

   it('answers id_in_use when a member id is taken, and writes no list row', async () => {
      const note = await newEntity();
      const first = await createList(note, [await newEntity()]);
      const id = randomUUID();

      await expect(
         createList(note, [await newEntity()], {
            id,
            memberIds: first.members.map((member) => member.id),
         }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.ID_IN_USE });

      expect(await withRLS(owner, (tx) => getRelationship(tx, id))).toBe(
         undefined,
      );
   });
});

describe('addListMember', () => {
   // A list from a note to three targets, which the tests add a fourth to
   async function newList() {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const created = await createList(note, targets);
      return { note, targets, created, listId: created.list.id };
   }

   it('adds a member last when `after` is left out', async () => {
      const { targets, listId } = await newList();
      const added = await newEntity();

      const member = await addMember(listId, added);

      expect(member).toMatchObject({
         role: 'member',
         parentId: listId,
         toId: added,
         type: 'cites',
      });
      expect(await readTargets(listId)).toEqual([...targets, added]);
   });

   it('adds a member right after the member named in `after`', async () => {
      const { targets, created, listId } = await newList();
      const added = await newEntity();
      const [first, second, third] = targets;

      await addMember(listId, added, { after: created.members[0]?.id });

      expect(await readTargets(listId)).toEqual([first, added, second, third]);
   });

   it('adds a member first when `after` is null', async () => {
      const { targets, listId } = await newList();
      const added = await newEntity();

      await addMember(listId, added, { after: null });

      expect(await readTargets(listId)).toEqual([added, ...targets]);
   });

   it('writes one row and leaves the other members as they were', async () => {
      const { created, listId } = await newList();

      const added = await addMember(listId, await newEntity(), {
         after: created.members[0]?.id,
      });

      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      // The others are the rows the list was created with, untouched
      expect(stored.filter((member) => member.id !== added.id)).toEqual(
         created.members,
      );
      const events = await testAdminDb`
         SELECT kind FROM outbox WHERE subject_id = ${added.id}
      `;
      expect(events.map((event) => event.kind)).toEqual([
         'relationship.created',
      ]);
   });

   it('answers not_found for a list that does not exist', async () => {
      await expect(
         addMember(randomUUID(), await newEntity()),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_FOUND });
   });

   it('answers not_a_list when the parent is a member', async () => {
      const { created } = await newList();

      await expect(
         addMember(created.members[0]?.id ?? '', await newEntity()),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_A_LIST });
   });

   it('answers not_a_member when `after` is not a member of this list', async () => {
      const { listId } = await newList();
      const other = await newList();

      for (const after of [randomUUID(), other.created.members[0]?.id]) {
         await expect(
            addMember(listId, await newEntity(), { after }),
         ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.NOT_A_MEMBER });
      }
   });

   it('answers cycle for a target that would close a loop', async () => {
      const { note, listId } = await newList();
      const loopTarget = await newEntity();
      await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: loopTarget,
            toId: note,
            type: 'cites',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      await expect(addMember(listId, loopTarget)).rejects.toMatchObject({
         code: SYNERGY_ERROR_CODE.CYCLE,
      });
   });

   it('answers locked for a target of a type the caller lacks', async () => {
      const { listId } = await newList();
      const task = await newEntity(TASKS, 'task');

      await expect(
         addMember(listId, task, { enabledFeatures: [NOTES] }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.LOCKED });
   });

   it('answers id_in_use when the member id is taken', async () => {
      const { created, listId } = await newList();

      await expect(
         addMember(listId, await newEntity(), { id: created.members[0]?.id }),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.ID_IN_USE });
   });
});
describe('the readers of outgoing references', () => {
   it('read the members of a reference list, and not the list row', async () => {
      const note = await newEntity();
      const created = await createList(note, [
         await newEntity(),
         await newEntity(),
      ]);

      const references = await withRLS(owner, (tx) =>
         listOutgoingReferences(tx, note),
      );

      // The members of one create share `created_at`, so their order here is
      // by id: compare as sets
      expect(
         references.map(({ relationship }) => relationship.id).sort(),
      ).toEqual(created.members.map((member) => member.id).sort());
   });
});
