import assert from 'node:assert/strict';
import { test } from 'node:test';

import { indexDocumentTags, normaliseTag } from './document-tags.ts';

await test('one note counts once under a tag shared by several categories', () => {
   const first = { body: '', tags: [' #RLS ', 'rls'].map(normaliseTag) };
   const second = { body: '', tags: ['rls'] };
   assert.deepEqual(indexDocumentTags([first, second]), [
      {
         tag: 'rls',
         frontmatter: 2,
         datums: 0,
         inline: 0,
         documents: [first, second],
         categories: ['Database', 'Security'],
      },
   ]);
});

await test('new tags appear immediately and phase tags do not need manual assignment', () => {
   const note = { body: '', tags: ['phase-1.1', 'new-tag'] };
   assert.deepEqual(indexDocumentTags([note]), [
      {
         tag: 'new-tag',
         documents: [note],
         frontmatter: 1,
         datums: 0,
         inline: 0,
         categories: ['Uncategorized'],
      },
      {
         tag: 'phase-1.1',
         documents: [note],
         frontmatter: 1,
         datums: 0,
         inline: 0,
         categories: ['Phases'],
      },
   ]);
});

await test('each note appears once even when all three sources use the same tag', () => {
   const note = {
      tags: ['rls'],
      body: [
         'Use #rls policies on tables. See also #RLS.',
         '**D1** `rule` #rls #rls: Check ownership.',
         '- **D2** `decision` #rls: Apply policies.',
      ].join('\n'),
   };
   const inlineOnly = { tags: [], body: '> Use #rls policies on tables.' };
   assert.deepEqual(indexDocumentTags([note, inlineOnly]), [
      {
         tag: 'rls',
         documents: [note, inlineOnly],
         frontmatter: 1,
         datums: 2,
         inline: 3,
         categories: ['Database', 'Security'],
      },
   ]);
});

await test('find body-only tags and skip code, links, escaped hashes and issue numbers', () => {
   const body = [
      '**D3** `rule` #database: Check the query.',
      'Use (#security/rls) and #phase-1.1.',
      '`#example` [[#Heading]] [link](#fragment) https://example.org/#anchor #123 \\#escaped',
      '~~~sh',
      '#comment',
      '~~~',
      '````md',
      '```',
      '**D4** `rule` #skip: Example.',
      '````',
   ].join('\n');
   assert.deepEqual(
      indexDocumentTags([{ body, tags: [] }]).map(({ tag, datums, inline }) => [
         tag,
         datums,
         inline,
      ]),
      [
         ['database', 1, 0],
         ['phase-1.1', 0, 1],
         ['security/rls', 0, 1],
      ],
   );
});

await test('a four-space code sample cannot open or close a fence', () => {
   const body = [
      '    ```',
      '',
      'Keep #visible.',
      '   ~~~',
      '    ~~~',
      'Skip #hidden.',
      '   ~~~',
      'Keep #visible.',
   ].join('\n');
   const index = indexDocumentTags([{ body, tags: [] }]);
   assert.deepEqual(
      index.map(({ tag, inline }) => [tag, inline]),
      [['visible', 2]],
   );
});
