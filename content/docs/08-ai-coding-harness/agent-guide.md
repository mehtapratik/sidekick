---
publish: true
id: harness.agent-guide
title: Agent Guide
created: 2026-09-19
updated: 2026-12-30
kind: guidance
version: 1.23.0
tags:
   - ai-coding
   - agent
   - gateway
   - agent-guidance
   - rls
   - supabase
   - drizzle
   - api
   - react
   - prettier
---

# Sidekick coding guide

The vault is `content/docs/`, in this repo. A change and the docs it makes false land in the same PR. Start with a narrow note for the task; do not load the entire vault.

## Working with Pratik

Pratik builds Sidekick to learn full-stack development. The goal is to build fast without vibe coding: Pratik must know what is in the product, how it works and why. This applies to every session, whatever the task.

- **Default: one explained piece at a time.** Hand over a small piece of implementation (one function, one migration, one config block, one test file). Below it, explain what it does and why: the concept, how it fits Sidekick, and the alternatives you rejected. Then discuss it with Pratik. It's final only when Pratik agrees, and only then do you move on to the next piece. Explain in the most depth for:
   1. Supabase and Drizzle
   2. authentication
   3. repo setup
   4. DevOps and CI/CD
   5. Next.js, Tiptap and Mantine
   6. AI, RAG and the Vercel AI SDK
   7. hosting
- **Pratik writes it** when Pratik calls a piece core functionality, an important concept or something new to them. Teach instead of writing it: explain, let Pratik design and write it, then review. When Pratik is stuck, give the smallest hint first (a question, then a pointer, then a fragment), and the full answer only when asked.
- **You code it** only when Pratik asks, for work with no learning payoff, such as a presentational React component with CSS Modules. Say briefly what changed. Standing choice (Pratik, 2026-11-06): **you write the `@sidekick/ui` components** and Pratik reviews them ([[03-system-design/non-functional/css/native-ui|Native UI]]).
- **Never:** large unexplained changes, several pieces at once, or code landing in the repo before Pratik has agreed to it. Pratik picks the mode for each piece and can switch at any time. Plans may suggest which steps are worth writing yourself.

## Where things stand

