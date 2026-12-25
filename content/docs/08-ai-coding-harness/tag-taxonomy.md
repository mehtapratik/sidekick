---
publish: true
id: harness.tag-taxonomy
title: Tag Taxonomy
created: 2026-09-19
updated: 2026-12-24
kind: guidance
version: 1.1.1
tags:
   - ai-coding
   - agent-guidance
   - taxonomy
   - discovery
---

# Tag taxonomy

Use frontmatter tags to find the smallest authoritative set of notes for a task. Tags are lower-kebab-case, additive, and limited to high-signal concepts.

## Tag groups

- **Domain:** `api`, `database`, `security`, `authentication`, `monorepo`, `nextjs`, `ai`, `rag`, `observability`, `cli`, `pwa`, `testing`.
- **Technology:** `supabase`, `drizzle`, `postgresql`, `typescript`, `eslint`, `prettier`, `pnpm`, `turborepo`, `vercel`, `mantine`, `vitest`.
- **Cross-cutting constraint:** `rls`, `api-guard`, `soft-delete`, `idempotency`, `repository-pattern`, `embedding`, `graph`.
- **Product module:** `taxila`, `zinsser`, `core-drive`, `alter-ego`, `war-room`, `factory`, `parrot`.
- **Document role:** `prd`, `system-design`, `plan`, `walkthrough`, `guidance`, `glossary`. A decision has no tag of its own: it lives in the page about the thing it decides, and the [[06-decisions/log|decisions log]] lists them all.

`private` is retired. Only `publish: true` puts a page on the public site, and the site's build fails if a published page still carries `private`.

## Retrieval rules

1. Filter by a domain and a document role first, such as `api` + `system-design`.
2. Read the area's overview page (such as the [[03-system-design/functional-design/04-synergy/00-overview|Synergy overview]]) before detailed notes if the task crosses a system boundary.
3. Follow `applies_to`, `depends_on`, `supersedes`, and `aliases` when present.
4. Prefer a current canonical note over a similarly named historical note.
5. Add a tag only when it makes a future task query materially narrower; do not add generic tags such as `implementation`.
