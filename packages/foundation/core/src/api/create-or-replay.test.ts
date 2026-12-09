import { describe, expect, it, vi } from 'vitest';

import { createOrReplay } from './create-or-replay';

interface Item {
   id: string;
   title: string;
}

const STORED: Item = { id: 'a', title: 'First' };

describe('createOrReplay', () => {
   it('creates when nothing has id', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => undefined,
         matches: () => false,
         create,
      });

      expect(result).toEqual({ ok: true, row: STORED });
      expect(create).toHaveBeenCalledOnce();
   });

   it('returns the existing row, and creates nothing, when it matches', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => STORED,
         matches: (existing) => existing.id === 'a',
         create,
      });

      expect(result).toEqual({ ok: true, row: STORED });
      expect(create).not.toHaveBeenCalled();
   });

   it('reports a conflict, and creates nothing, when the row is something else', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => STORED,
         matches: (existing) => existing.id === 'b',
         create,
      });

      expect(result).toEqual({ ok: false });
      expect(create).not.toHaveBeenCalled();
   });
});
