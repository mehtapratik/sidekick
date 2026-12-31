import { describe, expect, it } from 'vitest';

import type { SynergyContext } from './commons/context';
import type { EntityIndexRow } from './commons/entities';
import { createEntity } from './create-entity';
import { saveEntity } from './save-entity';

// Type checks only: the calls are never run. `pnpm typecheck` fails when a
// create or a save without `refs` compiles (D337).
describe('the refs of createEntity and saveEntity', () => {
   it('are required, so a feature cannot forget them', () => {
      const createWithoutRefs = (context: SynergyContext) =>
         // @ts-expect-error refs is required: 'none' or what the content refers to
         createEntity<EntityIndexRow>(context, {
            id: 'a',
            provider: 'sandbox-notes',
            type: 'note',
            displayName: 'A note',
            find: async () => undefined,
            matches: () => false,
            insert: async (entity) => entity,
         });
      const saveWithoutRefs = (context: SynergyContext) =>
         // @ts-expect-error refs is required: 'none' or what the content refers to
         saveEntity(context, {
            id: 'a',
            baselineContentSeq: 1,
            bump: 'revision',
            displayName: 'A note',
         });

      expect([createWithoutRefs, saveWithoutRefs]).toHaveLength(2);
   });
});