- **Complete:** Phases 0, 1 and 1.1, [[04-phases/01-front-door/02-hardening/00-plan|Front Door]] (walkthrough in [[04-phases/01-front-door/02-hardening/01-walkthrough]]) and [[04-phases/02-gatekeeper/00-plan|Phase 2 — Gatekeeper]] (walkthrough in [[04-phases/02-gatekeeper/02-walkthrough]]). Every API route goes through `withApiGuard` (`@sidekick/core/api`); `ALL_FEATURES` lists the two sandbox providers, `sandbox-notes` and `sandbox-tasks`.
- **Next:** [[04-phases/03-synergy/00-plan|Phase 3 — Synergy]], planned as lessons for part 3a (the store and its API); lessons 0 to 13 are done, and Pratik reviews everything built so far before [[04-phases/03-synergy/01-checkpoint-3a/00-brief|Checkpoint 3a]]. [[04-phases/03-synergy/00-lessons/lesson-0-one-repo/01-walkthrough|Lesson 0]] (one repo) is complete: the vault, the writings and the public site live in this repo, and arkive.blog is served by the Cloudflare Worker `sidekick-www`. [[04-phases/03-synergy/00-lessons/lesson-1-layer-folders/01-walkthrough|Lesson 1]] (layer folders) is complete: `core`, `ui` and `copy` live in `packages/foundation/`, the empty `@sidekick/synergy` in `packages/platform/synergy`, and lint fails a package in no layer. [[04-phases/03-synergy/00-lessons/lesson-2-per-package-migrations/01-walkthrough|Lesson 2]] (per-package migrations) is complete: each package that owns tables has its own Drizzle config and migrations table, `db:migrate` runs them in dependency order, `pnpm test:integration` builds one database from every package's migrations, and `@sidekick/test-utils` holds shared test helpers. [[04-phases/03-synergy/00-lessons/lesson-3-entity-index/01-walkthrough|Lesson 3]] (entity index) is complete: Synergy's `entity_index` and `version_log` with RLS on `user_id` only, strict restore, the per-user lock through `withUserLock` (lint rule `require-user-lock`), and the repository's `registerEntity`, `saveEntityContent` and `getEntity`; every table names its [[03-system-design/non-functional/database/delete-models|delete model]]. [[04-phases/03-synergy/00-lessons/lesson-4-sandbox-providers/01-walkthrough|Lesson 4]] (sandbox providers) is complete: the notes and tasks sandbox feature packages with their tables, create and save routes through `withApiGuard` with `lockUser`, Synergy's `GET /api/synergy/entities/:id` with an ETag and 304, `parseRequestBody`, error responses that roll back (D268), the UI kept off the data layer by lint (D269), and a catalog test of every table's delete model. [[04-phases/03-synergy/00-lessons/lesson-5-outbox/01-walkthrough|Lesson 5]] (outbox) is complete: Synergy's `outbox`, insert-only for `app_runtime` and read by the read-only role `outbox_reader`; every entity write records its events through `recordEvent`; `PATCH /api/synergy/entities/:id/status` and a cursor-paged `GET /api/synergy/entities/:id/versions`; the ETag is a hash of the response ([[D271]]); `version_log` starts at version 1; `toActorColumns` for every actor column. [[04-phases/03-synergy/00-lessons/lesson-6-relationships/01-walkthrough|Lesson 6]] (relationships) is complete: the `relationship_types` vocabulary, the `relationships` table, the cycle check on references, idempotent creates, and the routes to create, change, delete and list relationships under `/api/synergy/relationships`. [[04-phases/03-synergy/00-lessons/lesson-7-staleness/01-walkthrough|Lesson 7]] (staleness) is complete: a reference's `mark` (`changed`, `edited`) and `attention` (`urgent`, `standard`) on every list item, `PATCH /api/synergy/relationships/:id/snapshot` to confirm "still holds", and `rollUp` on `GET /api/synergy/entities/:id` (the status `PATCH` answers the same body). [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/01-walkthrough|Lesson 8]] (lists and supersede) is complete: `relationships.role` is `solo`, `list` or `member`; a member is a complete edge kept equal to its list by a composite FK ([[D285]]); positions are server-made fractional keys in a `COLLATE "C"` column ([[D286]]); `POST /api/synergy/relationships` takes a `role`, `GET /api/synergy/relationships/:id` reads a list in order, `PATCH` with `after` moves a member, and a list delete takes its members; a first `superseded-by` answers 409 `confirmation_required` with `referencedBy` until `confirm: true`, and only those links move a superseded entity's status ([[D288]], [[D289]]); `createErrorResponse` takes optional `details`. [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/01-walkthrough|Lesson 9]] (save call, mentions) is complete: a provider's save calls `saveEntityRefs` after `saveEntityContent`, in the same transaction, with the ids `extractRefs` reads from the body's `relationship` marks and the links the save declares (`newMentionedRelationships`, no `fromId`); Synergy keeps `relationships.mentioned` equal to the marks and tombstones a link that is neither attached nor mentioned (`isRelationshipUnheld`, [[D297]]); `attached` and `mentioned` are the two holders, and attached is not a kind of mention; `createRelationship` takes a required `holder`; the cycle check walks two graphs ([[D295]]). [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|Lesson 10]] (save call, anchors) is complete: a link can point at words of its target (`relationships.anchored_text`, `anchor_removed_in_version`); the target's save declares such a link with `newAnchoredRelationships` and reports its `anchor` marks in `refs.anchors`; a revision that drops the words of a live reference is refused with 409 `anchor_referenced`, a new version removes them and the link shows the mark `anchor_removed`, and an association whose words go becomes a tombstone ([[D302]], [[D304]]); no entity links to itself ([[D303]]); the mention and anchor names pair (`decideEntityMentionChanges` and `decideEntityAnchorChanges`). [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/01-walkthrough|Lesson 11]] (delete) is complete: a provider's `DELETE` route calls `deleteEntity` and soft-deletes its own row; a live reference refuses it with 409 `delete_blocked` ([[D308]]), and the entity's outgoing links go with it; restore is not in the MVP ([[D323]]); every route that names an entity checks its module with `requireLiveEntity` and answers 403 `locked` ([[D324]]), and a link into a locked target leaves out `anchoredText`; a save names the links it can't create with 409 `save_conflict` ([[D320]]); `untyped` is an association ([[D325]]); there is no `entity_mentions` table ([[D314]]); a policy has no `deleted_at` term, and every query asks for live rows. [[04-phases/03-synergy/00-lessons/lesson-12-tags/01-walkthrough|Lesson 12]] (tags) is complete: `tags` and `tag_applications` (both with tombstones visible; the server makes their ids); `POST /api/synergy/entities/:id/tags` with `{ name }` finds or creates the tag and puts it on the entity, and a repeat gives the same 201 ([[D328]]); `DELETE /api/synergy/entities/:id/tags/:tagId` takes it off; `GET /api/synergy/tags` lists the tags in use ([[D329]]); `PATCH /api/synergy/tags/:id` renames one for every entity, and a name that another tag in use has answers 409 `tag_name_in_use`; a name is lowercase words with single dashes and an optional `key:value` colon, checked by zod and by a CHECK ([[D330]]); `GET /api/synergy/entities/:id` carries `tags`, and an add or a remove moves `updated_at` only (`markEntityUpdated`); add and remove check the entity's module with `requireLiveEntity`. [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief#As built|Lesson 13]] (race tests, agent-driven, so no walkthrough) is complete: `tests/race.ts` holds a transaction open and waits on `pg_locks` until the second one is queued behind the user lock; `tests/integration/races.test.ts` proves the stale save, a delete against a new reference and two references that close a loop; `cycle-check-timing.test.ts` (`CYCLE_TIMING=1`) measured the cycle check, and no closure table is needed for the MVP ([[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]]). Part 3b is planned at Checkpoint 3a. Deferred follow-ups are in [[backlogged-unplanned]] (B6–B8 from Phase 2, B10 and B12 from lesson 0, B13 from lesson 3, B14–B22 from lesson 4, B24 and B25 from lesson 5, B26 from lesson 7, B27–B31 from lesson 8, B32 from a lesson 9 design session, B33 and B34 from lesson 10, B35, B36, B38 and B39 from planning lesson 11 and its scope review, B40 from lesson 12).
- **Toolchain:** Node 24 (`.nvmrc` `24`, `engines.node` `24.x`, `engineStrict`), pnpm 12 through Corepack, TypeScript 6.0 (held below 6.1), ESLint 10 flat config with `eslint-plugin-import-x` and `eslint-plugin-boundaries` 7, Next.js 16, Vitest, PostgreSQL 17 in tests and CI. The public site (`apps/www`) is Astro 7, deployed with Wrangler 4 as a Cloudflare Worker.
- **Packages by layer:** foundation in `packages/foundation/*`, platform in `packages/platform/*`, features in `packages/features/*` (the dev-only sandbox providers sit in `packages/features/_sandbox/*`, each its own feature). The registry, `eslint-plugin-sidekick`, `ops` and `test-utils` are singletons at the root of `packages/`. A package anywhere else fails `pnpm lint`.

