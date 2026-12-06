import { describe, expect, it } from 'vitest';

import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
} from './relationship-update-plan';
import type { RelationshipRow } from './relationships';

// Only the fields the plan reads matter; the rest fill the row's type
const current = {
   label: 'old label',
   type: 'violates',
   attached: true,
   mentioned: false,
} as RelationshipRow;

const subject = {
   subjectId: 'relationship-1',
   actor: { kind: 'system' as const },
   ends: { fromId: 'a', toId: 'b' },
};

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
         attached: true,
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

      expect(plan.becomesTombstone).toBe(false);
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
