import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';

import { SYNERGY_ERROR_CODE } from '../../src/commons/contracts/errors';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/commons/linkable-type';
import { listOutgoingReferences } from '../../src/entity/commons/roll-up';
import { registerEntity } from '../../src/entity/register-entity';
import { addListMember } from '../../src/relationship/commons/add-list-member';
import type { UpdateRelationshipRequest } from '../../src/relationship/commons/contracts/relationship';
import { createRelationship } from '../../src/relationship/commons/create-solo-relationship';
import {
   getRelationship,
   listMembers,
} from '../../src/relationship/commons/relationships';
import { createRelationshipList } from '../../src/relationship/create-relationship/create-relationship-list';
import { deleteRelationship } from '../../src/relationship/delete-relationship';
import { getLiveRelationshipDetail } from '../../src/relationship/read-relationship';
import { updateRelationship } from '../../src/relationship/update-relationship';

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

      expect(created).toMatchObject({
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
            AND subject_id IN ${testAdminDb([created.id, ...created.members.map((member) => member.id)])}
         ORDER BY id
      `;

      expect(events.map((event) => event.subject_id)).toEqual([
         created.id,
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
            holder: 'attached',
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
            holder: 'attached',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      const created = await createList(a, [b], { type: 'related-to' });

      expect(created.members).toHaveLength(1);
   });

   it('refuses the source as a member, in a new list and in an existing one', async () => {
      const note = await newEntity();
      const refused = { code: SYNERGY_ERROR_CODE.SELF_RELATIONSHIP };

      await expect(
         createList(note, [note], { type: 'related-to' }),
      ).rejects.toMatchObject(refused);

      const list = await createList(note, [await newEntity()], {
         type: 'related-to',
      });
      await expect(addMember(list.id, note)).rejects.toMatchObject(refused);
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
      return { note, targets, created, listId: created.id };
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
            holder: 'attached',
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

describe('updateRelationship on the members of a list', () => {
   // A list from a note to three targets: members[0], members[1], members[2]
   async function newList() {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const created = await createList(note, targets);
      return { note, targets, created, listId: created.id };
   }

   // Moves one relationship as the owner
   function updateAsOwner(
      relationshipId: string,
      changes: UpdateRelationshipRequest,
      enabledFeatures: string[] = [NOTES, TASKS],
   ) {
      return withRLS(owner, (tx) =>
         updateRelationship(tx, {
            relationshipId,
            changes,
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures,
         }),
      );
   }

   it('moves a member to the first place', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[2]?.id ?? '', { after: null });

      expect(await readTargets(listId)).toEqual([third, first, second]);
   });

   it('moves a member to the last place', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[0]?.id ?? '', {
         after: created.members[2]?.id,
      });

      expect(await readTargets(listId)).toEqual([second, third, first]);
   });

   it('moves a member between two others', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[2]?.id ?? '', {
         after: created.members[0]?.id,
      });

      expect(await readTargets(listId)).toEqual([first, third, second]);
   });

   it('writes one row and one relationship.updated with fields position', async () => {
      const { created, listId } = await newList();
      const moved = created.members[2]?.id ?? '';

      await updateAsOwner(moved, { after: null });

      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      // The others are the rows the list was created with, untouched
      expect(stored.filter((member) => member.id !== moved)).toEqual(
         created.members.filter((member) => member.id !== moved),
      );
      const events = await testAdminDb`
         SELECT kind, payload FROM outbox
         WHERE subject_id = ${moved} AND kind <> 'relationship.created'
      `;
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
         kind: 'relationship.updated',
         payload: { fields: ['position'] },
      });
   });

   it('answers the same row and records nothing for a move that is already in place', async () => {
      const { created } = await newList();
      const [first, second] = created.members;

      // The first member to the first place, the second right after the first
      const sameFirst = await updateAsOwner(first?.id ?? '', { after: null });
      const sameSecond = await updateAsOwner(second?.id ?? '', {
         after: first?.id,
      });

      expect(sameFirst).toEqual(first);
      expect(sameSecond).toEqual(second);
      const events = await testAdminDb`
         SELECT kind FROM outbox
         WHERE subject_id IN ${testAdminDb([first?.id ?? '', second?.id ?? ''])}
            AND kind = 'relationship.updated'
      `;
      expect(events).toHaveLength(0);
   });

   it('moves a member whose feature the caller lost: a move changes no end', async () => {
      const { targets, created, listId } = await newList();
      const [first, second, third] = targets;

      await updateAsOwner(created.members[2]?.id ?? '', { after: null }, []);

      expect(await readTargets(listId)).toEqual([third, first, second]);
   });

   it('answers not_a_member for an `after` outside the list, or on a row that is no member', async () => {
      const { note, created, listId } = await newList();
      const other = await newList();
      const solo = await withRLS(owner, (tx) =>
         createRelationship(tx, {
            id: randomUUID(),
            fromId: note,
            toId: other.targets[0] ?? '',
            type: 'cites',
            holder: 'attached',
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );
      const member = created.members[0]?.id ?? '';

      for (const [id, after] of [
         [member, randomUUID()],
         [member, other.created.members[0]?.id ?? ''],
         [solo.id, null],
         [listId, null],
      ] as const) {
         await expect(updateAsOwner(id, { after })).rejects.toMatchObject({
            code: SYNERGY_ERROR_CODE.NOT_A_MEMBER,
         });
      }
   });

   it('answers type_fixed for a new type on a member or a list', async () => {
      const { created, listId } = await newList();

      for (const id of [created.members[0]?.id ?? '', listId]) {
         await expect(
            updateAsOwner(id, { type: 'violates' }),
         ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.TYPE_FIXED });
      }
   });

   it('changes the label of a list after checking its source, and not its members', async () => {
      const { created, listId } = await newList();

      const changed = await updateAsOwner(listId, { label: 'Sources' });

      expect(changed).toMatchObject({ id: listId, label: 'Sources' });
      await expect(
         updateAsOwner(listId, { label: 'Again' }, []),
      ).rejects.toMatchObject({ code: SYNERGY_ERROR_CODE.LOCKED });
      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      expect(stored).toEqual(created.members);
   });
});

describe('deleting a list and its members', () => {
   // A list from a note to three targets
   async function newList() {
      const note = await newEntity();
      const targets = [await newEntity(), await newEntity(), await newEntity()];
      const created = await createList(note, targets);
      return { targets, created, listId: created.id };
   }

   // Deletes one relationship as the owner
   function deleteAsOwner(relationshipId: string) {
      return withRLS(owner, (tx) =>
         deleteRelationship(tx, { relationshipId, actor }),
      );
   }

   it('tombstones the list and every live member under one batch', async () => {
      const { created, listId } = await newList();

      const deleted = await deleteAsOwner(listId);

      const rows = await Promise.all(
         [listId, ...created.members.map((member) => member.id)].map((id) =>
            withRLS(owner, (tx) => getRelationship(tx, id)),
         ),
      );
      expect(deleted.deletionBatchId).not.toBeNull();
      for (const row of rows) {
         expect(row?.deletedAt).not.toBeNull();
         expect(row?.deletionBatchId).toBe(deleted.deletionBatchId);
      }
      expect(await withRLS(owner, (tx) => listMembers(tx, listId))).toEqual([]);
   });

   it('records one relationship.deleted per row, the list first', async () => {
      const { created, listId } = await newList();

      await deleteAsOwner(listId);

      const events = await testAdminDb`
         SELECT subject_id FROM outbox
         WHERE kind = 'relationship.deleted'
            AND subject_id IN ${testAdminDb([listId, ...created.members.map((member) => member.id)])}
         ORDER BY id
      `;
      expect(events.map((event) => event.subject_id)).toEqual([
         listId,
         ...created.members.map((member) => member.id),
      ]);
   });

   it('leaves a member that was removed earlier in its own batch', async () => {
      const { created, listId } = await newList();
      const removed = created.members[0]?.id ?? '';
      const earlier = await deleteAsOwner(removed);

      const deleted = await deleteAsOwner(listId);

      const row = await withRLS(owner, (tx) => getRelationship(tx, removed));
      expect(row?.deletionBatchId).toBe(earlier.deletionBatchId);
      expect(row?.deletionBatchId).not.toBe(deleted.deletionBatchId);
   });

   it('records nothing for a list that is already deleted', async () => {
      const { created, listId } = await newList();
      const ids = [listId, ...created.members.map((member) => member.id)];
      await deleteAsOwner(listId);
      const before = await testAdminDb`
         SELECT count(*)::int AS count FROM outbox
         WHERE subject_id IN ${testAdminDb(ids)}
      `;

      await deleteAsOwner(listId);

      const after = await testAdminDb`
         SELECT count(*)::int AS count FROM outbox
         WHERE subject_id IN ${testAdminDb(ids)}
      `;
      expect(after[0]?.count).toBe(before[0]?.count);
   });

   it('deletes one member with one row and keeps the order of the rest', async () => {
      const { targets, created, listId } = await newList();
      const [first, , third] = targets;

      const deleted = await deleteAsOwner(created.members[1]?.id ?? '');

      expect(deleted.deletedAt).not.toBeNull();
      expect(await readTargets(listId)).toEqual([first, third]);
      const stored = await withRLS(owner, (tx) => listMembers(tx, listId));
      expect(stored).toEqual([created.members[0], created.members[2]]);
   });

   it('keeps a list readable when its last member is removed', async () => {
      const { created, listId } = await newList();
      for (const member of created.members) {
         await deleteAsOwner(member.id);
      }

      const detail = await withRLS(owner, (tx) =>
         getLiveRelationshipDetail(tx, listId),
      );

      expect(detail).toMatchObject({ deletedAt: null, members: [] });
   });

   it('takes the members too when a PATCH detaches the list', async () => {
      const { created, listId } = await newList();

      const detached = await withRLS(owner, (tx) =>
         updateRelationship(tx, {
            relationshipId: listId,
            changes: { attached: false },
            actor,
            linkableTypes: LINKABLE_TYPES,
            enabledFeatures: [NOTES, TASKS],
         }),
      );

      const list = await withRLS(owner, (tx) => getRelationship(tx, listId));
      const member = await withRLS(owner, (tx) =>
         getRelationship(tx, created.members[0]?.id ?? ''),
      );
      expect(list?.deletedAt).not.toBeNull();
      expect(member?.deletionBatchId).toBe(list?.deletionBatchId);
      expect(detached).toMatchObject({ id: listId, members: [] });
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
