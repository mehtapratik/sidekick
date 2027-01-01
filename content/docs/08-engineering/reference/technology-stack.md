---
publish: true
id: system-design.technology-stack
title: Technology Stack
created: 2026-09-19
updated: 2027-01-01
kind: guidance
version: 1.2.0
tags:
   - guidance
   - typescript
   - nextjs
   - drizzle
   - postgresql
   - pnpm
---

This inventory includes planned choices. Check the [[04-phases/living-plan|living plan]] for rollout and package manifests for installed versions.

| Layer        | Choice                                                        |
| ------------ | ------------------------------------------------------------- |
| Frontend     | Next.js 16 App Router                                         |
| Language     | TypeScript Strict                                             |
| DB           | Supabase PostgreSQL                                           |
| ORM          | Drizzle ORM                                                   |
| Styling      | CSS modules and `ui` on native HTML (Mantine until lesson M1) |
| i18n         | next-intl (from lesson I1)                                    |
| Editor       | Tiptap                                                        |
| AI SDK       | Vercel AI SDK                                                 |
| LLM          | Provider-agnostic router (default: Anthropic Claude)          |
| Embeddings   | OpenAI text-embedding-3-small                                 |
| Monorepo     | Turborepo + pnpm                                              |
| Hosting      | Vercel (App), Cloudflare Workers (public site)                |
| Public site  | Astro, static, temporary                                      |
| Native Shell | Capacitor                                                     |

See [[03-system-design/non-functional/monorepo/dependency-flow|Dependency Flow]], [[03-system-design/non-functional/css/native-ui|Native UI]] and [[03-system-design/non-functional/content/internationalization|Internationalization]] for design decisions.
