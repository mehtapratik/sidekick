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

      expect(result).toEqual(STORED);
      expect(create).toHaveBeenCalledOnce();
   });

   it('returns the existing row, and creates nothing, when it matches', async () => {
      const create = vi.fn(async () => STORED);

      const result = await createOrReplay({
         find: async () => STORED,
         matches: (existing) => existing.id === 'a',
         create,
      });

      expect(result).toEqual(STORED);
      expect(create).not.toHaveBeenCalled();
   });

   it('throws 409 id_in_use, and creates nothing, when the row is something else', async () => {
      const create = vi.fn(async () => STORED);

      await expect(
         createOrReplay({
            find: async () => STORED,
            matches: (existing) => existing.id === 'b',
            create,
         }),
      ).rejects.toThrow(
         expect.objectContaining({ code: 'id_in_use', status: 409 }),
      );
      expect(create).not.toHaveBeenCalled();
   });
});
