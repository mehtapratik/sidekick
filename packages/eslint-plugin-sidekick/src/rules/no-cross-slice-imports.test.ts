import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';

import { noCrossSliceImports } from './no-cross-slice-imports';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
   languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

const src = '/repo/packages/platform/synergy/src/';
const notes = '/repo/packages/features/_sandbox/notes/src/';

ruleTester.run('no-cross-slice-imports', noCrossSliceImports, {
   valid: [
      // An entry point imports operations, with import or export ... from
      {
         code: "import { createApplyTagHandler } from './tag/apply-tag';",
         filename: `${src}server.ts`,
      },
      {
         code: "export { createApplyTagHandler } from './tag/apply-tag';",
         filename: `${src}server.ts`,
      },
      {
         code: "export { LinkPreview } from './relationship/link-preview';",
         filename: `${src}react.ts`,
      },
      // An operation imports commons/ of its noun and src/commons/
      {
         code: "import { findLiveTagByName } from './commons/tags';",
         filename: `${src}tag/apply-tag.ts`,
      },
      {
         code: "import { SynergyError } from '../commons/errors';",
         filename: `${src}tag/apply-tag.ts`,
      },
      // A file of an operation folder imports another file of the same operation
      {
         code: "import { hashRequest } from './idempotency';",
         filename: `${src}relationship/create-relationship/create-relationship.ts`,
      },
      // Another noun's contracts and tables are shapes, open to every noun
      {
         code: "import { entitySchema } from '../entity/commons/contracts/entity';",
         filename: `${src}tag/apply-tag.ts`,
      },
      {
         code: "import { entityIndex } from '../../entity/db-schema/entity-index';",
         filename: `${src}tag/commons/tags.ts`,
      },
      {
         code: "import { entityIndex } from '../entity/db-schema/entity-index';",
         filename: `${src}commons/entities.ts`,
      },
      // A table imports tables and contracts
      {
         code: "import { provenance } from '../../commons/db-schema/columns';",
         filename: `${src}relationship/db-schema/relationships.ts`,
      },
      {
         code: "import { RELATIONSHIP_ROLES } from '../commons/contracts/relationship';",
         filename: `${src}relationship/db-schema/relationships.ts`,
      },
      // Contracts import contracts, and packages by name
      {
         code: "import { SYNERGY_ERROR_CODE } from '../../../commons/contracts/errors';",
         filename: `${src}entity/commons/contracts/entity.ts`,
      },
      {
         code: "import { z } from 'zod';",
         filename: `${src}tag/commons/contracts/tag.ts`,
      },
      {
         code: "export { tagSchema } from './tag/commons/contracts/tag';",
         filename: `${src}contracts.ts`,
      },
      // db/schema.ts collects the tables for drizzle-kit
      {
         code: "export * from '../tag/db-schema/tags';",
         filename: `${src}db/schema.ts`,
      },
      // A package with no noun folder has nothing to check
      {
         code: "import { sandboxNotes } from './db/schema/notes';",
         filename: `${notes}server.ts`,
      },
      {
         code: "import { ENTITY_TYPE } from './index';",
         filename: `${notes}server.ts`,
      },
      // An import that leaves src/ is not this rule's business
      {
         code: "import { stub } from '../../tests/stubs/server-only';",
         filename: `${src}tag/apply-tag.ts`,
      },
   ],
   invalid: [
      {
         code: "import { identifyActor } from '../server';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'entryPoint', data: { source: '../server' } }],
      },
      {
         code: "import { SYNERGY_ERROR_CODE } from '../contracts';",
         filename: `${src}commons/errors.ts`,
         errors: [{ messageId: 'entryPoint' }],
      },
      {
         // One operation never imports another
         code: "import { renameTag } from './rename-tag';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'operation', data: { source: './rename-tag' } }],
      },
      {
         // commons/ never imports an operation of its noun
         code: "import { listTagsInUse } from '../list-tags';",
         filename: `${src}tag/commons/tags.ts`,
         errors: [{ messageId: 'operation' }],
      },
      {
         // nor of another noun, nor a file inside an operation folder
         code: "import { hashRequest } from '../../relationship/create-relationship/idempotency';",
         filename: `${src}entity/commons/roll-up.ts`,
         errors: [{ messageId: 'operation' }],
      },
      {
         code: "export * from './rename-tag';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'operation' }],
      },
      {
         code: "import { toEntity } from '../entity/commons/entity-response';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [{ messageId: 'otherNounCommons' }],
      },
      {
         code: "export { toEntity } from '../../entity/commons/entity-response';",
         filename: `${src}tag/commons/tags.ts`,
         errors: [{ messageId: 'otherNounCommons' }],
      },
      {
         // src/commons/ never imports the code of a noun
         code: "import { decideRollUp } from '../entity/commons/roll-up';",
         filename: `${src}commons/entities.ts`,
         errors: [{ messageId: 'otherNounCommons' }],
      },
      {
         code: "import { toTag } from '../tags';",
         filename: `${src}tag/commons/contracts/tag.ts`,
         errors: [{ messageId: 'contract', data: { source: '../tags' } }],
      },
      {
         code: "export { SynergyError } from './commons/errors';",
         filename: `${src}contracts.ts`,
         errors: [{ messageId: 'contract' }],
      },
      {
         // contracts.ts is an entry point, but it imports contracts only
         code: "export { listTagsHandler } from './tag/list-tags';",
         filename: `${src}contracts.ts`,
         errors: [{ messageId: 'contract' }],
      },
      {
         code: "import { tags } from '../db/schema';",
         filename: `${src}tag/apply-tag.ts`,
         errors: [
            { messageId: 'drizzleSchema', data: { source: '../db/schema' } },
         ],
      },
      {
         code: "import { tags } from '../db/schema';",
         filename: `${src}commons/tags.ts`,
         errors: [{ messageId: 'drizzleSchema' }],
      },
      {
         // A .tsx file follows the same rules
         code: "import { renameTag } from './rename-tag';",
         filename: `${src}tag/apply-tag.tsx`,
         errors: [{ messageId: 'operation' }],
      },
      {
         code: "import { getRelationship } from '../commons/relationships';",
         filename: `${src}relationship/db-schema/relationships.ts`,
         errors: [{ messageId: 'table' }],
      },
   ],
});
