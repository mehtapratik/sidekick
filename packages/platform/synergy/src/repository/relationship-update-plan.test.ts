import { describe, expect, it } from 'vitest';

import type { RelationshipRow } from './relationship-row';
import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
   isRelationshipUnheld,
} from './relationship-update-plan';

// Only the fields the plan reads matter; the rest fill the row's type
const current = {
   label: 'old label',
   type: 'violates',
   attached: true,
   mentioned: false,
   role: 'solo',
   position: null,
} as RelationshipRow;

const member = {
   ...current,
   role: 'member',
   position: 'a1',
} as RelationshipRow;

const subject = {
   subjectId: 'relationship-1',
   actor: { kind: 'system' as const },
   ends: { fromId: 'a', toId: 'b' },
};

describe('isRelationshipUnheld', () => {
   it.each([
      { attached: true, mentioned: true, unheld: false },
      { attached: true, mentioned: false, unheld: false },
      { attached: false, mentioned: true, unheld: false },
      { attached: false, mentioned: false, unheld: true },
   ])(
      'is $unheld when attached is $attached and mentioned is $mentioned',
      ({ attached, mentioned, unheld }) => {
         expect(isRelationshipUnheld({ attached, mentioned })).toBe(unheld);
      },
   );
});

describe('createRelationshipUpdatePlan', () => {
   it('changes nothing when the request matches the row', () => {
      const plan = createRelationshipUpdatePlan(current, {
         label: 'old label',
         attached: true,
      });

      expect(plan.changesNothing).toBe(true);
      expect(createRelationshipUpdateEvents(plan, subject)).toEqual([]);
   });

   it('clears the label with null and keeps fields left out', () => {
      const plan = createRelationshipUpdatePlan(current, { label: null });

      expect(plan.next).toEqual({
         label: null,
         type: 'violates',
         position: null,
         attached: true,
         mentioned: false,
      });
      expect(plan.changedFields).toEqual(['label']);
      expect(plan.onlyRemoves).toBe(false);
   });

   it('treats a detach as a removal and tombstones an unmentioned relationship', () => {
      const plan = createRelationshipUpdatePlan(current, { attached: false });

      expect(plan.onlyRemoves).toBe(true);
      expect(plan.becomesTombstone).toBe(true);
      expect(
         createRelationshipUpdateEvents(plan, subject).map((e) => e.kind),
      ).toEqual(['relationship.detached', 'relationship.deleted']);
   });

   it('keeps a mentioned relationship alive when it is detached', () => {
      const plan = createRelationshipUpdatePlan(
         { ...current, mentioned: true },
         { attached: false },
      );

      expect(plan.next.mentioned).toBe(true);
      expect(plan.becomesTombstone).toBe(false);
      expect(
         createRelationshipUpdateEvents(plan, subject).map((e) => e.kind),
      ).toEqual(['relationship.detached']);
   });

   it('records only attached for a reattach', () => {
      const plan = createRelationshipUpdatePlan(
         { ...current, attached: false, mentioned: true },
         { attached: true },
      );

      expect(plan.onlyRemoves).toBe(false);
      expect(
         createRelationshipUpdateEvents(plan, subject).map((e) => e.kind),
      ).toEqual(['relationship.attached']);
   });

   it('is not a removal when a detach comes with a retype', () => {
      const plan = createRelationshipUpdatePlan(current, {
         type: 'exception-to',
         attached: false,
      });

      expect(plan.onlyRemoves).toBe(false);
      expect(plan.changedFields).toEqual(['type']);
   });
});

describe('createRelationshipUpdatePlan for a member', () => {
   it('records a move as a change of `position` only', () => {
      const plan = createRelationshipUpdatePlan(member, { after: null }, 'a0');

      expect(plan.next.position).toBe('a0');
      expect(plan.changedFields).toEqual(['position']);
      expect(plan.onlyMoves).toBe(true);
      expect(plan.onlyRemoves).toBe(false);
      expect(createRelationshipUpdateEvents(plan, subject)).toEqual([
         expect.objectContaining({
            kind: 'relationship.updated',
            payload: expect.objectContaining({ fields: ['position'] }),
         }),
      ]);
   });

   it('changes nothing when the move keeps the key', () => {
      const plan = createRelationshipUpdatePlan(member, { after: null }, 'a1');

      expect(plan.changesNothing).toBe(true);
      expect(plan.onlyMoves).toBe(false);
   });

   it('is not a move when a label changes too', () => {
      const plan = createRelationshipUpdatePlan(
         member,
         { after: null, label: 'new' },
         'a0',
      );

      expect(plan.changedFields).toEqual(['label', 'position']);
      expect(plan.onlyMoves).toBe(false);
   });

   it('refuses a new type for a member or a list, not for a solo', () => {
      const retype = { type: 'cites' };
      const list = { ...current, role: 'list' } as RelationshipRow;

      expect(
         createRelationshipUpdatePlan(member, retype).retypesFixedType,
      ).toBe(true);
      expect(createRelationshipUpdatePlan(list, retype).retypesFixedType).toBe(
         true,
      );
      expect(
         createRelationshipUpdatePlan(current, retype).retypesFixedType,
      ).toBe(false);
   });
});

describe('createRelationshipUpdatePlan for superseded-by', () => {
   const supersede = { ...current, type: 'superseded-by' } as RelationshipRow;

   it('refuses a retype to or from superseded-by', () => {
      expect(
         createRelationshipUpdatePlan(current, { type: 'superseded-by' })
            .retypesFixedType,
      ).toBe(true);
      expect(
         createRelationshipUpdatePlan(supersede, { type: 'cites' })
            .retypesFixedType,
      ).toBe(true);
   });

   it('lets a superseded-by change its label', () => {
      const plan = createRelationshipUpdatePlan(supersede, { label: 'see v2' });

      expect(plan.retypesFixedType).toBe(false);
      expect(plan.changedFields).toEqual(['label']);
   });
});
