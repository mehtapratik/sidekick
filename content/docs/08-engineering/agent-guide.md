---
publish: true
id: harness.agent-guide
title: Agent Guide
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.31.0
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

# Sidekick agent guide

At the start of every session, load the `kitarp` skill and follow it. If your tool cannot load skills, read their Markdown files directly. Start with `.agents/skills/kitarp/SKILL.md`.

## About Sidekick

Sidekick is an AI-assisted personal operating system designed to help people understand themselves, pursue their goals and learn from experience.

The repository contains two Obsidian vaults.

- `content/docs/` holds the project documentation.
- `content/writings/` holds the user’s personal writings.

Start with the note most relevant to the user’s request. Don’t load either vault in its entirety. Only access personal writings when the task requires it.

## How to work with the user

The user is building Sidekick to learn full-stack development. Follow the mentoring and collaboration instructions in `kitarp`.

The user chooses who implements each piece and can change their mind at any time. Follow the rules for paired and unattended sessions in `kitarp`. You have standing approval to implement `@sidekick/ui` components for review.

## Ground rules

- **Check the scope.** Read the relevant product requirements and phase plan before proposing or building a feature. Don’t invent requirements.
- **Keep the MVP small.** Will the user need this in the first month? Would adding it later require a data migration? If both answers are no, explain why it can wait and put it in the backlog, even if the user suggested it.
- **Respect package boundaries.** Check the dependency rules before adding an import across packages. Keep database access out of the UI and mutations in the API.
- **Enforce access on the server.** Wrap every API route in `withApiGuard`. Check access to each entity’s module, even when the UI hides unavailable features. Use `withRLS` for user data. Only `packages/ops` may bypass row-level security.
- **Protect secrets and migration history.** Never commit secrets. Never regenerate or squash migration history.
- **Keep the docs and code in sync.** Resolve discrepancies before extending the implementation. Update affected docs in the same pull request as the code. Bump a note’s `version` when its contract changes.

## Where to find guidance

Start in `content/docs/08-engineering/`. The table lists common tasks. If a task is missing or spans several areas, search that folder and its subfolders for relevant guidance before proceeding. Use the [[08-engineering/tag-taxonomy|Tag Taxonomy]] to find related notes elsewhere in `content/docs/`.

| Task | Start here |
| --- | --- |
| Plan a feature or find the next lesson | [[04-phases/living-plan\|Living Implementation Plan]], then the relevant phase plan and product requirements |
| Add a package or change dependencies | [[08-engineering/feature-package-work\|Feature Package Work]] and [[03-system-design/non-functional/monorepo/dependency-flow\|Dependency Flow]] |
| Write, refactor or review code | Coding Standards (`coding-standards.md`), including [[08-engineering/best-practices\|Best Practices]]. Follow the links for the areas you’re working on. |
| Organize code or define an endpoint | [[08-engineering/architecture-invariants\|Architecture Invariants]] |
| Work on APIs, databases, permissions or security | [[08-engineering/database-and-security\|Database and Security]] (`database-and-security.md`) |
| Build App UI or write interface copy | [[03-system-design/non-functional/css/native-ui\|Native UI]] and [[03-system-design/non-functional/content/internationalization\|Internationalization]]. Add no new Mantine components. Lesson M1 removes Mantine. |
| Change `apps/www` | Read `apps/www/AGENTS.md`, then [[03-system-design/functional-design/05-public-site/00-overview\|Public Site: System Design]]. The temporary public site has its own rules. |
| Work on AI or retrieval | [[03-system-design/functional-design/03-ai/context-assembler\|Context Assembler]] → [[03-system-design/functional-design/01-core-drive/00-tiered-context-model\|Tiered Context Model]] → [[03-system-design/non-functional/rag/00-rag\|RAG]] |
| Run commands or configure the environment | [[08-engineering/commands-and-environment\|Commands and Environment]] |
| Understand a past decision | [[06-decisions/log\|Decisions Log]] |
| Write or review documentation | Load `zinser` from `.agents/skills/zinser/SKILL.md`. |
| Define a project term | Use one page per term in `07-glossary/`. Never create `CONTEXT.md`. |
| Finish a lesson or phase | [[08-engineering/lesson-and-phase-completion\|Lesson and Phase Completion]]. Use the checklist for the milestone you are closing. |

## Verification and delivery

- After a toolchain or configuration change, bypass Turbo’s cache. Run `pnpm turbo build --force`, `pnpm turbo lint --force` and `pnpm turbo typecheck --force`.
- Test lint rules through `pnpm lint` so ESLint runs inside each package. Prove a guard works by showing that it rejects a case it should block.
- Name branches `<type>/<scope>/<description>` in lowercase kebab-case, as in `docs/synergy/lesson-3-close-out`. Omit the scope when none applies. Use this form even when a tool assigns another name.
- Use Conventional Commits for pull request titles, as in `docs(synergy): close out lesson 3`. Match the branch type and scope. Omit the parentheses when there is no scope. Start the summary in lowercase. The title becomes the squash commit subject on `main`.
- Submit changes to `main` through a pull request. Wait for the CI `checks` job to pass and use squash merge only.
