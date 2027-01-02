---
publish: true
id: harness.tag-taxonomy
title: Tag Taxonomy
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.4.0
tags:
   - guidance
   - taxonomy
   - discovery
---

Use frontmatter tags to find the smallest authoritative set of notes for a task. Tags are lower-kebab-case, additive, and limited to high-signal concepts.

## Find an existing tag

Before adding a tag, check the complete local index. Run these commands from the repository root.

```bash
pnpm -C apps/www exec node scripts/document-tags.mjs
pnpm -C apps/www exec node scripts/document-tags.mjs rls
```

The first command lists every tag in `content/docs/` alphabetically with its counts and categories. The second lists every note that uses `rls`. Replace `rls` with any tag. Both commands include unpublished and retired notes and exclude personal writings.

- **Notes** counts distinct notes across all three sources.
- **Frontmatter** counts notes that list the tag in `tags`.
- **Datums** counts individual datums that use the tag, once per datum.
- **Inline** counts each mention in other prose. For example, “Use #rls policies on the table” adds one inline mention. Tags in code examples do not count.

The [public documentation tag index](/document-tags/) includes only current published notes. Expand a tag to see its notes.

## Tag groups

Reuse the most specific tag that fits. Combine a subject such as `api`, a technology such as `drizzle`, a constraint such as `rls` or a module such as `synergy` with a document role such as `system-design` or `guidance`.

A tag may belong to several categories. For example, `rls` appears under Database and Security. New tags appear automatically under Uncategorized until you assign them to one or more categories in `apps/www/src/lib/document-tags.ts`.

`private` is retired. Only `publish: true` puts a page on the public site, and the site's build fails if a published page still carries `private`.

## Retrieval rules

1. Filter by a domain and a document role first, such as `api` + `system-design`.
2. Read the area's overview page (such as the [[03-system-design/functional-design/04-synergy/00-overview|Synergy overview]]) before detailed notes if the task crosses a system boundary.
3. Follow `applies_to`, `depends_on`, `supersedes`, and `aliases` when present.
4. Prefer a current canonical note over a similarly named historical note.
5. Add a tag only when it makes a future task query materially narrower; do not add generic tags such as `implementation`.
