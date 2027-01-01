---
publish: true
id: harness.workflows.developing-lint-rules
title: Developing Lint Rules
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - eslint
   - testing
---

1. In `packages/eslint-plugin-sidekick`, test a prohibited case and a permitted case. Confirm that the rule reports the prohibited case.
2. From the root run `pnpm --filter @sidekick/eslint-plugin-sidekick test` and `pnpm lint`. The latter runs ESLint inside each package and builds the plugin first.
3. Restart the editor’s ESLint server (Cmd+Shift+P, **ESLint: Restart ESLint Server**). Confirm that a deliberate violation appears, then remove it.

## If the editor shows no errors

The root config loads the compiled `dist/` ([[03-system-design/non-functional/code-quality-checks/eslint/tsup|tsup]]). The server caches it. If the output log says _Could not find "<rule>" in plugin "sidekick"_, run `pnpm turbo run build --filter=@sidekick/eslint-plugin-sidekick` or `pnpm build` and restart the server.
