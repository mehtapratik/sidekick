---
publish: true
id: plan.phase-7-war-room-factory-v1
title: War Room
created: 2026-09-19
updated: 2026-12-24
kind: plan
version: 1.0.2
tags:
   - plan
   - living-plan
   - phase-7
   - war-room
   - factory
   - core-drive
   - rls
   - api
   - offline
status: planned
depends_on:
   - "[[04-phases/06-alter-ego/00-plan]]"
---

**War Room** is Phase 7: planning and push-button execution. Scope: War Room's tasks and plans, and the first version of Factory, where one configured button creates a task without typing. The rest of Factory comes after the MVP.

> **Milestone:** Planning and push-button execution. Tasks exist; one click on a configured button (e.g., "School+Car") creates tomorrow's pickup task without typing a word.
> **Learning payoff:** Workflow/action modeling, form-defaults configuration, composing features through Synergy.
> **Prerequisites:** War Room and Factory PRDs in `content/docs/02-prd/`.
> **From the Synergy PRD:** this phase also links plans to datums and scheduled jobs, which proves links and locked states between two real modules ([[02-prd/03-features/01-synergy/08.prd.features.synergy.scope-and-phases#Rest of the MVP (lands with the modules that need it)|its list]]). The tasks below do not have it yet.
> **Context note:** War Room and Factory own **Tier 2 situational state** (current projects, priorities, goals, calendar, daily briefs — [[03-system-design/functional-design/01-core-drive/00-tiered-context-model|tiered context model]]). Once their entities exist, wire them into the Context Assembler as structured-query sources (task 7A.5). Boundary rule: they store state, never values — values live in Core Drive.

### 7A — War Room

| #    | Task                                                                                                                         | Complexity | Learning |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- | ---------- | -------- |
| 7A.1 | Create `packages/features/war-room`; define `tasks` (and optionally `plans`) schema — syncable                               | 🟡         | 📦 🗄️    |
| 7A.2 | Migration, RLS, trigger bindings, registry entry + entity types                                                              | 🟡         | 🔐 🗄️    |
| 7A.3 | Repository + guarded API routes (CRUD, soft-delete)                                                                          | 🟡         | 🧩 🔐    |
| 7A.4 | Palette-reachable UI: today view, task create/complete flows                                                                 | 🟡         | 🧩 🎨    |
| 7A.5 | Wire War Room/Factory state into the Context Assembler as Tier 2 sources (structured queries: open tasks, priorities, goals) | 🔴         | 🤖 🧩    |

### 7B — Factory v1 (MVP scope only: push-button workflows + input defaults)

| #    | Task                                                                                                                           | Complexity | Learning |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ---------- | -------- |
| 7B.1 | Create `packages/features/factory`; define `workflows` schema — name, icon, action definition (typed payload), enabled         | 🔴         | 📦 🗄️    |
| 7B.2 | Migration, RLS, registry entry                                                                                                 | 🟡         | 🔐 🗄️    |
| 7B.3 | Implement workflow execution through public APIs only (API-first guarantee) — e.g., "create War Room task with preset payload" | 🔴         | 🧩 🔐    |
| 7B.4 | UI: configure a push-button workflow; surface buttons in the command palette / toolbar                                         | 🟡         | 🧩 🎨    |
| 7B.5 | Implement configurable input defaults — forms open pre-filled with previously typed inputs                                     | 🟡         | 🧩       |

**Phase 7 Exit Criteria:** The "School+Car" flow works end-to-end: one configured button creates a task for tomorrow. Input defaults reduce repeat typing. All execution flows through guarded public APIs. (Inbox management, IoT, webhooks, and durable workflow engines remain post-MVP — see [[backlogged-unplanned#B9 — Post-MVP: Factory extensions, bots and agents|B9]].)

---
