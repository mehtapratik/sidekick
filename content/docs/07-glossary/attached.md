---
publish: false
id: glossary.attached
title: Attached
created: 2026-12-09
updated: 2026-12-09
kind: glossary
version: 0.1.0
tags:
   - glossary
   - synergy
---

A flag on a [[relationship]] (`attached`, once called `cited`): the source holds the relationship outside its content, in a field, the links panel or the API. A relationship lives while it is attached or [[mention|mentioned]]; when both are false it becomes a tombstone. `POST /relationships` creates it attached. Not the same as the relationship type `cites`, which is why the flag was renamed.
