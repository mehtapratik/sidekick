---
publish: true
id: glossary.instruction
title: Instruction
aliases:
   - Guidance
created: 2027-01-01
updated: 2027-01-01
kind: glossary
version: 1.0.0
tags:
   - glossary
---

An **instruction** tells you how to perform a task. In Sidekick, **guidance** means the same thing. Use **instruction** in documentation.

For example, to apply the [[07-glossary/rule|API guard rule]] in `apps/app/src/app/api/health/route.ts`, pass the endpoint definition to `withApiGuard` and export the result as `GET`.

```ts
export const GET = withApiGuard(healthEndpoint);
```
