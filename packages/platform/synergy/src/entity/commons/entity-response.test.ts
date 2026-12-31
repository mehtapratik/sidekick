import { describe, expect, it } from 'vitest';

import type { Entity } from './contracts/entity';
import { createEntityETag } from './entity-response';

describe('createEntityETag', () => {
   const entity: Entity = {
      id: '0b5c1c0e-6f0e-4c0e-8a3e-4b3c2d1e0f9a',
      provider: 'sandbox-notes',
      type: 'note',
      displayName: 'A note',
      status: 'active',
      version: 1,
      revision: 0,
      contentSeq: 0,
      editedAt: '2026-11-23T10:00:00.000Z',
      createdAt: '2026-11-23T10:00:00.000Z',
      updatedAt: '2026-11-23T10:00:00.000Z',
   };

   it('is the same for the same entity', () => {
      expect(createEntityETag({ ...entity })).toBe(createEntityETag(entity));
   });

   it('changes when only the status changes', () => {
      expect(createEntityETag({ ...entity, status: 'deprecated' })).not.toBe(
         createEntityETag(entity),
      );
   });
});
