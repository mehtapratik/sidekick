---
publish: true
id: plan.phase-4-taxila-v1-knowledge-management
title: Taxila
created: 2026-09-19
updated: 2026-12-31
kind: plan
version: 1.1.0
tags:
   - plan
   - living-plan
   - phase-4
   - taxila
   - api-guard
   - rls
   - drizzle
   - api
   - authentication
status: planned
depends_on:
   - "[[04-phases/03-synergy/00-plan]]"
---

**Taxila** is Phase 4: the first product module, a knowledge base of atomic notes and sources. Scope: notes and knowledge sources you can create, enrich with metadata, link and browse through the command palette. Every later module follows its pattern.

> **Milestone:** The first product module, end-to-end: atomic notes and knowledge sources you can create, enrich with metadata, link, and browse — reached through the command-palette shell. Every future module follows this pattern.
> **Learning payoff:** The complete feature loop: PRD → schema → migration → operations → UI. Polymorphic content design. Command-palette UX.
> **Prerequisite:** Write the Taxila PRD in `content/docs/02-prd/` before starting (new convention).
> **From the Synergy PRD:** this phase also gets `derived-from` links between narratives and datums, the supersede confirmation, and anchors in Taxila's editor ([[02-prd/03-features/01-synergy/08.prd.features.synergy.scope-and-phases#Rest of the MVP (lands with the modules that need it)|its list]]). The tasks below do not have them yet.

| #    | Task                                                                                                                                                                             | Complexity | Learning |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------- |
| 4.1  | Write Taxila PRD in `content/docs/02-prd/` — source types, note anatomy, metadata model, MVP cut                                                                                         | 🟡         |          |
| 4.2  | Create `packages/features/taxila` with its own `package.json`, tsconfig, and Drizzle config                                                                                      | 🟡         | 📦 🗄️    |
| 4.3  | Define `notes` table schema — `id` (client UUID), `userId`, `title`, `content`, `createdAt`, `updatedAt`, `deletedAt`, `embeddingStatus`; and `note_versions`, the text of each version (below) | 🔴         | 🗄️       |
| 4.4  | Define `knowledge_sources` table — `sourceType: 'link' \| 'captured' \| 'markdown'`, `url`, `content`, same syncable + `embeddingStatus` columns (a bookmark is a `link` source); and its versions table (below) | 🔴         | 🗄️       |
| 4.5  | Migration: RLS policy + trigger bindings on both tables, from their delete model (below)                                                                              | 🔴         | 🔐 🗄️    |
| 4.6  | Register the `taxila` feature: its `MANIFEST` in `ALL_FEATURES`, and its entity types (`note`, `knowledge_source`) in its own `LINKABLE_TYPES`, which the registry collects ([[03-system-design/functional-design/00-feature-system/registry\|registry]])                                                                                      | 🟢         | 📦       |
| 4.7  | Implement the operations of both entities (create, read, save, delete, list), one file for each, with its contract, its endpoint and its queries together ([[D332]]). They use the four calls of Synergy ([[D337]]) | 🔴         | 🗄️       |
| 4.8  | Mount them as the routes `/api/taxila/notes` and `/api/taxila/sources` (soft-delete only) with `withApiGuard`, the `taxila` feature key and the `taxila:read`/`taxila:write` scopes | 🔴         | 🧩 🔐    |
| 4.9  | Wire metadata enrichment: tag notes/sources and link related concepts via Synergy (Phase 3)                                                                              | 🟡         | 🗄️ 🧩    |
| 4.10 | Build the **command-palette shell** — a single centered command box (Cmd+P style) for navigation and actions; replaces the placeholder sidebar dashboard as the primary surface  | 🔴         | 🧩 🎨    |
| 4.11 | Build Taxila list + detail/edit pages, reachable via the palette                                                                                                                 | 🟡         | 🧩 🎨    |
| 4.12 | "New note" / "new source" flows with client-generated UUIDs and a default title (below); soft-delete with confirmation                                                              | 🟡         | 🧩 🎨    |
| 4.13 | Enable the `taxila` feature for your own account with `pnpm ops:entitlements:grant`. Your first real note comes after this, so the backup of [[backlogged-unplanned#B42 — a backup, and a test that opens it\|B42]] works first | 🟢         |          |
| 4.14 | Manually test the full loop via both palette-driven UI and direct API calls (curl/Postman)                                                                                       | 🟢         |          |

**Phase 4 Exit Criteria:** Notes and knowledge sources can be created, enriched with tags/links, edited, listed, and soft-deleted through the command-palette-driven UI. The API layer enforces auth and feature entitlement. All queries filter `where(isNull(table.deletedAt))`.

**A new note exists before its first word.** **New** creates the note at once, with an empty body and a default title from `@sidekick/copy` (Synergy lesson 9; Pratik, 2026-12-31). So the links panel can link the note before anyone types: `POST /relationships` answers 404 for a note that does not exist. Taxila's API refuses an empty title, as the sandbox does, so each link, list and search result has a name to show. When the user clears the title, the app sends the default title, or the next autosave fails with 400. Still open: what happens to a new note that nobody edits.

**The text of each version.** Synergy logs the number, the time and the change note of each version, not the text: keeping the content of a version is each module's job ([[02-prd/03-features/01-synergy/01.prd.features.synergy.entities|Entities]]). So each entity type of Taxila that has text gets a versions table, append-only like Synergy's `version_log`: the entity's id, the version, the title, the content and the time.

- A save that starts a new version first copies the stored text into this table, with the number of the version that ends, in the same transaction. The table then has the last text of each past version, and the note has the text of the current one.
- A create and a revision copy nothing, so the table stays small.
- Do not store the text at the start of a version. A new note has an empty body, so the stored text of version 1 would be empty.

Example: a principle says "No work after 6 pm", and a task cites it. The principle changes, and the task shows a red dot. Its author asks what the principle said before, and only this table can answer. The MVP has no screen for it. The table must exist from the first real note, because a text that nobody stored cannot come back ([[D321]]; Pratik, 2026-12-31, review before 3b). The erasure job (backlog B1) must cover it.

**Delete model and RLS for the feature tables.** Each table chooses a [[03-system-design/non-functional/database/delete-models|delete model]], names it in its schema file ([[D264]]), and takes the policy and the triggers of that model from [[03-system-design/non-functional/security/row-level-security|Row-level security]] and [[03-system-design/non-functional/database/soft-delete-support|Soft-delete support]].

Do not use the combined policy from Phase 1.1 that this plan used to show (`user_id::text = …` with `deleted_at IS NULL` in `USING`). It has two faults: the cast to text stops PostgreSQL from using the index on `user_id` ([[D172]]), and the policy refuses the soft delete itself ([[D340]], planning of Synergy lesson 11, 2026-12-23).

---
