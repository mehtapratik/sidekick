---
publish: true
id: harness.best-practices
title: Engineering Overview
created: 2026-09-19
updated: 2027-01-02
kind: guidance
version: 1.6.0
tags:
   - guidance
   - agent-guidance
   - discovery
---

Use the rows that match your task. Combine them when a change crosses boundaries. For example, a Synergy endpoint needs TypeScript, naming, Synergy, API and security. Add database guidance when it touches storage.

## Find a rule

| Task | Read |
| --- | --- |
| Write or review TypeScript | [[08-engineering/standards/typescript\|TypeScript]] and [[08-engineering/standards/naming\|Naming]] |
| Work on a feature or use a shared service | Check `standards/features/` for each affected area, including [[08-engineering/standards/features/synergy\|Synergy]] |
| Place code or change imports | [[08-engineering/standards/package-structure\|Package structure]] and [[03-system-design/non-functional/monorepo/dependency-flow\|Dependency flow]] |
| Change dependencies | [[08-engineering/standards/dependencies\|Dependencies]] |
| Implement an endpoint | [[08-engineering/standards/api\|API]] and [[08-engineering/standards/security\|Security]] |
| Change queries, tables or permissions | [[08-engineering/standards/database\|Database]] and [[08-engineering/standards/security\|Security]] |
| Build App UI or write copy | [[08-engineering/standards/react\|React and interface copy]], [[03-system-design/non-functional/css/native-ui\|Native UI]] and [[03-system-design/non-functional/content/internationalization\|Internationalization]] |
| Write or review tests | [[08-engineering/standards/testing\|Testing]] |
| Choose a model or share context | [[08-engineering/standards/ai-data-handling\|Data privacy when using AI]] |
| Work on AI or retrieval | [[03-system-design/functional-design/03-ai/context-assembler\|Context assembler]] → [[03-system-design/functional-design/01-core-drive/00-tiered-context-model\|Tiered context model]] → [[03-system-design/non-functional/rag/00-rag\|RAG]] |

## Complete a task

- [[08-engineering/workflows/running-lessons|Running Lessons]] covers preparation through phase completion. Start new work with the [[04-phases/living-plan|living plan]], phase plan and relevant product requirements.
- [[08-engineering/workflows/adding-a-package|Adding a Package]]
- [[08-engineering/workflows/updating-dependencies|Updating Dependencies]]
- [[08-engineering/workflows/running-tests|Running Tests]]
- [[08-engineering/workflows/database-migrations|Database Migrations]]
- [[08-engineering/workflows/developing-lint-rules|Developing Lint Rules]]
- [[08-engineering/workflows/docs-pr-review|Reviewing a Docs Pull Request]]

## Look something up

Use [[08-engineering/reference/technology-stack|Technology stack]], [[08-engineering/reference/commands|CLI commands]], [[08-engineering/reference/environment|Environment variables]] or [[08-engineering/reference/tag-taxonomy|Tag taxonomy]]. Check the [[08-engineering/reference/tag-taxonomy#Find an existing tag|local tag index]] for all documentation tags. Search this folder and its subfolders if a task is missing.

Keep actionable rules here. Link to System Design for rationale and the [[06-decisions/log|Decisions log]] for history. If engineering guidance conflicts with its linked System Design note, follow System Design and correct the engineering note in the same pull request. Define each term on its own page in `07-glossary/`. Never create `CONTEXT.md`. See the [[08-engineering/agent-guide|Sidekick agent guide]] for session and delivery rules.

## Scope decisions

**D33** `rule` #product #metadata: Every metadata field a user or bot fills in is optional; Sidekick's own bookkeeping (ids, counters, timestamps) stays out of the user's way. [[principle.individual-first|Individual first]] derived-from [[D1]]

**D34** `rule` #product #planning: Ask of every item what it costs to add later. A new endpoint or a stylesheet waits; a data migration across every record, or a change to every caller of a shared contract, ships now. A foundation needs a planned, near-term use. [[principle.cost-to-add-later|Cost to add later]] derived-from [[D2]]
