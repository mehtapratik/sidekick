import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';

import { noBarrelImports } from './no-barrel-imports';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const root = mkdtempSync(join(tmpdir(), 'no-barrel-imports-'));

afterAll(() => rmSync(root, { recursive: true, force: true }));

const write = (path: string, content: string) => {
   mkdirSync(join(root, path, '..'), { recursive: true });
   writeFileSync(join(root, path), content);
};

write(
   'db/index.ts',
   "/** barrel */\nexport { withRLS, type RlsTx } from './rls';\n",
);
write('db/rls.ts', 'export const withRLS = 1;\n');
write('schema/index.ts', "export * from './a';\nexport * as b from './b';\n");
write('multi/index.ts', "export {\n   one,\n   type Two,\n} from './one';\n");
write(
   'entry/index.ts',
   "export const KEY = 'k';\nexport { other } from './other';\n",
);
write('src/consumer.ts', '');

const file = join(root, 'src/consumer.ts');
const ruleTester = new RuleTester({
   languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

ruleTester.run('no-barrel-imports', noBarrelImports, {
   valid: [
      // The defining file
      { code: "import { withRLS } from '../db/rls';", filename: file },
      // A package imported by name is not relative
      { code: "import { withRLS } from '@sidekick/core/db';", filename: file },
      // An index file that defines code is not a barrel
      { code: "import { KEY } from '../entry';", filename: file },
      // A missing target is not this rule's business
      { code: "import { x } from '../missing';", filename: file },
   ],
   invalid: [
      {
         code: "import { withRLS } from '../db';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport', data: { source: '../db' } }],
      },
      {
         code: "import { withRLS } from '../db/index';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport' }],
      },
      {
         code: "import * as schema from '../schema';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport' }],
      },
      {
         code: "import { one } from '../multi';",
         filename: file,
         errors: [{ messageId: 'noBarrelImport' }],
      },
   ],
});