## Commands

```bash
pnpm dev
pnpm build
pnpm lint
pnpm typecheck
pnpm format
pnpm prettier:check
pnpm test
pnpm test:integration
pnpm db:generate
pnpm db:migrate
pnpm ops:entitlements:grant --email <email> --all [--apply]
```

`db:generate`, `db:migrate` and `ops:*` need the root `.env.local`; only the root scripts load it, and Turbo passes `DATABASE_DIRECT_URL` through to the `db:*` tasks. `db:migrate` runs each package's migrations in dependency order (core first). Generate one package's migration with `pnpm db:generate --filter=<package> -- --custom --name=<name>`. `ops:*` scripts print a plan and write only with `--apply`. Never commit secrets. `test:integration` builds one throwaway PostgreSQL 17 from every package's migrations and runs each package's integration tests against it; it needs the tools installed locally and is never cached.

## Always true

- Do not invent product scope. Read the relevant PRD and phase note first.
- **Keep the MVP small** ([[00-principles/sidekick/principle.smallest-useful-mvp|Smallest Useful MVP]], D321). Before you plan a requirement, ask: will Pratik use it in the first month, and does adding it later need a data migration? If both answers are no, tell Pratik directly that it is too elaborate and put it in the backlog. This holds for Pratik's own ideas too.
- **A module the caller doesn't have never answers** ([[03-system-design/functional-design/04-synergy/00-overview|D324]]). Every route that names an entity checks that entity's entitlement (403), and every module has integration tests with its feature turned off. The UI may offer all modules or none; the API never relies on that.
- Preserve dependency direction ([[03-system-design/non-functional/monorepo/dependency-flow|dependency flow]]): apps, the registry, features, platform and foundation, top to bottom; a layer may import any layer below it, never one above it or a sibling in its own layer, and packages never import apps. Platform packages never import each other. `packages/ops` (privileged scripts) may import the registry, platform and foundation, and nothing may import it. The public site (`apps/www`) may import foundation except `core`, and nothing imports it (D258). `pnpm lint` enforces it.
- Mutations stay in the API layer. Every App Router route handler is wrapped in `withApiGuard` (lint rule `require-api-guard`); Server Actions, the Pages Router and custom `pageExtensions` are banned. Outside `src/app/api/**/route.ts`, the App never imports `@sidekick/core/db`, `@sidekick/core/api` or a package's `/server` ([[D269]], lint): UI code calls the API. The API stays inside `apps/app` until Phase 9 ([[D270]]); don't propose splitting it out before then unless it must deploy or scale on its own.
- **Shared SQL functions are public API.** Every package that owns tables has its own migrations and its own migrations table (`drizzle.__drizzle_migrations_<package>`), but a trigger or function another package binds (core's soft-delete functions) is a contract: change it only in a way every caller survives. `CREATE OR REPLACE` changes it for every package at once, with no error ([[03-system-design/non-functional/database/migration|Migration]]).
- User-data queries go through `withRLS`, the only public database entry point. Raw Drizzle and admin Supabase clients are server-only and lint-restricted to the wrappers that need them. The one privileged path is `packages/ops`'s `withPrivilegedDb` (`DATABASE_DIRECT_URL`, bypasses RLS), for dev seeds, provisioning and break-glass scripts only.
- **Inside a package, import the defining file, never a barrel** ([[08-ai-coding-harness/architecture-invariants|Imports inside a package]], D275): `from '../contracts/entity'`, not `from '../contracts'`. Lint (`sidekick/no-barrel-imports`) enforces it.
- **A package with several nouns has one folder for each noun, with the layers inside it** ([[08-ai-coding-harness/architecture-invariants|Folders inside a package]], D332): `tags/api/apply-tag.ts`, `tags/repository/tags.ts`. Imports go `api` → `repository` → `db`, and lint enforces it. Copy Synergy's layout.
- **Decide in a pure function, act in a thin shell** (D276); a generic helper only on the third case. **One noun, "relationship"** (D277). **Read every `jsonb` column through one mapper that parses with the contracts schema** (D278). **Never cache authorization across requests** (D279). **Never regenerate or squash migration history** (D280). **A write that adds or changes a relationship needs both ends unlocked; a removal does not** (D281). All in [[08-ai-coding-harness/architecture-invariants|Architecture Invariants]] and the pages they name.
- **A malformed path id answers 404 `not_found`**, the same as a missing or foreign id, in every handler ([[03-system-design/functional-design/04-synergy/00-overview|D282]]). The handler checks the id with `z.uuid()` before it queries.
- **Status codes** ([[03-system-design/functional-design/04-synergy/00-overview|D287]]): 400 for a request of the wrong shape, 422 for a well-formed request a rule refuses, 409 for a conflict with a row's state. Each 422 refusal gets its own code; `validation_failed` stays a 400 with `issues`.
- **A database-tied type ends in `Row` or `Rows`**, composites included; a contract type has no suffix ([[08-ai-coding-harness/architecture-invariants|D284]]). **Rows with different shapes are a union on the column that names the shape**, in the row type, the contract and the mapper, never one type with optional fields ([[08-ai-coding-harness/architecture-invariants|D331]]).
- **Every function name is a verb phrase** (D273, [[08-ai-coding-harness/architecture-invariants|Function names]]): `create*` builds a value, `to*` converts, `add*` only when it changes its argument.
- Syncable entities use client-generated IDs and soft deletes; APIs are idempotent ([[03-system-design/non-functional/api/idempotent-api|D272]]: a create repeats safely by client id or `Idempotency-Key`, an update is a `PATCH` of the end state, a repeated delete is 200, every mutation's test runs twice).
- User-visible copy belongs in `packages/foundation/copy` until lesson I1, then in each package's catalog ([[03-system-design/non-functional/content/internationalization|Internationalization]]). `@sidekick/ui` holds no words: labels are props.
- Project vocabulary lives in `content/docs/07-glossary/`, one page per term (D226). When a skill asks for `CONTEXT.md`, write or update the glossary page instead; never create a `CONTEXT.md`.
- **`apps/www` is temporary** ([[03-system-design/functional-design/05-public-site/00-overview|Public site]], D256): favour speed there. No CSS modules, no i18n, no extra strictness, and don't propose App-grade structure or tests for it. What still binds: the privacy and datum gates, `publish: true`, no URL changes, the `site` boundaries element, Prettier and green CI. Its replacement follows every rule.
- **UI is native first** (D255): use the platform (`dialog`, `popover`, `details`, native inputs and validation) before any library; Mantine leaves the App in lesson M1, so add no new Mantine component.
- Prefer Server Components; use Client Components only for necessary interactivity.

## How changes land

- `main` accepts changes only through a branch and pull request. The CI `checks` job (`prettier:check`, `check:content`, `lint`, `typecheck`, `build`, `test`, `test:integration`) must pass; merges are squash-only.
- **Branch names say what the change is** (Pratik, 2026-11-14): `<type>/<scope>/<description>`, lowercase kebab-case, with the scope left out when the change has none. The type is a [Conventional Commits](https://www.conventionalcommits.org/) type, the same word that starts the squash-merge title: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `ci`, `build` or `perf`. The scope is the package or area (`synergy`, `core`, `www`, `vault`). For example `feat/synergy/entity-index`, `fix/core/rls-empty-setting`, `docs/synergy/lesson-3-close-out`, `chore/sql-prettier-formatting`. Use this form even when a tool or session assigns another branch name (Pratik, 2026-11-14), and give the PR a title in the same form.
- Husky + lint-staged run Prettier on staged files before each commit, then `pnpm check:content`.
- Renovate opens dependency PRs every Monday: minor and patch grouped and auto-merged on green `checks`, majors one PR each for review ([Dependency Dashboard](https://github.com/mehtapratik/sidekick/issues/6)). Do not hand-bump what `renovate.json` holds back: Node is never updated by Renovate, `@types/node` stays on 24.x, TypeScript stays below 6.1.

## Verify the way it really runs

- After a toolchain or config change, bypass Turbo's cache (`pnpm turbo build --force`, likewise `lint`, `typecheck`). A cached result hid a TypeScript 6 build failure; CI has no cache.
- Probe a lint rule through `pnpm lint`, which runs ESLint from inside each package, not from the repo root. Boundaries enforced nothing until `boundaries/root-path` was set, while root-level probes passed.
- Prove a guard by watching it fail. The RLS proof caught `max_pipeline: 0` breaking every transaction; only `prepare: false` stays in the pooler config.

## At the end of a phase

Everything about a phase lives in its folder under `04-phases/`, named by number and nickname (`03-synergy/`): `00-plan.md`, `02-walkthrough.md`, `03-notes.md`, and one `00-lessons/lesson-N-slug/` folder per lesson (`lessons/` in Phase 2) holding `00-brief.md`, `01-walkthrough.md` and `02-notes.md`. The number prefixes set the order in the site's folder view and don't appear in URLs. Write the step-by-step walkthrough, mark the plan note complete, and record learnings in `notes.md` (private, `publish: false`).

**A walkthrough is reproducible** (Pratik, 2026-11-24): someone else, or Pratik later, repeats the lesson from the page alone and ends with the same result. Every step gives where (the file path, or the folder a command runs from), exactly what to type (the final code as merged, copied from the repo, never from memory; a whole file, or the exact edit for a small change; every command), and how to verify it (the check to run and its expected result: test counts, the generated SQL, the error a planted mistake gives). The explanation goes under the code, never in place of it. Lesson 3's walkthrough is the model.

## Read the smallest relevant guidance

| Task                                   | Read first                                                                                                                                                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product scope / feature work           | [[04-phases/living-plan\|content/docs/04-phases/living-plan.md]]                                                                                                                                                                               |
| API, database, or security             | [[08-ai-coding-harness/database-and-security\|content/docs/08-ai-coding-harness/database-and-security.md]]                                                                                                                                     |
| Tooling or package layout              | [[08-ai-coding-harness/architecture-invariants\|content/docs/08-ai-coding-harness/architecture-invariants.md]]                                                                                                                                 |
| Environment or commands                | [[08-ai-coding-harness/commands-and-environment\|content/docs/08-ai-coding-harness/commands-and-environment.md]]                                                                                                                               |
| Why a rule exists, or what was decided | [[06-decisions/log\|content/docs/06-decisions/log.md]]                                                                                                                                                                                         |
| AI, context, or RAG                    | [[03-system-design/functional-design/03-ai/context-assembler\|Context Assembler]] → [[03-system-design/functional-design/01-core-drive/00-tiered-context-model\|tiered context]] → [[03-system-design/non-functional/rag/00-rag\|RAG]] |

For an unfamiliar cross-cutting task, use the [[tag-taxonomy|tag taxonomy]] to select notes before reading broadly.

When a document disagrees with code, identify and resolve the discrepancy before expanding the implementation. Update the vault note with a changed `version` when its contract changes.
