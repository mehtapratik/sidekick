// Run from the repository root with pnpm -C apps/www exec node scripts/document-tags.mjs [tag].
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { indexDocumentTags, normaliseTag } from '../src/lib/document-tags.ts';
import { DOCS_DIR, DOCS_EXCLUDE, parseFrontmatter } from '../src/lib/vault.mjs';

const notes = fs
   .globSync('**/*.md', { cwd: DOCS_DIR, exclude: DOCS_EXCLUDE })
   .sort()
   .map((file) => {
      const source = fs.readFileSync(path.join(DOCS_DIR, file), 'utf8');
      const tags = parseFrontmatter(source).tags ?? [];
      return {
         file,
         body: source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''),
         tags: tags.map((tag) => normaliseTag(String(tag))).filter(Boolean),
      };
   });
const index = indexDocumentTags(notes);
const query = normaliseTag(process.argv[2] ?? '');
if (query) {
   const match = index.find(({ tag }) => tag === query);
   if (!match) {
      console.error('No documentation tag matches', query);
      process.exitCode = 1;
   } else {
      console.log(
         match.documents.map(({ file }) => 'content/docs/' + file).join('\n'),
      );
   }
} else {
   console.log('Tag\tNotes\tFrontmatter\tDatums\tInline\tCategories');
   for (const {
      tag,
      documents,
      frontmatter,
      datums,
      inline,
      categories,
   } of index)
      console.log(
         [
            tag,
            documents.length,
            frontmatter,
            datums,
            inline,
            categories.join(', '),
         ].join('\t'),
      );
}
