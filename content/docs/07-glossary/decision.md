---
publish: true
id: glossary.decision
title: Decision
created: 2027-01-01
updated: 2027-01-01
kind: glossary
version: 1.0.0
tags:
   - glossary
---

A **decision** records what we chose and why. One decision can lead to several [[07-glossary/rule|rules]].

For example, we chose a higher-order function over middleware because each route declares its guard explicitly. The resulting rule requires every API route to use `withApiGuard` ([[D4]]).
