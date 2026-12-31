import { posix } from 'node:path';

import type { Rule } from 'eslint';
import type * as ESTree from 'estree';

const EXTENSION = /\.(?:ts|tsx|js|mjs)$/;
const NOT_NOUNS = new Set(['commons', 'db']);

/** Where a file sits in a package's src/, from its path below src/ */
interface SlicePlace {
   /** A top-level file of src/: an entry point such as server.ts */
   isEntry: boolean;
   /** The file is in src/db/, which only drizzle-kit reads */
   isDrizzle: boolean;
   /** The file is in src/commons/ */
   isGlobalCommons: boolean;
   /** The noun folder the file is in, if any */
   noun?: string;
   /** The operation (file or folder name) inside the noun, if the file is one */
   operation?: string;
   /** The file is in commons/ of its noun */
   isNounCommons: boolean;
   /** The file is in a contracts/ folder, or is contracts.ts */
   isContract: boolean;
   /** The file is in a db-schema/ folder */
   isTable: boolean;
}

/** Reads a file's place from its path below src/, without the extension */
function toSlicePlace(pathInSrc: string): SlicePlace {
   const parts = pathInSrc.split('/');
   const folders = parts.slice(0, -1);
   const [top, next] = parts;
   const isEntry = parts.length === 1;
   const noun =
      !isEntry && top !== undefined && !NOT_NOUNS.has(top) ? top : undefined;
   const inNounRest =
      noun !== undefined && next !== 'commons' && next !== 'db-schema';

   return {
      isEntry,
      isDrizzle: !isEntry && top === 'db',
      isGlobalCommons: top === 'commons',
      noun,
      operation: inNounRest ? next : undefined,
      isNounCommons: noun !== undefined && next === 'commons',
      isContract: folders.includes('contracts') || pathInSrc === 'contracts',
      isTable: folders.includes('db-schema'),
   };
}

type MessageId =
   | 'entryPoint'
   | 'drizzleSchema'
   | 'operation'
   | 'otherNounCommons'
   | 'contract'
   | 'table';

/** Decides which rule an import breaks, if any (the first one found) */
function decideViolation(
   from: SlicePlace,
   to: SlicePlace,
): MessageId | undefined {
   const fromSlice = from.noun !== undefined || from.isGlobalCommons;

   if (from.isContract && !to.isContract) {
      return 'contract';
   }
   if (from.isTable && !to.isTable && !to.isContract) {
      return 'table';
   }
   if (fromSlice && to.isEntry) {
      return 'entryPoint';
   }
   if (fromSlice && to.isDrizzle) {
      return 'drizzleSchema';
   }
   if (
      to.operation !== undefined &&
      !from.isEntry &&
      !(from.noun === to.noun && from.operation === to.operation)
   ) {
      return 'operation';
   }
   if (
      fromSlice &&
      to.isNounCommons &&
      !to.isContract &&
      (from.isGlobalCommons || from.noun !== to.noun)
   ) {
      return 'otherNounCommons';
   }
   return undefined;
}

/**
 * Keeps a package's vertical slices apart (D332).
 *
 * A package has one folder for each noun (any folder of src/ except commons/
 * and db/) and one file or folder for each operation inside it. Code lives in
 * the smallest folder that holds all its users: the operation, commons/ of the
 * noun, then src/commons/. The rule checks relative imports and re-exports
 * by their path below src/, with no file access:
 *
 * - a noun or src/commons/ never imports a top-level file of src/ (an entry point)
 * - a noun or src/commons/ never imports src/db/, which is for drizzle-kit only
 * - only an entry point (server.ts, react.ts) imports an operation from outside
 *   that operation; contracts.ts imports contracts only
 * - a noun or src/commons/ never imports commons/ of another noun, except its contracts/
 * - a contracts/ file or contracts.ts imports only other contracts
 * - a db-schema/ file imports only other tables and contracts
 *
 * A package with no noun folder, such as a sandbox feature, has nothing to
 * check. Wired up for feature and platform packages via eslint.config.js.
 */
export const noCrossSliceImports: Rule.RuleModule = {
   meta: {
      type: 'problem',
      docs: {
         description:
            "Keep a package's noun folders and operations apart: code that a second user needs moves to commons/ (D332).",
      },
      messages: {
         entryPoint:
            "'{{source}}' is an entry point, for other packages. Import the file that defines the name (D332).",
         operation:
            "'{{source}}' is an operation, and only an entry point such as server.ts imports an operation. Move the code that a second user needs to commons/ of its noun (D332).",
         drizzleSchema:
            "'{{source}}' is for drizzle-kit only. Import the table from its db-schema/ file (D332).",
         otherNounCommons:
            "'{{source}}' is in commons/ of another noun. Move the code that two nouns use to src/commons/ (D332).",
         contract:
            "'{{source}}' is not a contract. Contracts reach the browser, so they import only other contracts (D332).",
         table: "'{{source}}' is not a table or a contract. A table imports only other tables and contracts (D332).",
      },
      schema: [],
   },
   create(context): Rule.RuleListener {
      const filename = context.filename.split('\\').join('/');
      const srcAt = filename.lastIndexOf('/src/');
      if (srcAt < 0) {
         return {};
      }
      const fromPath = filename.slice(srcAt + 5).replace(EXTENSION, '');
      const from = toSlicePlace(fromPath);

      function check(source: ESTree.Literal | null | undefined): void {
         if (!source || typeof source.value !== 'string') {
            return;
         }
         const value = source.value;
         if (!value.startsWith('.')) {
            return;
         }
         const toPath = posix
            .normalize(posix.join(posix.dirname(fromPath), value))
            .replace(EXTENSION, '');
         if (toPath.startsWith('..')) {
            return;
         }
         const messageId = decideViolation(from, toSlicePlace(toPath));
         if (messageId) {
            context.report({
               node: source,
               messageId,
               data: { source: value },
            });
         }
      }

      return {
         ImportDeclaration: (node) => check(node.source),
         ExportNamedDeclaration: (node) => check(node.source),
         ExportAllDeclaration: (node) => check(node.source),
      };
   },
};
