import { describe, expect, it } from 'vitest';

import { TAG_NAME_MAX_LENGTH, tagNameSchema } from './tag';

describe('tagNameSchema', () => {
   it.each([
      'ml',
      'deep-work',
      '2026',
      'area:health',
      'area:deep-work',
      'a'.repeat(TAG_NAME_MAX_LENGTH),
   ])('accepts %s', (name) => {
      expect(tagNameSchema.parse(name)).toBe(name);
   });

   it('makes capital letters lowercase', () => {
      expect(tagNameSchema.parse('Area:Deep-Work')).toBe('area:deep-work');
   });

   it.each([
      ['an empty name', ''],
      ['a space', 'deep work'],
      ['a space at the end', 'deep-work '],
      ['a line break at the end', 'deep-work\n'],
      ['a dash at the start', '-draft'],
      ['a dash at the end', 'draft-'],
      ['two dashes together', 'deep--work'],
      ['a key with no value', 'area:'],
      ['a value with no key', ':health'],
      ['two colons', 'a:b:c'],
      ['an underscore', 'deep_work'],
      ['a letter outside a to z', 'café'],
      ['65 characters', 'a'.repeat(TAG_NAME_MAX_LENGTH + 1)],
   ])('refuses %s', (_case, name) => {
      expect(tagNameSchema.safeParse(name).success).toBe(false);
   });
});
