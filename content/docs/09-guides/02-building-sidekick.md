---
publish: true
id: guides.building-sidekick
title: Building Sidekick
created: 2026-12-31
updated: 2027-01-01
kind: guidance
version: 1.1.1
tags:
   - guidance
---

Start with an empty folder and follow the walkthroughs in order. Each one builds on the previous one. Run the checks at the end of each step before moving on.

The walkthroughs use the file paths and tools in place at the time. Read the notes about later changes before copying code. To run the latest version instead, follow [[09-guides/01-local-development-setup|Local Development Setup]].

## Phase 0 · Groundwork

- [[04-phases/00-groundwork/checkpoint-a/01-walkthrough|A. Create the repository and workspace]]
- [[04-phases/00-groundwork/checkpoint-b/01-walkthrough|B. Configure TypeScript and code quality checks]]
- [[04-phases/00-groundwork/checkpoint-c/01-walkthrough|C. Verify the build and development server]]
- [[04-phases/00-groundwork/checkpoint-d/01-walkthrough|D. Configure the environment, GitHub and Vercel]]

## Phase 1 · Front Door

- [[04-phases/01-front-door/02-walkthrough|Set up Supabase and authentication]]
- [[04-phases/01-front-door/01-row-level-security/01-walkthrough|Isolate user data with row-level security]]
- [[04-phases/01-front-door/02-hardening/01-walkthrough|Restrict database access and verify permissions]]

## Phase 2 · Gatekeeper

Read the [[04-phases/02-gatekeeper/02-walkthrough|phase walkthrough]] before lesson 1. Return to it after lesson 7 to verify the full request flow.

- [[04-phases/02-gatekeeper/lessons/lesson-1-feature-registry/01-walkthrough|1. Register features]]
- [[04-phases/02-gatekeeper/lessons/lesson-2-resolve-api-caller/01-walkthrough|2. Identify the caller]]
- [[04-phases/02-gatekeeper/lessons/lesson-3-entitlements/01-walkthrough|3. Check feature access]]
- [[04-phases/02-gatekeeper/lessons/lesson-4-with-api-guard/01-walkthrough|4. Guard API routes]]
- [[04-phases/02-gatekeeper/lessons/lesson-5-logging/01-walkthrough|5. Log requests]]
- [[04-phases/02-gatekeeper/lessons/lesson-6-health/01-walkthrough|6. Add a health check]]
- [[04-phases/02-gatekeeper/lessons/lesson-7-ops/01-walkthrough|7. Manage feature access from the command line]]

## Phase 3 · Synergy

- [[04-phases/03-synergy/00-lessons/lesson-0-one-repo/01-walkthrough|0. Bring the docs and public site into the repository]]
- [[04-phases/03-synergy/00-lessons/lesson-1-layer-folders/01-walkthrough|1. Organize packages by layer]]
- [[04-phases/03-synergy/00-lessons/lesson-2-per-package-migrations/01-walkthrough|2. Give each package its own migrations]]
- [[04-phases/03-synergy/00-lessons/lesson-3-entity-index/01-walkthrough|3. Index entities and track versions]]
- [[04-phases/03-synergy/00-lessons/lesson-4-sandbox-providers/01-walkthrough|4. Add sample notes and tasks]]
- [[04-phases/03-synergy/00-lessons/lesson-5-outbox/01-walkthrough|5. Record changes in an outbox]]
- [[04-phases/03-synergy/00-lessons/lesson-6-relationships/01-walkthrough|6. Connect entities through relationships]]
- [[04-phases/03-synergy/00-lessons/lesson-7-staleness/01-walkthrough|7. Flag references that need review]]
- [[04-phases/03-synergy/00-lessons/lesson-8-lists-and-supersede/01-walkthrough|8. Order lists and replace outdated entities]]
- [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/01-walkthrough|9. Save mentions in text]]
- [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|10. Link to selected text]]
- [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/01-walkthrough|11. Delete entities safely]]
- [[04-phases/03-synergy/00-lessons/lesson-12-tags/01-walkthrough|12. Add and manage tags]]
- [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/01-walkthrough|13. Test concurrent writes for race conditions]]
- [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|14. Review and refactor Synergy]]

Check the [[04-phases/03-synergy/00-plan|Synergy plan]] for the latest progress.
