---
publish: true
id: plan.phase-5-zinsser-v1-writing-editor-first
title: Zinsser
created: 2026-09-19
updated: 2026-12-24
kind: plan
version: 1.0.2
tags:
   - plan
   - living-plan
   - phase-5
   - taxila
   - zinsser
   - api
   - mantine
   - ai
   - embedding
status: planned
depends_on:
   - "[[04-phases/04-taxila/00-plan]]"
---

**Zinsser** is Phase 5: the writing module. Scope: the Tiptap editor shared with Taxila, JSON storage and Markdown export. The AI writing coach waits for the AI layer in [[04-phases/06-alter-ego/00-plan|Alter Ego]].

> **Milestone:** A proper writing experience with Tiptap. Taxila and Zinsser share the editor component. This is where the app starts feeling real.
> **Learning payoff:** Tiptap configuration, rich text as JSON storage, markdown export, editor extensions.
> **Prerequisite:** Write the Zinsser PRD in `content/docs/02-prd/` before starting.
> **From the Synergy PRD:** this phase also gets word and sentence anchors, as `anchor` marks in the content ([[02-prd/03-features/01-synergy/08.prd.features.synergy.scope-and-phases#Rest of the MVP (lands with the modules that need it)|its list]]). [[04-phases/03-synergy/01-checkpoint-3a/00-brief|Checkpoint 3a]] decides which phase builds the shared editor. The tasks below do not have them yet.
> **Scope note:** This phase is the editor only. Zinsser's AI-coach layer (style profile trained on your writing, point-by-point feedback, repeated-mistake tracking) depends on the AI layer and is sequenced after Phase 6 — see Backlogged item B2.

| #    | Task                                                                                        | Complexity | Learning |
| ---- | ------------------------------------------------------------------------------------------- | ---------- | -------- |
| 5.1  | Install Tiptap dependencies in `packages/foundation/ui`                                                | 🟢         | ✍️       |
| 5.2  | Build a `<RichTextEditor>` component in `packages/foundation/ui` using `@mantine/tiptap`. It sets `enableContentCheck`, and it never saves a note that it could not read ([[D338]]) | 🟡         | ✍️ 🎨    |
| 5.3  | Configure extensions: Bold, Italic, Heading, BulletList, OrderedList, Code, Link, Image     | 🟡         | ✍️       |
| 5.4  | Implement JSON storage — editor outputs `editor.getJSON()` for storage                      | 🔴         | ✍️       |
| 5.5  | Implement markdown export — `editor.storage.markdown.getMarkdown()` for embedding pipeline  | 🔴         | ✍️       |
| 5.6  | Make editor mobile-friendly (touch targets, mobile toolbar)                                 | 🟡         | ✍️ 📱    |
| 5.7  | Swap plain textarea in Taxila notes editor for `<RichTextEditor>`                           | 🟢         |          |
| 5.8  | Create `packages/features/zinsser` with its own schema                                      | 🟡         | 📦 🗄️    |
| 5.9  | Define `documents` table — similar shape to `notes` but with `type` (essay, journal, draft) | 🟡         | 🗄️       |
| 5.10 | Implement full API routes for Zinsser (same pattern as Taxila)                              | 🟡         | 🧩       |
| 5.11 | Register the `zinsser` feature: its `MANIFEST` in `ALL_FEATURES`, and the `document` entity type in its own `LINKABLE_TYPES`                     | 🟢         |          |
| 5.12 | Make Zinsser reachable via the command palette (`/writing`)                                 | 🟡         | 🧩 🎨    |

**Phase 5 Exit Criteria:** The rich text editor is shared, reusable, stores JSON, exports markdown. Taxila and Zinsser both use it.

---
