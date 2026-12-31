import { noBarrelExports } from './rules/no-barrel-exports';
import { noBarrelImports } from './rules/no-barrel-imports';
import { noCrossSliceImports } from './rules/no-cross-slice-imports';
import { noDefaultExport } from './rules/no-default-export';
import { noInlineStyles } from './rules/no-inline-styles';
import { noMantineStyleProps } from './rules/no-mantine-style-props';
import { requireApiGuard } from './rules/require-api-guard';
import { requireUserLock } from './rules/require-user-lock';

/** Sidekick's own ESLint rules, registered under the `sidekick/` prefix */
export default {
   rules: {
      'no-barrel-exports': noBarrelExports,
      'no-barrel-imports': noBarrelImports,
      'no-cross-slice-imports': noCrossSliceImports,
      'no-default-export': noDefaultExport,
      'no-inline-styles': noInlineStyles,
      'no-mantine-style-props': noMantineStyleProps,
      'require-api-guard': requireApiGuard,
      'require-user-lock': requireUserLock,
   },
};
