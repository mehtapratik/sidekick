---
publish: true
id: system-design.non-functional.api.never-mutate-outside-api-layer
title: Never Mutate Outside API Layer
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 1.0.1
tags:
   - system-design
   - api
---

Never mutate data outside API layer

**Reads follow the same rule.** No page, layout or component reads the database directly: they call the API ([[D48]]), and lint enforces it ([[D269]]). So the entire `client <-> DB` channel goes through the public API.
