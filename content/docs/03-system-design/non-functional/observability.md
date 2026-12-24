---
publish: true
id: system-design.non-functional.observability
title: Observability
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 1.0.1
tags:
   - system-design
   - api-guard
   - api
   - authentication
   - vercel
   - observability
---

1. MVP will support simple request logging, failed job logging, API latency logging, and auth failure logging.
2. To be done inside `withApiGuard` to ensure we log irrespective of client.
3. One JSON line per event in Vercel's logs is sufficient for MVP scope ([[03-system-design/non-functional/observability/centralized|centralized observability]]).
