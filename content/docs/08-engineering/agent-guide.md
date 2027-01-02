---
publish: true
id: harness.agent-guide
title: Sidekick Agent Guide
created: 2026-09-19
updated: 2027-01-02
kind: guidance
version: 1.36.0
tags:
   - guidance
   - agent-guidance
   - ai-coding
---

At the start of every session, load the `kitarp` skill and follow it. If your tool cannot load skills, read their Markdown files directly. Start with `.agents/skills/kitarp/SKILL.md`.

Then open [[08-engineering/overview|Engineering Overview]] (`content/docs/08-engineering/overview.md`). Follow only the rows for the task. For TypeScript work read `standards/typescript.md` and `standards/naming.md`. For each affected feature or service, check `standards/features/` and read its note if present. This includes [[08-engineering/standards/features/synergy|Synergy]] when a feature uses its services.

## About Sidekick

Sidekick is an AI-assisted personal operating system designed to help people understand themselves, pursue their goals and learn from experience.

The repository contains two Obsidian vaults.

- `content/docs/` holds the project documentation.
- `content/writings/` holds the user’s personal writings.

Don’t load either vault in its entirety. Only access personal writings when the task requires it.

## How to work with the user

The user is building Sidekick to learn full-stack development. Follow the mentoring and collaboration instructions in `kitarp`.

The user chooses who implements each piece and can change their mind at any time. Follow the rules for paired and unattended sessions in `kitarp`. You have standing approval to implement `@sidekick/ui` components for review.

Load `zinser` to write or review documentation. Before adding tags, use the complete local index in [[08-engineering/reference/tag-taxonomy|Tag Taxonomy]].

For `apps/www`, read `apps/www/AGENTS.md` first, then the [[03-system-design/functional-design/05-public-site/00-overview|public site design]]. The temporary site has separate rules.

## Keep project memory shared

Save project state, preferences and decisions only in `content/docs/`. Never store them in a coding tool’s memory, settings, user profile, hidden folders or local instruction files.

Update the smallest relevant note. Put shared preferences in this guide, implementation rules in their engineering standard and decisions in the document they affect. For unfinished work, record the last verified result, open question and next step in the current lesson notes or phase plan. When resuming, check the handoff against the current branch.

The repository is public. `publish: false` keeps a note off the site, but anyone can read it on GitHub. Keep secrets, personal data, private preferences and chat transcripts out of the repository. Keep unfinished lesson notes unpublished.

## Ground rules

- **Check the scope.** Read the relevant product requirements and phase plan before proposing or building a feature. Don’t invent requirements.
- **Keep the MVP small.** Will the user need this in the first month? Would adding it later require a data migration? If both answers are no, explain why it can wait and put it in the backlog, even if the user suggested it.
- **Respect package boundaries.** Check the dependency rules before adding an import across packages. Keep database access out of the UI and mutations in the API.
- **Enforce access on the server.** Wrap every API route in `withApiGuard`. Check access to each entity’s module, even when the UI hides unavailable features. Use `withRLS` for user data. Only `packages/ops` may bypass row-level security.
- **Protect secrets and migration history.** Never commit secrets. Never regenerate or squash migration history.
- **Keep the docs and code in sync.** Resolve discrepancies before extending the implementation. Update affected docs in the same pull request as the code. Bump a note’s `version` when its contract changes.

## Verification and delivery

- After a toolchain or configuration change, bypass Turbo’s cache. Run `pnpm turbo build --force`, `pnpm turbo lint --force` and `pnpm turbo typecheck --force`.
- Test lint rules through `pnpm lint` so ESLint runs inside each package. Prove a guard works by showing that it rejects a case it should block.
- Name branches `<type>/<scope>/<description>` in lowercase kebab-case, as in `docs/synergy/lesson-3-close-out`. Omit the scope when none applies. Use this form even when a tool assigns another name.
- Use Conventional Commits for pull request titles, as in `docs(synergy): close out lesson 3`. Match the branch type and scope. Omit the parentheses when there is no scope. Start the summary in lowercase. The title becomes the squash commit subject on `main`.
- Submit changes to `main` through a pull request. Wait for the CI `checks` job to pass and use squash merge only.
- When the user asks you to review a pull request, post your findings as comments on it. Anyone may respond to them, so make each comment clear on its own. Do not push fixes unless the user asks. For a documentation pull request, also follow [[08-engineering/workflows/docs-pr-review|Reviewing a Docs Pull Request]].
- Merge only when the user approves that pull request. Approval for one does not cover the next.
