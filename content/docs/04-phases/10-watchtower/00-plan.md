---
publish: true
id: plan.phase-10-observability-hardening
title: Watchtower
created: 2026-09-19
updated: 2026-12-24
kind: plan
version: 1.0.1
tags:
   - plan
   - living-plan
   - phase-10
   - api-guard
   - rls
   - api
   - authentication
   - nextjs
   - offline
status: planned
depends_on:
   - "[[04-phases/09-terminal/00-plan]]"
---

**Watchtower** is Phase 10: knowing what is failing. Scope: structured request and auth-failure logging, error boundaries, consistent API errors, and an audit of routes and queries.

> **Milestone:** The app is reliable enough for friends and family. You have visibility into what's failing. Error handling is consistent.
> **Learning payoff:** Structured logging, error boundaries, rate limiting, the operational side of running a web service.

| #     | Task                                                                                     | Complexity | Learning |
| ----- | ---------------------------------------------------------------------------------------- | ---------- | -------- |
| 10.1  | Add structured request logging to `withApiGuard` — method, path, userId, latency, status (shipped in Phase 2, task 2.4) | 🟡         | 🧩       |
| 10.2  | Add auth failure logging — track 401/403 patterns (shipped in Phase 2, task 2.5)                                        | 🟡         | 🔐       |
| 10.3  | Add failed embedding logging with enough context to retry                                | 🟡         | 🤖       |
| 10.4  | Add Next.js error boundaries to all main UI sections                                     | 🟡         | 🧩       |
| 10.5  | Audit API error responses — every error is `{ code }` with any details beside it, never words ([[D201]]). Endpoints already answer that way; the guard's own `{ error, code }` is brought in line earlier, by backlog B15 | 🟡         | 🧩       |
| 10.6  | Review and audit all API routes — confirm every route uses `withApiGuard`                | 🟢         | 🔐       |
| 10.7  | Audit all queries — confirm `where(isNull(table.deletedAt))` on soft-delete tables, unless a query asks for tombstones on purpose ([[D11]])          | 🟢         | 🗄️       |
| 10.8  | Add basic rate limiting on auth routes, the AI chat endpoint, and creates refused because the id is taken, the defence against probing ids ([[03-system-design/non-functional/api/idempotent-api\|Idempotent API]]) | 🟡         | 🔐       |
| 10.9  | Run a manual penetration test of your own app — try to access another user's data        | 🔴         | 🔐       |
| 10.10 | Audit input validation — every endpoint names zod schemas for its segments, query and body, and the wrapper parses them ([[D333]])                                     | 🟡         | 🧩       |

**Phase 10 Exit Criteria:** Logs are structured and useful. All routes are guarded. No RLS gaps. Input validation is consistent across the API.

---
