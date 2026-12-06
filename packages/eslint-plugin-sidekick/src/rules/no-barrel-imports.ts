import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import type { Rule } from 'eslint';

const EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs'];

/** Finds the `index` file a relative import resolves to, if any */
function findIndexFile(
   importerDir: string,
   source: string,
): string | undefined {
   const target = resolve(importerDir, source);

   if (existsSync(target) && statSync(target).isDirectory()) {
      return EXTENSIONS.map((extension) =>
         join(target, `index${extension}`),
      ).find((candidate) => existsSync(candidate));
   }

   if (basename(target) !== 'index') {
      return undefined;
   }

   return EXTENSIONS.map((extension) => `${target}${extension}`).find(
      (candidate) => existsSync(candidate),
   );
}

/** True when a file holds nothing but `export ... from` statements and comments */
function isBarrelFile(filePath: string): boolean {
   const withoutComments = readFileSync(filePath, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
   const withoutReExports = withoutComments.replace(
      /export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*['"][^'"]+['"]\s*;?/g,
      '',
   );

   return withoutComments.includes('export') && withoutReExports.trim() === '';
}

/**
 * Disallows relative imports of a barrel (an `index` file that only re-exports).
 *
 * Inside a package, import the file that defines the name. A barrel exists for
 * what leaves the package, so it hides which file a name lives in, widens
 * the import graph and invites cycles when two files in one folder import each
 * other through it. Imports of a package by name (`@sidekick/core/db`) are not
 * relative, so this rule does not touch them.
 *
 * Flagged: `import { x } from '../db'` when `../db/index.ts` only re-exports.
 * Allowed: `import { x } from '../db/rls'`, and an `index.ts` that defines code.
 */
export const noBarrelImports: Rule.RuleModule = {
   meta: {
      type: 'problem',
      docs: {
         description:
            'Disallow relative imports of a barrel (an index file that only re-exports). Import the defining file.',
      },
      messages: {
         noBarrelImport:
            "'{{source}}' is a barrel. Import the file that defines the name; a barrel is for what leaves the package.",
      },
      schema: [],
   },
   create(context): Rule.RuleListener {
      const importerDir = dirname(context.filename);

      return {
         ImportDeclaration(node) {
            const source = node.source.value;

            if (typeof source !== 'string' || !source.startsWith('.')) {
               return;
            }

            const indexFile = findIndexFile(importerDir, source);

            if (indexFile && isBarrelFile(indexFile)) {
               context.report({
                  node: node.source,
                  messageId: 'noBarrelImport',
                  data: { source },
               });
            }
         },
      };
   },
};
