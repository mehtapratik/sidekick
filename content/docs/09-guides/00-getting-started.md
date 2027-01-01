---
publish: true
id: guides.getting-started
title: Getting Started
created: 2026-12-31
updated: 2027-01-01
kind: guidance
version: 1.0.1
tags:
   - guidance
---

Sidekick is a web app with modules that share data. The project lives in one repository, along with its documentation and public site.

To run the current version, follow [[09-guides/01-local-development-setup|Local Development Setup]]. To recreate the project one lesson at a time, start with [[09-guides/02-building-sidekick|Building Sidekick]].

## Where to find the code

| Folder | Contents |
| --- | --- |
| `apps/app/` | The web app and its API routes |
| `apps/www/` | The public site that publishes the docs and writings |
| `packages/foundation/` | Shared code for authentication, database access, UI components and text |
| `packages/platform/` | Services shared by apps, including Synergy |
| `packages/features/` | Individual features, including sample notes and tasks for testing |
| `packages/features-registry/` | The list of registered features |
| `packages/ops/` | Administrative scripts |
| `packages/test-utils/` | Shared test helpers |
| `packages/eslint-plugin-sidekick/` | Custom lint rules |
| `scripts/` | Repository checks and test database setup |
| `content/` | Project documentation and essays |

## Where to find answers

The project documentation lives in `content/docs/`. Pages marked `publish: true` appear on [arkive.blog](https://arkive.blog).

- **What should Sidekick do?** Read the product requirements in `02-prd/`.
- **How does it work?** Look in `03-system-design/functional-design/` for individual features and `03-system-design/non-functional/` for shared concerns such as security and hosting.
- **What are we working on?** Start with the [[04-phases/living-plan|implementation plan]]. Each phase in `04-phases/` has a plan. Lesson briefs describe the work. Walkthroughs show how to repeat it.
- **Why did we choose this approach?** Search the [[06-decisions/log|decision log]] by topic or date.
- **What does a term mean?** See the [full glossary in the repository](https://github.com/mehtapratik/sidekick/tree/main/content/docs/07-glossary). Only some entries appear on the site.
- **Which coding rules apply?** Start with [[08-ai-coding-harness/architecture-invariants|Architecture Invariants]]. The repository’s `AGENTS.md` points to guidance for specific tasks.

## How we track decisions

A **datum** is a single statement with a permanent ID. It can record a requirement, a rule or a decision. For example, [[D336]] describes what a read request can see and change.

We record each decision on the page it affects. The decision log records the original date and links to that page. Its Decision History section lists later changes. The [Datum Index](https://arkive.blog/datums/) lists all published datums.

When code changes, update the affected docs in the same pull request. Changes reach `main` after the automated checks pass.
