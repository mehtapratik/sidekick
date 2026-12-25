---
publish: false
id: glossary.relationship
title: Relationship
created: 2026-10-25
updated: 2026-12-24
kind: glossary
version: 0.6.1
tags:
   - glossary
   - synergy
---

A **link**: the stored connection from a source entity to a target, or to several ordered targets (a [[list-relationship|list link]]). It carries an optional label that says what the target answers from the source ("Why am I feeling this way?"), and an optional type (tags on a link come after the MVP, [[D326]]). Its type makes it a **reference** (the source relies on the target: it records the target's version and revision, goes stale when the target moves on, blocks the target's delete and protects a referenced [[anchor]]) or an **association** (it only connects). An untyped link is an association. A link can point at a whole entity or at a passage. The same two entities can share several links with different labels. A link lives while its source holds it: it is [[attached]] or the source [[mention|mentions]] it ([[holder]]).
