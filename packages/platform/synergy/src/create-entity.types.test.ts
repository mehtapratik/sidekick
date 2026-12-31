import { describe, expectTypeOf, it } from 'vitest';

import type { CreateEntityPayload } from './create-entity';
import type { SaveEntityPayload } from './save-entity';

// These checks run when the package type-checks. A feature cannot create or
// save an entity without `refs`, so it cannot store a text and forget its
// links (D337).
describe('the refs of createEntity and saveEntity', () => {
   it('are required', () => {
      expectTypeOf<Omit<CreateEntityPayload<unknown>, 'refs'>>().not.toExtend<
         CreateEntityPayload<unknown>
      >();
      expectTypeOf<
         Omit<SaveEntityPayload, 'refs'>
      >().not.toExtend<SaveEntityPayload>();
   });
});
